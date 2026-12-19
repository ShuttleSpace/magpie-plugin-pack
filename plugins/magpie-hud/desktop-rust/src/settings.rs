// HUD 的位置与尺寸来源：插件服务的 /api/settings（用户在同一份设置里改）。
//
// 形状跟吸附边走——这是用户明确要求过的：
//   贴顶 → 560×160（宽扁）
//   贴左右 → 240×520（窄高）
//   刘海 → 560×140（更矮、贴物理顶）
//   custom → 用设置里存的 x/y
// autoShape=false 时用设置里显式给的宽高。
use crate::http;

#[derive(Debug, Clone)]
pub struct Settings {
    pub enabled: bool,
    pub hud_mode: String,
    pub position: String,
    pub screen: String,
    pub notch: bool,
    pub auto_shape: bool,
    pub always_on_top: bool,
    pub edge_snap: bool,
    pub edge_snap_threshold: i32,
    pub edge_auto_orient: bool,
    pub snap_left: bool,
    pub snap_right: bool,
    pub snap_top: bool,
    pub snap_bottom: bool,
    pub width: i32,
    pub height: i32,
    pub x: i32,
    pub y: i32,
    /// 芯片顺序（用户在 HUD 里拖动排序后写回；空 = 用默认顺序）
    pub hud_agents: Vec<String>,
    /// 互动桌宠「小鹊」独立窗口配置
    pub pet_enabled: bool,
    pub pet_sleep: bool,
    pub pet_free_flight: bool,
    pub pet_click_through: bool,
    pub pet_voice_mode: String,
    pub pet_x: i32,
    pub pet_y: i32,
    /// 全局系统快捷键配置（v8 Phase 2）
    pub hotkeys_enabled: bool,
    pub hotkey_voice: String,
    pub hotkey_toggle_hud: String,
    pub hotkey_summon_pet: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            enabled: true,
            hud_mode: "bar".into(),
            position: "top-center".into(),
            screen: String::new(),
            notch: false,
            auto_shape: true,
            always_on_top: true,
            edge_snap: true,
            edge_snap_threshold: 28,
            edge_auto_orient: true,
            snap_left: true,
            snap_right: true,
            snap_top: true,
            snap_bottom: true,
            width: 560,
            height: 160,
            x: 0,
            y: 0,
            hud_agents: Vec::new(),
            pet_enabled: true,
            pet_sleep: false,
            pet_free_flight: true,
            pet_click_through: false,
            pet_voice_mode: "ptt".into(),
            pet_x: -1,
            pet_y: -1,
            hotkeys_enabled: true,
            hotkey_voice: "RightAlt".into(),
            hotkey_toggle_hud: "Alt+Space".into(),
            hotkey_summon_pet: "Alt+Shift+P".into(),
        }
    }
}

pub fn parse_settings(body: &str) -> Option<Settings> {
    let v = serde_json::from_str::<serde_json::Value>(body).ok()?;
    let mut s = Settings::default();
    s.enabled = v.get("enabled").and_then(|x| x.as_bool()).unwrap_or(true);
    if let Some(m) = v.get("hudMode").and_then(|x| x.as_str()) {
        s.hud_mode = normalize_mode(m).to_string();
    }
    if let Some(p) = v.get("position").and_then(|x| x.as_str()) {
        s.position = p.to_string();
    }
    if let Some(sc) = v.get("screen").and_then(|x| x.as_str()) {
        s.screen = sc.to_string();
    }
    s.notch = v.get("notch").and_then(|x| x.as_bool()).unwrap_or(false);
    s.auto_shape = v.get("autoShape").and_then(|x| x.as_bool()).unwrap_or(true);
    s.always_on_top = v.get("alwaysOnTop").and_then(|x| x.as_bool()).unwrap_or(true);
    s.edge_snap = v.get("edgeSnap").and_then(|x| x.as_bool()).unwrap_or(true);
    if let Some(th) = v.get("edgeSnapThreshold").and_then(|x| x.as_i64()) {
        s.edge_snap_threshold = (th as i32).clamp(8, 96);
    }
    s.edge_auto_orient = v.get("edgeAutoOrient").and_then(|x| x.as_bool()).unwrap_or(true);
    if let Some(edges) = v.get("edgeSnapEdges").and_then(|x| x.as_object()) {
        s.snap_left = edges.get("left").and_then(|x| x.as_bool()).unwrap_or(true);
        s.snap_right = edges.get("right").and_then(|x| x.as_bool()).unwrap_or(true);
        s.snap_top = edges.get("top").and_then(|x| x.as_bool()).unwrap_or(true);
        s.snap_bottom = edges.get("bottom").and_then(|x| x.as_bool()).unwrap_or(true);
    }
    if let Some(w) = v.get("width").and_then(|x| x.as_i64()) {
        s.width = w as i32;
    }
    if let Some(h) = v.get("height").and_then(|x| x.as_i64()) {
        s.height = h as i32;
    }
    if let Some(x) = v.get("x").and_then(|x| x.as_i64()) {
        s.x = x as i32;
    }
    if let Some(y) = v.get("y").and_then(|x| x.as_i64()) {
        s.y = y as i32;
    }
    if let Some(arr) = v.get("hudAgents").and_then(|x| x.as_array()) {
        s.hud_agents = arr
            .iter()
            .filter_map(|x| x.as_str().map(|s| s.to_string()))
            .take(24)
            .collect();
    }
    if let Some(pet) = v.get("pet").and_then(|x| x.as_object()) {
        s.pet_enabled = pet.get("enabled").and_then(|x| x.as_bool()).unwrap_or(true);
        s.pet_sleep = pet.get("sleep").and_then(|x| x.as_bool()).unwrap_or(false);
        s.pet_free_flight = pet.get("freeFlight").and_then(|x| x.as_bool()).unwrap_or(true);
        s.pet_click_through = pet.get("clickThrough").and_then(|x| x.as_bool()).unwrap_or(false);
        if let Some(vm) = pet.get("voiceMode").and_then(|x| x.as_str()) {
            if matches!(vm, "off" | "ptt" | "continuous" | "hybrid") {
                s.pet_voice_mode = vm.to_string();
            }
        }
        if let Some(px) = pet.get("x").and_then(|x| x.as_i64()) {
            s.pet_x = px as i32;
        }
        if let Some(py) = pet.get("y").and_then(|x| x.as_i64()) {
            s.pet_y = py as i32;
        }
    }
    if let Some(hk) = v.get("hotkeys").and_then(|x| x.as_object()) {
        s.hotkeys_enabled = hk.get("enabled").and_then(|x| x.as_bool()).unwrap_or(true);
        if let Some(vk) = hk.get("voice").and_then(|x| x.as_str()) {
            s.hotkey_voice = vk.trim().to_string();
        }
        if let Some(tk) = hk.get("toggleHud").and_then(|x| x.as_str()) {
            s.hotkey_toggle_hud = tk.trim().to_string();
        }
        if let Some(sk) = hk.get("summonPet").and_then(|x| x.as_str()) {
            s.hotkey_summon_pet = sk.trim().to_string();
        }
    }
    Some(s)
}

