// 零依赖全局快捷键轮询状态机（借鉴 Coopanion src/asr/hotkey.ts + dsh-pet hear-hold.ts）：
//   - Windows 复用 user32::GetAsyncKeyState，macOS 复用 CoreGraphics::CGEventSourceKeyState，
//     Linux/Wayland 等受限桌面诚实自报 `supported: false` 与原因，绝不静默失灵；
//   - 支持组合键（Alt+Space / Ctrl+Shift+Space）、单修饰键与连击（RightAlt / LeftAlt*2 / F8 / Mouse4）；
//   - 内置 others() 干扰键检测：按下 Ctrl+C 时绝不误触发单独的 Ctrl/LeftCtrl 快捷键；
//   - 内置 280ms 短按 / 长按分离：快按发 Tap（切换长语音/显隐），按住发 HoldStart / HoldEnd（按住说话）；
//   - 内置 400ms 内连按两次 Esc 急停（EmergencyStop）：立即静音闭麦并归位。

use std::time::{Duration, Instant};

use crate::settings::Settings;

/// 短按与长按的分界时长（ms）
pub const HOLD_THRESHOLD_MS: u64 = 280;
/// 多击（如 LeftAlt*2）两次点击之间允许的最大间隔（ms）
pub const MULTI_TAP_WINDOW_MS: u64 = 380;
/// `Esc×2` 急停允许的最大双击间隔（ms）
pub const ESC_DOUBLE_TAP_WINDOW_MS: u64 = 400;
/// `Esc` 单次点击最大按压时长（ms），长按 Esc 不算双击急停
pub const ESC_MAX_TAP_PRESS_MS: u64 = 350;
/// Esc 虚拟键码
pub const VK_ESCAPE: i32 = 0x1B;

/// 当前平台全局快捷键能力诚实自报（上报给 `/api/display` 供设置页渲染状态提示）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HotkeyCapability {
    pub supported: bool,
    pub platform: &'static str,
    pub backend: &'static str,
    pub reason: &'static str,
}

impl HotkeyCapability {
    pub fn to_json(&self) -> serde_json::Value {
        serde_json::json!({
            "supported": self.supported,
            "platform": self.platform,
            "backend": self.backend,
            "reason": self.reason,
        })
    }
}