pub enum PollSettings {
    Changed(Settings),
    Unchanged,
    Failed,
}

pub fn try_fetch_if_changed(port: u16, prev_raw: &mut Option<String>) -> PollSettings {
    match http::get_if_changed(port, "/api/settings", prev_raw) {
        http::FetchOutcome::Unchanged => PollSettings::Unchanged,
        http::FetchOutcome::Failed => PollSettings::Failed,
        http::FetchOutcome::Changed(body) => match parse_settings(&body) {
            Some(s) => PollSettings::Changed(s),
            None => PollSettings::Failed,
        },
    }
}

pub fn try_fetch(port: u16) -> Option<Settings> {
    let body = http::get(port, "/api/settings")?;
    parse_settings(&body)
}

pub fn fetch(port: u16) -> Settings {
    try_fetch(port).unwrap_or_default()
}

/// v8 严格双形态归一：仅保留常规屏 ("bar") 与刘海屏 ("notch")，旧配置 "orb"/"dock"/"standard" 自动回落常规屏。
pub fn normalize_mode(raw: &str) -> &'static str {
    if raw == "notch" {
        "notch"
    } else {
        "bar"
    }
}

/// 切换双形态（常规屏 / 刘海屏）写回设置
pub fn save_mode(port: u16, mode: &str) -> bool {
    let norm = normalize_mode(mode);
    let body = if norm == "notch" {
        serde_json::json!({ "hudMode": "notch", "notch": true, "position": "top-center" }).to_string()
    } else {
        serde_json::json!({ "hudMode": "bar", "notch": false }).to_string()
    };
    crate::http::post(port, "/api/settings", &body)
}

/// 保存桌宠位置或开关状态
pub fn save_pet_placement(port: u16, x: f64, y: f64) -> bool {
    let body = serde_json::json!({
        "pet": {
            "x": x.round() as i32,
            "y": y.round() as i32,
        }
    })
    .to_string();
    crate::http::post(port, "/api/settings", &body)
}

pub fn save_pet_enabled(port: u16, enabled: bool) -> bool {
    let body = serde_json::json!({ "pet": { "enabled": enabled } }).to_string();
    crate::http::post(port, "/api/settings", &body)
}

pub fn save_pet_sleep(port: u16, sleep: bool) -> bool {
    let body = serde_json::json!({ "pet": { "sleep": sleep } }).to_string();
    crate::http::post(port, "/api/settings", &body)
}

impl Settings {
    pub fn effective_mode(&self) -> &str {
        if self.hud_mode == "notch" || self.notch {
            "notch"
        } else {
            "bar"
        }
    }

    pub fn is_vertical_bar(&self) -> bool {
        self.effective_mode() == "bar"
            && self.edge_auto_orient
            && matches!(self.position.as_str(), "left" | "right")
    }

    pub fn initial_size_f(&self) -> (f64, f64) {
        if !self.auto_shape && self.width > 0 && self.height > 0 {
            return self.size_f();
        }
        if self.is_vertical_bar() {
            return (62.0, 220.0);
        }
        match self.effective_mode() {
            "notch" => (280.0, 38.0),
            _ => (340.0, 40.0),
        }
    }

    pub fn size(&self) -> (u32, u32) {
        if self.hud_mode == "notch" || self.notch {
            return (560, 140);
        }
        if !self.auto_shape && self.width > 0 && self.height > 0 {
            return (self.width as u32, self.height as u32);
        }
        if self.position.starts_with("top") || self.position.starts_with("bottom") {
            return (560, 160);
        }
        (self.width.max(200) as u32, self.height.max(80) as u32)
    }

    /// 逻辑像素尺寸（winit 的 LogicalSize 用它；monitor 的物理像素在 main 里按 DPI 折过）
    pub fn size_f(&self) -> (f64, f64) {
        let (w, h) = self.size();
        (w as f64, h as f64)
    }

    /// 按显式逻辑宽高算出窗口左上角（逻辑像素）。mon 是整屏，work 是工作区（已扣掉任务栏）：
    /// 贴边一律留在工作区内，四条边各留 MARGIN——压在任务栏或屏幕外面等于没显示。
    ///
    /// 存过坐标的 custom 也可能是另一块屏的（拔显示器、改分辨率、跨屏拖动之后），
    /// 所以 custom 同样要 clamp，而不是原样相信设置文件。
    pub fn place_with_size(&self, mon: Rect, work: Rect, w: f64, h: f64) -> (f64, f64) {
        let side_y = if self.y > 0 {
            self.y as f64
        } else {
            work.y + (work.h - h) / 2.0
        };
        let (mut x, mut y) = match self.position.as_str() {
            "custom" => (self.x as f64, self.y as f64),
            "top-left" => (work.x + MARGIN, work.y + MARGIN),
            "top-right" => (work.right() - w - MARGIN, work.y + MARGIN),
            "bottom-left" => (work.x + MARGIN, work.bottom() - h - MARGIN),
            "bottom-right" => (work.right() - w - MARGIN, work.bottom() - h - MARGIN),
            "bottom-center" => (work.x + (work.w - w) / 2.0, work.bottom() - h - MARGIN),
            "left" => (work.x + MARGIN, side_y),
            "right" => (work.right() - w - MARGIN, side_y),
            _ => (work.x + (work.w - w) / 2.0, work.y + MARGIN),
        };
        if w + 2.0 * MARGIN <= work.w {
            x = x.clamp(work.x + MARGIN, work.right() - w - MARGIN);
        } else {
            x = work.x; // 窗口比工作区还宽：贴左，宁可右边出血也不留负边距
        }
        // 刘海模式在顶部停靠或紧贴顶部拖放时贴物理顶端，其余位置（自由悬浮/底部/左右）正常留在工作区内
        let is_notch = self.notch || self.hud_mode == "notch";
        if is_notch
            && (matches!(self.position.as_str(), "top-center" | "top-left" | "top-right")
                || (self.position == "custom" && (self.y as f64) <= mon.y + 4.0))
        {
            y = mon.y;
        } else if h + 2.0 * MARGIN <= work.h {
            y = y.clamp(work.y + MARGIN, work.bottom() - h - MARGIN);
        } else {
            y = work.y;
        }
        (x, y)
    }

    #[cfg_attr(not(test), allow(dead_code))]
    pub fn place(&self, mon: Rect, work: Rect) -> (f64, f64) {
        let (w, h) = self.size_f();
        self.place_with_size(mon, work, w, h)
    }
}

/// 逻辑像素矩形（左上角 + 宽高）。
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Rect {
    pub fn right(&self) -> f64 {
        self.x + self.w
    }
    pub fn bottom(&self) -> f64 {
        self.y + self.h
    }
}

/// 贴边留白。8px 让 HUD 不贴着屏幕边缘（Windows 贴边会触发贴靠手势/圆角裁切）。
pub const MARGIN: f64 = 8.0;
/// 上下左右四条边框中心点磁吸归位半径（逻辑 px，约 5px 触发精准居中）。
pub const CENTER_SNAP_RADIUS: f64 = 6.0;

/// 按当前所在显示器的工作区（逻辑像素）和 HUD 形态做尺寸自适应封顶，
/// 确保小屏/高 DPI 缩放、竖屏、多屏环境下不超长、侧边不过高、且不溢出屏幕。
pub fn clamp_size_for_work(work: Rect, w: f64, h: f64, mode: &str) -> (f64, f64) {
    let max_work_w = (work.w - 2.0 * MARGIN).max(52.0);
    let max_work_h = (work.h - 2.0 * MARGIN).max(34.0);
    let (cap_w, cap_h) = if mode == "bar-vertical" {
        (
            (work.w * 0.48).clamp(320.0, 520.0),
            (work.h * 0.78).clamp(240.0, 680.0),
        )
    } else {
        match normalize_mode(mode) {
            "notch" => (
                (work.w * 0.56).clamp(380.0, 700.0),
                (work.h * 0.72).clamp(240.0, 600.0),
            ),
            _ => (
                (work.w * 0.50).clamp(320.0, 640.0),
                (work.h * 0.72).clamp(240.0, 600.0),
            ),
        }
    };
    (
        w.clamp(52.0, cap_w.min(max_work_w)),
        h.clamp(34.0, cap_h.min(max_work_h)),
    )
}