pub fn capability() -> HotkeyCapability {
    #[cfg(windows)]
    {
        HotkeyCapability {
            supported: true,
            platform: "windows",
            backend: "user32::GetAsyncKeyState",
            reason: "",
        }
    }
    #[cfg(target_os = "macos")]
    {
        HotkeyCapability {
            supported: true,
            platform: "macos",
            backend: "CoreGraphics::CGEventSourceKeyState",
            reason: "已启用 CoreGraphics 基础修饰键/功能键轮询（如未生效请在系统设置授予输入监控权限）",
        }
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        HotkeyCapability {
            supported: false,
            platform: std::env::consts::OS,
            backend: "none",
            reason: "当前桌面环境（如 Linux Wayland）限制后台读取全局键盘状态，全局热键已自动降级为仅聚焦可用",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HotkeyAction {
    Voice,
    ToggleHud,
    SummonPet,
    EmergencyStop,
}

impl HotkeyAction {
    pub fn as_str(&self) -> &'static str {
        match self {
            HotkeyAction::Voice => "voice",
            HotkeyAction::ToggleHud => "toggle_hud",
            HotkeyAction::SummonPet => "summon_pet",
            HotkeyAction::EmergencyStop => "emergency_stop",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HotkeyEventKind {
    Tap,
    HoldStart,
    HoldEnd,
}

impl HotkeyEventKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            HotkeyEventKind::Tap => "tap",
            HotkeyEventKind::HoldStart => "hold_start",
            HotkeyEventKind::HoldEnd => "hold_end",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HotkeyEvent {
    pub action: HotkeyAction,
    pub kind: HotkeyEventKind,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HotkeySpec {
    pub raw: String,
    pub keys: Vec<i32>,
    pub taps: u8,
}

fn named_vk(token: &str) -> Option<i32> {
    let lower = token.trim().to_ascii_lowercase();
    let code = match lower.as_str() {
        "ctrl" | "control" => 0x11,
        "leftctrl" | "lctrl" => 0xA2,
        "rightctrl" | "rctrl" => 0xA3,
        "alt" | "option" | "opt" => 0x12,
        "leftalt" | "lalt" | "leftoption" => 0xA4,
        "rightalt" | "ralt" | "rightoption" => 0xA5,
        "shift" => 0x10,
        "leftshift" | "lshift" => 0xA0,
        "rightshift" | "rshift" => 0xA1,
        "win" | "meta" | "cmd" | "super" => 0x5B,
        "rightwin" | "rwin" => 0x5C,
        "esc" | "escape" => VK_ESCAPE,
        "space" => 0x20,
        "tab" => 0x09,
        "capslock" | "caps" => 0x14,
        "backquote" | "`" => 0xC0,
        "enter" | "return" => 0x0D,
        "insert" | "ins" => 0x2D,
        "delete" | "del" => 0x2E,
        "home" => 0x24,
        "end" => 0x23,
        "pageup" | "pgup" => 0x21,
        "pagedown" | "pgdn" => 0x22,
        "pause" => 0x13,
        "scrolllock" | "scrlk" => 0x91,
        "mouse3" | "m3" => 0x04,
        "mouse4" | "m4" => 0x05,
        "mouse5" | "m5" => 0x06,
        _ => {
            if lower.len() == 1 {
                let b = lower.as_bytes()[0];
                if b.is_ascii_alphabetic() {
                    return Some(b.to_ascii_uppercase() as i32);
                }
                if b.is_ascii_digit() {
                    return Some(b as i32);
                }
            }
            if let Some(num) = lower.strip_prefix('f') {
                if let Ok(n) = num.parse::<i32>() {
                    if (1..=24).contains(&n) {
                        return Some(0x6F + n);
                    }
                }
            }
            return None;
        }
    };
    Some(code)
}

/// 解析快捷键字符串（如 `RightAlt`、`LeftAlt*2`、`Alt+Space`、`Ctrl+Shift+P`、`Mouse4`）。
pub fn parse_hotkey(spec: &str) -> Option<HotkeySpec> {
    let trimmed = spec.trim();
    if trimmed.is_empty() {
        return None;
    }
    let (combo, taps) = if let Some((left, right)) = trimmed.rsplit_once('*') {
        let n = right.trim().parse::<u8>().ok()?;
        if !(1..=3).contains(&n) {
            return None;
        }
        (left.trim(), n)
    } else {
        (trimmed, 1)
    };
    let mut keys = Vec::new();
    for part in combo.split('+') {
        let p = part.trim();
        if p.is_empty() {
            continue;
        }
        let vk = named_vk(p)?;
        if !keys.contains(&vk) {
            keys.push(vk);
        }
    }
    if keys.is_empty() {
        return None;
    }
    Some(HotkeySpec {
        raw: trimmed.to_string(),
        keys,
        taps,
    })
}

/// 修饰键泛型码与左右侧码互为别名（防止 GetAsyncKeyState 同时报 generic + side 被误判为干扰键）。
fn alias_vks(vk: i32) -> &'static [i32] {
    match vk {
        0x10 => &[0xA0, 0xA1],
        0xA0 | 0xA1 => &[0x10],
        0x11 => &[0xA2, 0xA3],
        0xA2 | 0xA3 => &[0x11],
        0x12 => &[0xA4, 0xA5],
        0xA4 | 0xA5 => &[0x12],
        _ => &[],
    }
}

fn is_own_key(spec: &HotkeySpec, vk: i32) -> bool {
    for &k in &spec.keys {
        if k == vk || alias_vks(k).contains(&vk) {
            return true;
        }
    }
    false
}

/// 将 Windows VK 虚拟键码映射为 macOS CoreGraphics 硬件键码（CGKeyCode），供零依赖轮询复用。
#[allow(dead_code)]
pub fn vk_to_cg_keycodes(vk: i32) -> &'static [u16] {
    match vk {
        0x10 => &[56, 60],
        0xA0 => &[56],
        0xA1 => &[60],
        0x11 => &[59, 62],
        0xA2 => &[59],
        0xA3 => &[62],
        0x12 => &[58, 61],
        0xA4 => &[58],
        0xA5 => &[61],
        0x5B => &[55],
        0x5C => &[54],
        0x1B => &[53],
        0x20 => &[49],
        0x09 => &[48],
        0x0D => &[36],
        0x14 => &[57],
        0xC0 => &[50],
        0x2E => &[117],
        0x24 => &[115],
        0x23 => &[119],
        0x21 => &[116],
        0x22 => &[121],
        0x41 => &[0],
        0x42 => &[11],
        0x43 => &[8],
        0x44 => &[2],
        0x45 => &[14],
        0x46 => &[3],
        0x47 => &[5],
        0x48 => &[4],
        0x49 => &[34],
        0x4A => &[38],
        0x4B => &[40],
        0x4C => &[37],
        0x4D => &[46],
        0x4E => &[45],
        0x4F => &[31],
        0x50 => &[35],
        0x51 => &[12],
        0x52 => &[15],
        0x53 => &[1],
        0x54 => &[17],
        0x55 => &[32],
        0x56 => &[9],
        0x57 => &[13],
        0x58 => &[7],
        0x59 => &[16],
        0x5A => &[6],
        0x30 => &[29],
        0x31 => &[18],
        0x32 => &[19],
        0x33 => &[20],
        0x34 => &[21],
        0x35 => &[23],
        0x36 => &[22],
        0x37 => &[26],
        0x38 => &[28],
        0x39 => &[25],
        0x70 => &[122],
        0x71 => &[120],
        0x72 => &[99],
        0x73 => &[118],
        0x74 => &[96],
        0x75 => &[97],
        0x76 => &[98],
        0x77 => &[100],
        0x78 => &[101],
        0x79 => &[109],
        0x7A => &[103],
        0x7B => &[111],
        _ => &[],
    }
}

/// 单个快捷键的纯逻辑状态机（无 OS 耦合，便于完整单测）。
pub struct HotkeyStateMachine {
    pub action: HotkeyAction,
    pub spec: HotkeySpec,
    pub supports_hold: bool,
    was_down: bool,
    pressed_at: Option<Instant>,
    tainted: bool,
    holding: bool,
    tap_count: u8,
    last_tap_at: Option<Instant>,
}

impl HotkeyStateMachine {
    pub fn new(action: HotkeyAction, spec: HotkeySpec, supports_hold: bool) -> Self {
        Self {
            action,
            spec,
            supports_hold,
            was_down: false,
            pressed_at: None,
            tainted: false,
            holding: false,
            tap_count: 0,
            last_tap_at: None,
        }
    }

    pub fn poll_with<F>(&mut self, now: Instant, mut is_key_down: F) -> Vec<HotkeyEvent>
    where
        F: FnMut(i32) -> bool,
    {
        let mut events = Vec::new();
        let all_down = self.spec.keys.iter().all(|&vk| is_key_down(vk));

        let other_down = if all_down || self.was_down {
            (1..=0xFE).any(|vk| !is_own_key(&self.spec, vk) && is_key_down(vk))
        } else {
            false
        };

        if all_down && !self.was_down {
            self.was_down = true;
            self.pressed_at = Some(now);
            self.tainted = other_down;
            self.holding = false;
            if let Some(prev) = self.last_tap_at {
                if now.duration_since(prev) > Duration::from_millis(MULTI_TAP_WINDOW_MS) {
                    self.tap_count = 0;
                    self.last_tap_at = None;
                }
            }
        } else if all_down && self.was_down {
            if other_down && !self.holding {
                self.tainted = true;
                self.tap_count = 0;
            }
            if self.supports_hold && !self.tainted && !self.holding {
                let is_final_tap = self.tap_count + 1 >= self.spec.taps;
                if is_final_tap {
                    if let Some(at) = self.pressed_at {
                        if now.duration_since(at) >= Duration::from_millis(HOLD_THRESHOLD_MS) {
                            self.holding = true;
                            self.tap_count = 0;
                            self.last_tap_at = None;
                            events.push(HotkeyEvent {
                                action: self.action,
                                kind: HotkeyEventKind::HoldStart,
                            });
                        }
                    }
                }
            }
        } else if !all_down && self.was_down {
            self.was_down = false;
            let was_holding = self.holding;
            let was_tainted = self.tainted;
            let pressed_at = self.pressed_at.take();
            self.holding = false;
            self.tainted = false;

            if was_holding {
                events.push(HotkeyEvent {
                    action: self.action,
                    kind: HotkeyEventKind::HoldEnd,
                });
            } else if !was_tainted {
                let dur = pressed_at.map(|t| now.duration_since(t)).unwrap_or_default();
                let quick_enough =
                    !self.supports_hold || dur < Duration::from_millis(HOLD_THRESHOLD_MS);
                if quick_enough {
                    self.tap_count = self.tap_count.saturating_add(1);
                    if self.tap_count >= self.spec.taps {
                        self.tap_count = 0;
                        self.last_tap_at = None;
                        events.push(HotkeyEvent {
                            action: self.action,
                            kind: HotkeyEventKind::Tap,
                        });
                    } else {
                        self.last_tap_at = Some(now);
                    }
                } else {
                    self.tap_count = 0;
                    self.last_tap_at = None;
                }
            } else {
                self.tap_count = 0;
                self.last_tap_at = None;
            }
        } else if self.tap_count > 0 {
            if let Some(prev) = self.last_tap_at {
                if now.duration_since(prev) > Duration::from_millis(MULTI_TAP_WINDOW_MS) {
                    self.tap_count = 0;
                    self.last_tap_at = None;
                }
            }
        }

        events
    }
}

/// 400ms 内连按两次 Esc 急停检测器（静音闭麦、停止 TTS、中止桌宠飞行并归位）。
pub struct DoubleEscDetector {
    was_down: bool,
    pressed_at: Option<Instant>,
    tainted: bool,
    last_tap_at: Option<Instant>,
    window: Duration,
}

impl Default for DoubleEscDetector {
    fn default() -> Self {
        Self::new()
    }
}

impl DoubleEscDetector {
    pub fn new() -> Self {
        Self {
            was_down: false,
            pressed_at: None,
            tainted: false,
            last_tap_at: None,
            window: Duration::from_millis(ESC_DOUBLE_TAP_WINDOW_MS),
        }
    }

    pub fn poll_with<F>(&mut self, now: Instant, mut is_key_down: F) -> Option<HotkeyEvent>
    where
        F: FnMut(i32) -> bool,
    {
        let esc_down = is_key_down(VK_ESCAPE);
        let other_down = if esc_down || self.was_down {
            (1..=0xFE).any(|vk| vk != VK_ESCAPE && is_key_down(vk))
        } else {
            false
        };

        if esc_down && !self.was_down {
            self.was_down = true;
            self.pressed_at = Some(now);
            self.tainted = other_down;
            if let Some(prev) = self.last_tap_at {
                if now.saturating_duration_since(prev) > self.window {
                    self.last_tap_at = None;
                }
            }
        } else if esc_down && self.was_down {
            if other_down {
                self.tainted = true;
                self.last_tap_at = None;
            }
        } else if !esc_down && self.was_down {
            self.was_down = false;
            let was_tainted = self.tainted;
            let pressed_at = self.pressed_at.take();
            self.tainted = false;

            if was_tainted {
                self.last_tap_at = None;
                return None;
            }
            let press_dur = pressed_at
                .map(|t| now.saturating_duration_since(t))
                .unwrap_or_default();
            if press_dur > Duration::from_millis(ESC_MAX_TAP_PRESS_MS) {
                self.last_tap_at = None;
                return None;
            }
            if let Some(prev) = self.last_tap_at {
                if now.saturating_duration_since(prev) <= self.window {
                    self.last_tap_at = None;
                    return Some(HotkeyEvent {
                        action: HotkeyAction::EmergencyStop,
                        kind: HotkeyEventKind::Tap,
                    });
                }
            }
            self.last_tap_at = Some(now);
        } else if let Some(prev) = self.last_tap_at {
            if now.saturating_duration_since(prev) > self.window {
                self.last_tap_at = None;
            }
        }

        None
    }
}

#[cfg(windows)]
fn os_key_down(vk: i32) -> bool {
    #[link(name = "user32")]
    extern "system" {
        fn GetAsyncKeyState(vkey: i32) -> i16;
    }
    unsafe { ((GetAsyncKeyState(vk) as u16) & 0x8000) != 0 }
}

#[cfg(target_os = "macos")]
fn os_key_down(vk: i32) -> bool {
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventSourceKeyState(state_id: i32, key: u16) -> bool;
    }
    let codes = vk_to_cg_keycodes(vk);
    if codes.is_empty() {
        return false;
    }
    unsafe { codes.iter().any(|&code| CGEventSourceKeyState(1, code)) }
}

#[cfg(not(any(windows, target_os = "macos")))]
fn os_key_down(_vk: i32) -> bool {
    false
}

/// 托管全部全局热键的管理器：随设置热更新，支持跨平台诚实降级与 Esc×2 全局急停。
pub struct GlobalHotkeyManager {
    capability: HotkeyCapability,
    enabled: bool,
    sig: String,
    watchers: Vec<HotkeyStateMachine>,
    double_esc: DoubleEscDetector,
}

impl GlobalHotkeyManager {
    pub fn from_settings(cfg: &Settings) -> Self {
        let mut mgr = Self {
            capability: capability(),
            enabled: false,
            sig: String::new(),
            watchers: Vec::new(),
            double_esc: DoubleEscDetector::new(),
        };
        mgr.reconfigure(cfg);
        mgr
    }

    pub fn capability(&self) -> &HotkeyCapability {
        &self.capability
    }

    pub fn is_active(&self) -> bool {
        self.capability.supported && self.enabled && !self.watchers.is_empty()
    }

    pub fn reconfigure(&mut self, cfg: &Settings) {
        let next_sig = format!(
            "{}|{}|{}|{}",
            cfg.hotkeys_enabled, cfg.hotkey_voice, cfg.hotkey_toggle_hud, cfg.hotkey_summon_pet
        );
        if next_sig == self.sig {
            return;
        }
        self.sig = next_sig;
        self.enabled = cfg.hotkeys_enabled;
        self.watchers.clear();
        if !self.enabled {
            return;
        }
        if let Some(spec) = parse_hotkey(&cfg.hotkey_voice) {
            self.watchers
                .push(HotkeyStateMachine::new(HotkeyAction::Voice, spec, true));
        }
        if let Some(spec) = parse_hotkey(&cfg.hotkey_toggle_hud) {
            self.watchers
                .push(HotkeyStateMachine::new(HotkeyAction::ToggleHud, spec, false));
        }
        if let Some(spec) = parse_hotkey(&cfg.hotkey_summon_pet) {
            self.watchers
                .push(HotkeyStateMachine::new(HotkeyAction::SummonPet, spec, false));
        }
    }

    pub fn poll_with<F>(&mut self, now: Instant, mut is_key_down: F) -> Vec<HotkeyEvent>
    where
        F: FnMut(i32) -> bool,
    {
        if !self.capability.supported {
            return Vec::new();
        }
        let mut out = Vec::new();
        if let Some(stop_ev) = self.double_esc.poll_with(now, &mut is_key_down) {
            out.push(stop_ev);
        }
        if self.enabled {
            for w in &mut self.watchers {
                out.extend(w.poll_with(now, &mut is_key_down));
            }
        }
        out
    }

    pub fn poll(&mut self, now: Instant) -> Vec<HotkeyEvent> {
        self.poll_with(now, os_key_down)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_combos_multi_taps_and_mouse_buttons() {
        let ralt = parse_hotkey("RightAlt").expect("RightAlt");
        assert_eq!(ralt.keys, vec![0xA5]);
        assert_eq!(ralt.taps, 1);

        let dbl = parse_hotkey("LeftAlt*2").expect("LeftAlt*2");
        assert_eq!(dbl.keys, vec![0xA4]);
        assert_eq!(dbl.taps, 2);

        let combo = parse_hotkey("Ctrl+Shift+Space").expect("combo");
        assert_eq!(combo.keys, vec![0x11, 0x10, 0x20]);
        assert_eq!(combo.taps, 1);

        let fn_key = parse_hotkey("F8").expect("F8");
        assert_eq!(fn_key.keys, vec![0x77]);

        let m4 = parse_hotkey("Mouse4").expect("Mouse4");
        assert_eq!(m4.keys, vec![0x05]);

        let esc = parse_hotkey("Esc").expect("Esc");
        assert_eq!(esc.keys, vec![VK_ESCAPE]);

        assert!(parse_hotkey("").is_none());
        assert!(parse_hotkey("UnknownKey").is_none());
        assert!(parse_hotkey("RightAlt*9").is_none());
    }

    #[test]
    fn separates_quick_tap_and_hold_for_voice_key() {
        let spec = parse_hotkey("RightAlt").unwrap();
        let mut sm = HotkeyStateMachine::new(HotkeyAction::Voice, spec, true);
        let t0 = Instant::now();

        assert!(sm.poll_with(t0, |vk| vk == 0xA5 || vk == 0x12).is_empty());
        let evs = sm.poll_with(t0 + Duration::from_millis(120), |_| false);
        assert_eq!(
            evs,
            vec![HotkeyEvent {
                action: HotkeyAction::Voice,
                kind: HotkeyEventKind::Tap
            }]
        );

        let t1 = t0 + Duration::from_millis(500);
        assert!(sm.poll_with(t1, |vk| vk == 0xA5 || vk == 0x12).is_empty());
        let hold_start = sm.poll_with(t1 + Duration::from_millis(300), |vk| vk == 0xA5 || vk == 0x12);
        assert_eq!(
            hold_start,
            vec![HotkeyEvent {
                action: HotkeyAction::Voice,
                kind: HotkeyEventKind::HoldStart
            }]
        );
        let hold_end = sm.poll_with(t1 + Duration::from_millis(750), |_| false);
        assert_eq!(
            hold_end,
            vec![HotkeyEvent {
                action: HotkeyAction::Voice,
                kind: HotkeyEventKind::HoldEnd
            }]
        );
    }

    #[test]
    fn suppresses_tainted_modifier_combo_like_ctrl_c() {
        let spec = parse_hotkey("LeftCtrl").unwrap();
        let mut sm = HotkeyStateMachine::new(HotkeyAction::Voice, spec, true);
        let t0 = Instant::now();

        assert!(sm.poll_with(t0, |vk| vk == 0xA2 || vk == 0x11).is_empty());
        assert!(sm
            .poll_with(t0 + Duration::from_millis(50), |vk| vk == 0xA2 || vk == 0x11 || vk == 0x43)
            .is_empty());
        assert!(sm.poll_with(t0 + Duration::from_millis(120), |_| false).is_empty());
    }

    #[test]
    fn double_tap_hotkey_triggers_tap_and_hold_on_second_press() {
        let spec = parse_hotkey("LeftAlt*2").unwrap();
        let mut sm = HotkeyStateMachine::new(HotkeyAction::Voice, spec, true);
        let t0 = Instant::now();

        assert!(sm.poll_with(t0, |vk| vk == 0xA4 || vk == 0x12).is_empty());
        assert!(sm.poll_with(t0 + Duration::from_millis(80), |_| false).is_empty());

        let t1 = t0 + Duration::from_millis(180);
        assert!(sm.poll_with(t1, |vk| vk == 0xA4 || vk == 0x12).is_empty());
        let hs = sm.poll_with(t1 + Duration::from_millis(300), |vk| vk == 0xA4 || vk == 0x12);
        assert_eq!(
            hs,
            vec![HotkeyEvent {
                action: HotkeyAction::Voice,
                kind: HotkeyEventKind::HoldStart
            }]
        );
        let he = sm.poll_with(t1 + Duration::from_millis(600), |_| false);
        assert_eq!(
            he,
            vec![HotkeyEvent {
                action: HotkeyAction::Voice,
                kind: HotkeyEventKind::HoldEnd
            }]
        );
    }

    #[test]
    fn platform_capability_reports_honestly() {
        let cap = capability();
        let json = cap.to_json();
        assert_eq!(json["supported"].as_bool(), Some(cap.supported));
        assert!(!cap.platform.is_empty());
        #[cfg(windows)]
        {
            assert!(cap.supported);
            assert_eq!(cap.platform, "windows");
            assert_eq!(cap.backend, "user32::GetAsyncKeyState");
        }
        #[cfg(target_os = "macos")]
        {
            assert!(cap.supported);
            assert_eq!(cap.platform, "macos");
            assert_eq!(cap.backend, "CoreGraphics::CGEventSourceKeyState");
        }
    }

    #[test]
    fn macos_cg_keycode_mapping_covers_modifiers_letters_and_esc() {
        assert_eq!(vk_to_cg_keycodes(VK_ESCAPE), &[53]);
        assert_eq!(vk_to_cg_keycodes(0x20), &[49]);
        assert_eq!(vk_to_cg_keycodes(0xA5), &[61]);
        assert_eq!(vk_to_cg_keycodes(0x12), &[58, 61]);
        assert_eq!(vk_to_cg_keycodes(0x50), &[35]);
        assert_eq!(vk_to_cg_keycodes(0x77), &[100]);
        assert!(vk_to_cg_keycodes(0x05).is_empty());
    }

    #[test]
    fn double_esc_within_400ms_triggers_emergency_stop() {
        let mut det = DoubleEscDetector::new();
        let t0 = Instant::now();

        assert!(det.poll_with(t0, |vk| vk == VK_ESCAPE).is_none());
        assert!(det.poll_with(t0 + Duration::from_millis(60), |_| false).is_none());

        assert!(det.poll_with(t0 + Duration::from_millis(220), |vk| vk == VK_ESCAPE).is_none());
        let ev = det
            .poll_with(t0 + Duration::from_millis(300), |_| false)
            .expect("400ms 内连按两次 Esc 应触发急停");
        assert_eq!(
            ev,
            HotkeyEvent {
                action: HotkeyAction::EmergencyStop,
                kind: HotkeyEventKind::Tap,
            }
        );

        assert!(det.poll_with(t0 + Duration::from_millis(360), |vk| vk == VK_ESCAPE).is_none());
        assert!(det.poll_with(t0 + Duration::from_millis(410), |_| false).is_none());
    }

    #[test]
    fn double_esc_over_400ms_does_not_trigger() {
        let mut det = DoubleEscDetector::new();
        let t0 = Instant::now();

        assert!(det.poll_with(t0, |vk| vk == VK_ESCAPE).is_none());
        assert!(det.poll_with(t0 + Duration::from_millis(50), |_| false).is_none());

        assert!(det.poll_with(t0 + Duration::from_millis(510), |vk| vk == VK_ESCAPE).is_none());
        assert!(det.poll_with(t0 + Duration::from_millis(560), |_| false).is_none());
    }

    #[test]
    fn double_esc_tainted_by_ctrl_does_not_trigger() {
        let mut det = DoubleEscDetector::new();
        let t0 = Instant::now();

        assert!(det.poll_with(t0, |vk| vk == VK_ESCAPE || vk == 0x11).is_none());
        assert!(det.poll_with(t0 + Duration::from_millis(50), |_| false).is_none());

        assert!(det.poll_with(t0 + Duration::from_millis(120), |vk| vk == VK_ESCAPE).is_none());
        assert!(det.poll_with(t0 + Duration::from_millis(170), |_| false).is_none());
    }

    #[test]
    fn global_manager_emits_emergency_stop_even_when_custom_hotkeys_disabled() {
        let mut cfg = Settings::default();
        cfg.hotkeys_enabled = false;
        let mut mgr = GlobalHotkeyManager::from_settings(&cfg);
        if !mgr.capability().supported {
            return;
        }
        let t0 = Instant::now();
        assert!(mgr.poll_with(t0, |vk| vk == VK_ESCAPE).is_empty());
        assert!(mgr.poll_with(t0 + Duration::from_millis(40), |_| false).is_empty());
        assert!(mgr.poll_with(t0 + Duration::from_millis(120), |vk| vk == VK_ESCAPE).is_empty());
        let evs = mgr.poll_with(t0 + Duration::from_millis(180), |_| false);
        assert_eq!(
            evs,
            vec![HotkeyEvent {
                action: HotkeyAction::EmergencyStop,
                kind: HotkeyEventKind::Tap,
            }]
        );
    }
}