#[derive(Debug, Clone, PartialEq)]
pub struct SnapOutcome {
    pub position: String,
    pub hud_mode: String,
    pub notch: bool,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub snapped: bool,
    pub orientation_changed: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum SnapEdge {
    Left,
    Right,
    Top,
    Bottom,
}

/// 拖动松手后计算定位与形态变化：
///   1. 全形态（常规屏 bar / 竖状屏 / 刘海屏 notch）均支持随意拖放至任意位置，不强降级形态；
///   2. 当窗口对应边中点距离屏幕上/下/左/右四条边框的中心点 ≤ CENTER_SNAP_RADIUS（~5-6px）时，自动归位居中；
///   3. 常规屏（bar 且开启 edge_auto_orient）触碰左/右边框时自动变为竖状屏（62px 宽），拖离左/右边框自动恢复薄横屏（40px 高）。
pub fn snap_after_drag(
    mon: Rect,
    work: Rect,
    placed_x: f64,
    placed_y: f64,
    w: f64,
    h: f64,
    cfg: &Settings,
) -> SnapOutcome {
    let keep_notch = cfg.hud_mode == "notch" || cfg.notch;
    let mode_str = if keep_notch { "notch" } else { "bar" }.to_string();
    let was_vertical = cfg.is_vertical_bar();

    let work_cx = work.x + work.w / 2.0;
    let work_cy = work.y + work.h / 2.0;
    let win_cx = placed_x + w / 2.0;
    let win_cy = placed_y + h / 2.0;

    // 1. 检测四条边框的中心点（距中心点 ~5-6px 自动精准归位居中）
    let mut center_hit: Option<(SnapEdge, f64)> = None;
    if cfg.edge_snap {
        let top_anchor = if keep_notch { mon.y } else { work.y + MARGIN };
        let d_top = (win_cx - work_cx)
            .hypot((placed_y - work.y).max(0.0))
            .min((win_cx - work_cx).hypot(placed_y - top_anchor));

        let win_bot = placed_y + h;
        let d_bottom = (win_cx - work_cx)
            .hypot((work.bottom() - win_bot).max(0.0))
            .min((win_cx - work_cx).hypot(win_bot - (work.bottom() - MARGIN)));

        let d_left = (placed_x - work.x)
            .max(0.0)
            .hypot(win_cy - work_cy)
            .min((placed_x - (work.x + MARGIN)).hypot(win_cy - work_cy));

        let win_right = placed_x + w;
        let d_right = (work.right() - win_right)
            .max(0.0)
            .hypot(win_cy - work_cy)
            .min((win_right - (work.right() - MARGIN)).hypot(win_cy - work_cy));

        let center_candidates = [
            (cfg.snap_top, SnapEdge::Top, d_top),
            (cfg.snap_bottom, SnapEdge::Bottom, d_bottom),
            (cfg.snap_left, SnapEdge::Left, d_left),
            (cfg.snap_right, SnapEdge::Right, d_right),
        ];
        for (enabled, edge, dist) in center_candidates {
            if !enabled || dist > CENTER_SNAP_RADIUS {
                continue;
            }
            if center_hit.map(|(_, best)| dist < best).unwrap_or(true) {
                center_hit = Some((edge, dist));
            }
        }
    }

    let horizontal_restore_w = if was_vertical { 340.0 } else { w };
    let horizontal_restore_h = if was_vertical { 40.0 } else { h };
    let vertical_w = 62.0;
    let vertical_h = if was_vertical { h } else { 220.0 };

    let (position, will_be_vertical, raw_w, raw_h, raw_x, raw_y, snapped) = match center_hit {
        Some((SnapEdge::Top, _)) => {
            let (tw, th) = (horizontal_restore_w, horizontal_restore_h);
            let nx = work_cx - tw / 2.0;
            let ny = if keep_notch { mon.y } else { work.y + MARGIN };
            ("top-center".to_string(), false, tw, th, nx, ny, true)
        }
        Some((SnapEdge::Bottom, _)) => {
            let (tw, th) = (horizontal_restore_w, horizontal_restore_h);
            let nx = work_cx - tw / 2.0;
            let ny = work.bottom() - th - MARGIN;
            ("bottom-center".to_string(), false, tw, th, nx, ny, true)
        }
        Some((SnapEdge::Left, _)) => {
            let vert = !keep_notch && cfg.edge_auto_orient;
            let (tw, th) = if vert { (vertical_w, vertical_h) } else { (w, h) };
            let nx = work.x + MARGIN;
            let ny = work_cy - th / 2.0;
            ("left".to_string(), vert, tw, th, nx, ny, true)
        }
        Some((SnapEdge::Right, _)) => {
            let vert = !keep_notch && cfg.edge_auto_orient;
            let (tw, th) = if vert { (vertical_w, vertical_h) } else { (w, h) };
            let nx = work.right() - tw - MARGIN;
            let ny = work_cy - th / 2.0;
            ("right".to_string(), vert, tw, th, nx, ny, true)
        }
        None => {
            // 2. 常规屏触碰左/右边框 → 自动变为竖状屏（若垂直距中点也在 6px 内则同步居中）
            let thresh = cfg.edge_snap_threshold.clamp(8, 96) as f64;
            let dist_left = placed_x - work.x;
            let dist_right = work.right() - (placed_x + w);
            if cfg.edge_snap && !keep_notch && cfg.edge_auto_orient {
                let hit_left = cfg.snap_left && dist_left <= thresh;
                let hit_right = cfg.snap_right && dist_right <= thresh;
                if hit_left && (!hit_right || dist_left <= dist_right) {
                    let ny = if (win_cy - work_cy).abs() <= CENTER_SNAP_RADIUS {
                        work_cy - vertical_h / 2.0
                    } else {
                        win_cy - vertical_h / 2.0
                    };
                    (
                        "left".to_string(),
                        true,
                        vertical_w,
                        vertical_h,
                        work.x + MARGIN,
                        ny,
                        true,
                    )
                } else if hit_right {
                    let ny = if (win_cy - work_cy).abs() <= CENTER_SNAP_RADIUS {
                        work_cy - vertical_h / 2.0
                    } else {
                        win_cy - vertical_h / 2.0
                    };
                    (
                        "right".to_string(),
                        true,
                        vertical_w,
                        vertical_h,
                        work.right() - vertical_w - MARGIN,
                        ny,
                        true,
                    )
                } else {
                    // 3. 自由停放：若刚从竖状屏拖离边框，自动恢复薄横屏
                    let (tw, th) = (horizontal_restore_w, horizontal_restore_h);
                    let nx = if was_vertical { win_cx - tw / 2.0 } else { placed_x };
                    let ny = if was_vertical { win_cy - th / 2.0 } else { placed_y };
                    ("custom".to_string(), false, tw, th, nx, ny, false)
                }
            } else {
                // 3. 刘海屏或关闭自动转向：全屏自由移动停放，保留原形态
                let (tw, th) = (horizontal_restore_w, horizontal_restore_h);
                let nx = if was_vertical { win_cx - tw / 2.0 } else { placed_x };
                let ny = if was_vertical { win_cy - th / 2.0 } else { placed_y };
                ("custom".to_string(), false, tw, th, nx, ny, false)
            }
        }
    };

    let clamp_mode = if will_be_vertical { "bar-vertical" } else { mode_str.as_str() };
    let (cw, ch) = clamp_size_for_work(work, raw_w, raw_h, clamp_mode);
    let final_x = if cw + 2.0 * MARGIN <= work.w {
        raw_x.clamp(work.x + MARGIN, work.right() - cw - MARGIN)
    } else {
        work.x
    };
    let final_y = if keep_notch && (position == "top-center" || (position == "custom" && raw_y <= mon.y + 4.0)) {
        mon.y
    } else if ch + 2.0 * MARGIN <= work.h {
        raw_y.clamp(work.y + MARGIN, work.bottom() - ch - MARGIN)
    } else {
        work.y
    };

    SnapOutcome {
        position,
        hud_mode: mode_str,
        notch: keep_notch,
        x: final_x,
        y: final_y,
        w: cw,
        h: ch,
        snapped,
        orientation_changed: will_be_vertical != was_vertical,
    }
}

/// 拖动之后把落点（含四边磁吸后的位置与形态）写回设置：存位置模式 + 形态 + 屏幕 id + 逻辑坐标。
pub fn save_snapped_placement(
    port: u16,
    screen: &str,
    snap: &SnapOutcome,
) -> bool {
    let body = serde_json::json!({
        "position": snap.position,
        "hudMode": snap.hud_mode,
        "notch": snap.notch,
        "screen": screen,
        "x": snap.x.round() as i32,
        "y": snap.y.round() as i32,
        "width": (snap.w.round() as i32).clamp(240, 900),
        "height": (snap.h.round() as i32).clamp(120, 900),
    })
    .to_string();
    crate::http::post(port, "/api/settings", &body)
}

#[cfg(test)]
mod placement_tests {
    use super::*;

    fn win(position: &str, x: i32, y: i32) -> Settings {
        Settings { position: position.into(), x, y, ..Settings::default() }
    }
    // 1920×1080 屏，底部 40px 任务栏 → 工作区逻辑高度 1040
    fn screen() -> (Rect, Rect) {
        (Rect { x: 0.0, y: 0.0, w: 1920.0, h: 1080.0 }, Rect { x: 0.0, y: 0.0, w: 1920.0, h: 1040.0 })
    }

    #[test]
    fn top_center_sits_under_the_margin_and_is_centered() {
        let (mon, work) = screen();
        let (x, y) = win("top-center", 0, 0).place(mon, work);
        assert_eq!(y, 8.0);
        assert_eq!(x, (1920.0 - 560.0) / 2.0);
    }

    #[test]
    fn top_right_keeps_the_right_margin() {
        let (mon, work) = screen();
        let (x, y) = win("top-right", 0, 0).place(mon, work);
        assert_eq!(x, 1920.0 - 560.0 - 8.0);
        assert_eq!(y, 8.0);
    }

    #[test]
    fn custom_beyond_right_and_bottom_is_pulled_back_inside() {
        let (mon, work) = screen();
        let (x, y) = win("custom", 3000, 2000).place(mon, work);
        assert_eq!(x, 1920.0 - 560.0 - 8.0);
        assert_eq!(y, 1040.0 - 160.0 - 8.0, "不能压到任务栏下面");
    }

    #[test]
    fn negative_custom_coords_land_inside() {
        let (mon, work) = screen();
        let (x, y) = win("custom", -400, -300).place(mon, work);
        assert_eq!((x, y), (8.0, 8.0));
    }

    #[test]
    fn custom_from_another_monitor_fits_the_new_one() {
        // 1920 宽上存的位置，换到 1366×768 的副屏
        let mon = Rect { x: 1920.0, y: 0.0, w: 1366.0, h: 768.0 };
        let work = Rect { x: 1920.0, y: 0.0, w: 1366.0, h: 728.0 };
        let (x, y) = win("custom", 2800, 600).place(mon, work);
        assert_eq!(x, 1920.0 + 1366.0 - 560.0 - 8.0);
        assert_eq!(y, 728.0 - 160.0 - 8.0);
        assert!(x >= work.x && x + 560.0 <= work.right() && y + 160.0 <= work.bottom());
    }

    #[test]
    fn scale_125_percent_uses_logical_bounds() {
        // 2560×1440 物理、125% → 2048×1152 逻辑；任务栏 48 物理 = 38.4 逻辑
        let mon = Rect { x: 0.0, y: 0.0, w: 2048.0, h: 1152.0 };
        let work = Rect { x: 0.0, y: 0.0, w: 2048.0, h: 1152.0 - 38.4 };
        let (x, _) = win("top-right", 0, 0).place(mon, work);
        assert_eq!(x, 2048.0 - 560.0 - 8.0);
        assert!(x + 560.0 <= work.right());
    }

    #[test]
    fn scale_150_percent_keeps_margins_on_small_logical_area() {
        // 1920×1080 物理、150% → 1280×720 逻辑：560 宽的 HUD 仍要留两边 8px
        let mon = Rect { x: 0.0, y: 0.0, w: 1280.0, h: 720.0 };
        let work = Rect { x: 0.0, y: 0.0, w: 1280.0, h: 720.0 - 32.0 };
        let (x, y) = win("top-center", 0, 0).place(mon, work);
        assert_eq!(x, (1280.0 - 560.0) / 2.0);
        assert_eq!(y, 8.0);
        assert!(x >= 8.0 && x + 560.0 <= work.right() - 8.0);
    }

    #[test]
    fn notch_is_flush_with_the_physical_top_and_wider_than_work_still_fits() {
        let (mon, work) = screen();
        let s = Settings { notch: true, ..Settings::default() };
        let (_, y) = s.place(mon, work);
        assert_eq!(y, 0.0, "刘海模式贴物理顶端");

        // 窗口比工作区宽：贴左，不产生负边距
        let narrow = Rect { x: 0.0, y: 0.0, w: 480.0, h: 400.0 };
        let (x, _) = s.place(mon, narrow);
        assert_eq!(x, 0.0);
    }

    #[test]
    fn clamp_size_adapts_across_laptop_fhd_and_vertical_monitors() {
        let laptop = Rect { x: 0.0, y: 0.0, w: 1280.0, h: 688.0 };
        let (bw, bh) = clamp_size_for_work(laptop, 860.0, 600.0, "bar");
        assert!(bw <= 640.0, "1280x720 bar width clamped: {bw}");
        assert!(bh <= 496.0, "1280x720 bar height clamped: {bh}");

        let fhd = Rect { x: 0.0, y: 0.0, w: 1920.0, h: 1040.0 };
        let (fw, _) = clamp_size_for_work(fhd, 900.0, 80.0, "bar");
        assert_eq!(fw, 640.0, "1080p bar max capped at 640");
        let (nw, nh) = clamp_size_for_work(fhd, 900.0, 800.0, "notch");
        assert_eq!(nw, 700.0, "1080p notch width capped cleanly: {nw}");
        assert!(nh <= 600.0, "notch height capped cleanly: {nh}");

        let vertical = Rect { x: 0.0, y: 0.0, w: 1080.0, h: 1880.0 };
        let (vw, _) = clamp_size_for_work(vertical, 800.0, 80.0, "bar");
        assert_eq!(vw, 540.0, "vertical screen bar capped at 50% width");

        let left_mon = Rect { x: -1920.0, y: 0.0, w: 1920.0, h: 1040.0 };
        let mut custom = win("custom", -1500, 100);
        custom.width = 500;
        let (mx, _) = custom.place(left_mon, left_mon);
        assert!(mx < 0.0 && mx >= left_mon.x + MARGIN, "preserves negative monitor x: {mx}");
    }

    #[test]
    fn bottom_placement_and_four_edge_snap_work() {
        let (mon, work) = screen();
        let (bx, by) = win("bottom-center", 0, 0).place(mon, work);
        assert_eq!(bx, (1920.0 - 560.0) / 2.0);
        assert_eq!(by, 1040.0 - 160.0 - 8.0);

        let cfg = Settings::default();
        // 1) 常规屏拖出左边界 → 自动吸附左侧并变为竖状屏（62×220）
        let s_left = snap_after_drag(mon, work, -10.0, 320.0, 340.0, 40.0, &cfg);
        assert!(s_left.snapped);
        assert!(s_left.orientation_changed);
        assert_eq!(s_left.position, "left");
        assert_eq!(s_left.hud_mode, "bar");
        assert_eq!(s_left.x, 8.0);
        assert_eq!(s_left.w, 62.0);
        assert_eq!(s_left.h, 220.0);

        // 2) 常规屏拖出右边界 → 自动吸附右侧并变为竖状屏（62×220）
        let s_right = snap_after_drag(mon, work, 1600.0, 300.0, 340.0, 40.0, &cfg);
        assert!(s_right.snapped);
        assert!(s_right.orientation_changed);
        assert_eq!(s_right.position, "right");
        assert_eq!(s_right.hud_mode, "bar");
        assert_eq!(s_right.x, 1920.0 - 62.0 - 8.0);
        assert_eq!(s_right.w, 62.0);

        // 3) 竖状屏拖回屏幕中间 → 自动恢复超薄横屏（340×40）并自由定位
        let left_cfg = Settings { position: "left".into(), ..Settings::default() };
        let s_restore = snap_after_drag(mon, work, 520.0, 300.0, 62.0, 220.0, &left_cfg);
        assert!(!s_restore.snapped);
        assert!(s_restore.orientation_changed);
        assert_eq!(s_restore.position, "custom");
        assert_eq!(s_restore.w, 340.0);
        assert_eq!(s_restore.h, 40.0);

        // 4) 四边中心点 ~5px 磁吸居中（上/下/左/右四中心点全覆盖）
        // 上边中心：work_cx=960, 窗口中心 964 (dx=4px), y=5 -> 自动归位 top-center
        let s_top_c = snap_after_drag(mon, work, 964.0 - 170.0, 5.0, 340.0, 40.0, &cfg);
        assert!(s_top_c.snapped);
        assert_eq!(s_top_c.position, "top-center");
        assert_eq!(s_top_c.x, (1920.0 - 340.0) / 2.0);
        assert_eq!(s_top_c.y, 8.0);

        // 下边中心：work_cx=960, 窗口中心 956 (dx=4px), bottom 距底边 4px -> 自动归位 bottom-center
        let s_bot_c = snap_after_drag(mon, work, 956.0 - 170.0, 1040.0 - 40.0 - 4.0, 340.0, 40.0, &cfg);
        assert!(s_bot_c.snapped);
        assert_eq!(s_bot_c.position, "bottom-center");
        assert_eq!(s_bot_c.x, (1920.0 - 340.0) / 2.0);
        assert_eq!(s_bot_c.y, 1040.0 - 40.0 - 8.0);

        // 左边中心：work_cy=520, 窗口中心 524 (dy=4px), x=4 -> 自动归位左侧垂直居中
        let s_left_c = snap_after_drag(mon, work, 4.0, 524.0 - 20.0, 340.0, 40.0, &cfg);
        assert!(s_left_c.snapped);
        assert_eq!(s_left_c.position, "left");
        assert_eq!(s_left_c.x, 8.0);
        assert_eq!(s_left_c.y, 520.0 - 220.0 / 2.0);

        // 右边中心：work_cy=520, 窗口中心 517 (dy=3px), right 距右边 3px -> 自动归位右侧垂直居中
        let s_right_c = snap_after_drag(mon, work, 1920.0 - 340.0 - 3.0, 517.0 - 20.0, 340.0, 40.0, &cfg);
        assert!(s_right_c.snapped);
        assert_eq!(s_right_c.position, "right");
        assert_eq!(s_right_c.x, 1920.0 - 62.0 - 8.0);
        assert_eq!(s_right_c.y, 520.0 - 220.0 / 2.0);

        // 5) 距离中心点超过 6px（如 dx=40px 在顶部非中心）→ 自由停放，不强拉角落也不乱吸附
        let s_top_free = snap_after_drag(mon, work, 300.0, 12.0, 340.0, 40.0, &cfg);
        assert!(!s_top_free.snapped);
        assert_eq!(s_top_free.position, "custom");
        assert_eq!(s_top_free.x, 300.0);
        assert_eq!(s_top_free.y, 12.0);

        // 6) 刘海屏支持全屏随意移动且不降级为 bar；拖至四边中心 ~5px 自动归位居中
        let notch_cfg = Settings { hud_mode: "notch".into(), notch: true, ..Settings::default() };
        let s_notch_top = snap_after_drag(mon, work, 963.0 - 140.0, 3.0, 280.0, 38.0, &notch_cfg);
        assert!(s_notch_top.snapped);
        assert_eq!(s_notch_top.position, "top-center");
        assert_eq!(s_notch_top.hud_mode, "notch");
        assert!(s_notch_top.notch);
        assert_eq!(s_notch_top.y, 0.0);

        // 刘海屏拖到屏幕中央任意位置 → 保持 notch 自由悬浮，绝不强转 bar
        let s_notch_mid = snap_after_drag(mon, work, 620.0, 360.0, 280.0, 38.0, &notch_cfg);
        assert!(!s_notch_mid.snapped);
        assert_eq!(s_notch_mid.position, "custom");
        assert_eq!(s_notch_mid.hud_mode, "notch");
        assert!(s_notch_mid.notch);
        assert_eq!(s_notch_mid.x, 620.0);
        assert_eq!(s_notch_mid.y, 360.0);

        // 刘海屏拖到底部中心 ~5px → 保持 notch 并归位 bottom-center
        let s_notch_bot = snap_after_drag(mon, work, 962.0 - 140.0, 1040.0 - 38.0 - 4.0, 280.0, 38.0, &notch_cfg);
        assert!(s_notch_bot.snapped);
        assert_eq!(s_notch_bot.position, "bottom-center");
        assert_eq!(s_notch_bot.hud_mode, "notch");
        assert!(s_notch_bot.notch);

        // 禁用左边缘吸附时不再吸左
        let mut no_left_cfg = Settings { snap_left: false, ..Settings::default() };
        no_left_cfg.hud_mode = "bar".into();
        let s_no_left = snap_after_drag(mon, work, -20.0, 400.0, 340.0, 40.0, &no_left_cfg);
        assert_eq!(s_no_left.position, "custom");
        assert_eq!(s_no_left.hud_mode, "bar");

        // 总开关关闭时完全不吸附
        let off_cfg = Settings { edge_snap: false, ..Settings::default() };
        let s_off = snap_after_drag(mon, work, 1600.0, 300.0, 340.0, 40.0, &off_cfg);
        assert!(!s_off.snapped);
        assert_eq!(s_off.position, "custom");
        assert_eq!(s_off.hud_mode, "bar");
    }

    #[test]
    fn effective_mode_strictly_converges_to_bar_and_notch() {
        let (mon, work) = screen();
        // 停靠左右且开启 edge_auto_orient → 保持 bar 形态但进入竖状屏尺寸 (62×220)
        let left_bar = Settings { position: "left".into(), hud_mode: "bar".into(), ..Settings::default() };
        assert_eq!(left_bar.effective_mode(), "bar");
        assert!(left_bar.is_vertical_bar());
        assert_eq!(left_bar.initial_size_f(), (62.0, 220.0));

        let (px, py) = left_bar.place_with_size(mon, work, 62.0, 220.0);
        assert_eq!(px, 8.0);
        assert_eq!(py, (1040.0 - 220.0) / 2.0);

        let right_bar = Settings { position: "right".into(), hud_mode: "bar".into(), ..Settings::default() };
        let (rx, _) = right_bar.place_with_size(mon, work, 62.0, 220.0);
        assert_eq!(rx, 1920.0 - 62.0 - 8.0);

        let top_bar = Settings { position: "top-center".into(), hud_mode: "bar".into(), ..Settings::default() };
        assert!(!top_bar.is_vertical_bar());
        assert_eq!(top_bar.initial_size_f(), (340.0, 40.0));

        let notch = Settings { hud_mode: "notch".into(), notch: true, ..Settings::default() };
        assert_eq!(notch.effective_mode(), "notch");
        assert_eq!(notch.initial_size_f(), (280.0, 38.0));
    }

    #[test]
    fn parse_settings_and_try_fetch_handle_failures_cleanly() {
        assert!(parse_settings("{not valid json").is_none(), "非法 JSON 应返回 None");
        // 旧版 dock / orb 自动平滑迁移为 bar
        let legacy = parse_settings(r#"{"enabled":false,"hudMode":"dock","position":"left"}"#).expect("合法 JSON 应返回 Some");
        assert!(!legacy.enabled);
        assert_eq!(legacy.hud_mode, "bar");
        assert_eq!(legacy.position, "left");

        let notch = parse_settings(r#"{"hudMode":"notch","notch":true,"pet":{"voiceMode":"off"},"hotkeys":{"enabled":true,"voice":"LeftAlt*2","toggleHud":"Alt+Space","summonPet":"F9"}}"#).expect("合法 notch JSON");
        assert_eq!(notch.hud_mode, "notch");
        assert_eq!(notch.effective_mode(), "notch");
        assert_eq!(notch.pet_voice_mode, "off");
        assert_eq!(notch.hotkey_voice, "LeftAlt*2");
        assert_eq!(notch.hotkey_summon_pet, "F9");

        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
        let dead_port = listener.local_addr().expect("local_addr").port();
        drop(listener);
        assert!(try_fetch(dead_port).is_none(), "未监听端口应返回 None 而非默认值");
    }
}

