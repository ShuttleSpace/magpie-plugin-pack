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
    pub pet_x: i32,
    pub pet_y: i32,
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
            pet_x: -1,
            pet_y: -1,
        }
    }
}

pub fn parse_settings(body: &str) -> Option<Settings> {
    let v = serde_json::from_str::<serde_json::Value>(body).ok()?;
    let mut s = Settings::default();
    s.enabled = v.get("enabled").and_then(|x| x.as_bool()).unwrap_or(true);
    if let Some(m) = v.get("hudMode").and_then(|x| x.as_str()) {
        s.hud_mode = m.to_string();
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
        if let Some(px) = pet.get("x").and_then(|x| x.as_i64()) {
            s.pet_x = px as i32;
        }
        if let Some(py) = pet.get("y").and_then(|x| x.as_i64()) {
            s.pet_y = py as i32;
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

/// 切换形态（药丸 / 刘海 / 圆形星环）写回设置
pub fn save_mode(port: u16, mode: &str) -> bool {
    let body = if mode == "notch" {
        serde_json::json!({ "hudMode": "notch", "notch": true, "position": "top-center" }).to_string()
    } else if mode == "bar" {
        serde_json::json!({ "hudMode": "bar", "notch": false }).to_string()
    } else {
        serde_json::json!({ "hudMode": mode }).to_string()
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
        if self.hud_mode == "notch" || (self.notch && self.hud_mode == "bar") {
            "notch"
        } else if self.hud_mode == "orb" {
            "orb"
        } else if self.hud_mode == "dock"
            || (self.auto_shape
                && self.edge_auto_orient
                && (self.position == "left" || self.position == "right"))
        {
            "dock"
        } else {
            "bar"
        }
    }

    pub fn initial_size_f(&self) -> (f64, f64) {
        if !self.auto_shape && self.width > 0 && self.height > 0 {
            return self.size_f();
        }
        match self.effective_mode() {
            "dock" => (84.0, 320.0),
            "orb" => (212.0, 212.0),
            "notch" => (580.0, 56.0),
            _ => (440.0, 56.0),
        }
    }

    pub fn size(&self) -> (u32, u32) {
        if self.hud_mode == "orb" {
            return (200, 200);
        }
        if self.hud_mode == "dock" {
            return (84, 320);
        }
        if self.hud_mode == "notch" || self.notch {
            return (620, 140);
        }
        if !self.auto_shape && self.width > 0 && self.height > 0 {
            return (self.width as u32, self.height as u32);
        }
        if self.position.starts_with("top") || self.position.starts_with("bottom") {
            return (560, 160);
        }
        if self.position == "left" || self.position == "right" {
            return (84, 320);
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
        // 刘海模式贴物理顶端（任务栏在底部/侧边时它才是真正的「顶」），不走 margin
        let is_notch = self.notch || self.hud_mode == "notch";
        if is_notch && !matches!(self.position.as_str(), "custom" | "left" | "right" | "bottom-left" | "bottom-center" | "bottom-right") {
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

/// 按当前所在显示器的工作区（逻辑像素）和 HUD 形态做尺寸自适应封顶，
/// 确保小屏/高 DPI 缩放、竖屏、多屏环境下不超长、侧边不过高、且不溢出屏幕。
pub fn clamp_size_for_work(work: Rect, w: f64, h: f64, mode: &str) -> (f64, f64) {
    let max_work_w = (work.w - 2.0 * MARGIN).max(64.0);
    let max_work_h = (work.h - 2.0 * MARGIN).max(40.0);
    let (cap_w, cap_h) = match mode {
        "bar" => (
            (work.w * 0.50).clamp(340.0, 640.0),
            (work.h * 0.72).clamp(240.0, 600.0),
        ),
        "notch" => (
            (work.w * 0.56).clamp(440.0, 700.0),
            (work.h * 0.72).clamp(240.0, 600.0),
        ),
        "dock" => (
            (work.w * 0.36).clamp(64.0, 420.0),
            (work.h * 0.68).clamp(220.0, 560.0),
        ),
        "orb" => (
            (work.w * 0.40).clamp(116.0, 440.0),
            (work.h * 0.72).clamp(116.0, 620.0),
        ),
        _ => (max_work_w.min(680.0), max_work_h.min(620.0)),
    };
    (
        w.clamp(64.0, cap_w.min(max_work_w)),
        h.clamp(40.0, cap_h.min(max_work_h)),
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
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum SnapEdge {
    Left,
    Right,
    Top,
    Bottom,
}

/// 拖动松手后计算四边磁吸与横竖形态自适应：
///   - 靠近或超出左/右边缘 → 贴边吸附，若启用 `edge_auto_orient` 则自动转为竖条 `dock`；
///   - 靠近或超出上/下边缘 → 贴边吸附，保持/恢复横向 `bar`（若原是刘海且贴顶则保留 `notch`）；
///   - 拖离左右边回到中间区域 → `custom` 并由竖条恢复为横向 `bar`。
pub fn snap_after_drag(
    mon: Rect,
    work: Rect,
    placed_x: f64,
    placed_y: f64,
    w: f64,
    h: f64,
    cfg: &Settings,
) -> SnapOutcome {
    let thresh = cfg.edge_snap_threshold.clamp(8, 96) as f64;
    let dist_left = placed_x - work.x;
    let dist_right = work.right() - (placed_x + w);
    let dist_top = placed_y - work.y;
    let dist_bottom = work.bottom() - (placed_y + h);

    let mut chosen: Option<(SnapEdge, f64)> = None;
    if cfg.edge_snap {
        if cfg.snap_left && dist_left <= 4.0 && (!cfg.snap_right || dist_left <= dist_right) {
            chosen = Some((SnapEdge::Left, dist_left));
        } else if cfg.snap_right && dist_right <= 4.0 {
            chosen = Some((SnapEdge::Right, dist_right));
        } else {
            let candidates = [
                (cfg.snap_left, SnapEdge::Left, dist_left),
                (cfg.snap_right, SnapEdge::Right, dist_right),
                (cfg.snap_top, SnapEdge::Top, dist_top),
                (cfg.snap_bottom, SnapEdge::Bottom, dist_bottom),
            ];
            for (enabled, edge, dist) in candidates {
                if !enabled || dist > thresh {
                    continue;
                }
                if chosen.map(|(_, best)| dist < best).unwrap_or(true) {
                    chosen = Some((edge, dist));
                }
            }
        }
    }

    let cx = placed_x + w / 2.0;
    let cy = placed_y + h / 2.0;
    let rel_x = ((cx - work.x) / work.w.max(1.0)).clamp(0.0, 1.0);
    let auto_orient = cfg.edge_auto_orient && cfg.hud_mode != "orb";

    let (position, hud_mode, notch, raw_w, raw_h, raw_x, raw_y, snapped) = match chosen {
        Some((SnapEdge::Left, _)) => {
            let next_mode = if auto_orient { "dock".to_string() } else { cfg.hud_mode.clone() };
            let (tw, th) = if next_mode == "dock" { (84.0, 320.0) } else { (w, h) };
            let ny = cy - th / 2.0;
            ("left".to_string(), next_mode, false, tw, th, work.x + MARGIN, ny, true)
        }
        Some((SnapEdge::Right, _)) => {
            let next_mode = if auto_orient { "dock".to_string() } else { cfg.hud_mode.clone() };
            let (tw, th) = if next_mode == "dock" { (84.0, 320.0) } else { (w, h) };
            let ny = cy - th / 2.0;
            (
                "right".to_string(),
                next_mode,
                false,
                tw,
                th,
                work.right() - tw - MARGIN,
                ny,
                true,
            )
        }
        Some((SnapEdge::Top, _)) => {
            let keep_notch = cfg.hud_mode == "notch" || cfg.notch;
            let next_mode = if auto_orient && cfg.hud_mode == "dock" {
                "bar".to_string()
            } else {
                cfg.hud_mode.clone()
            };
            let pos = if keep_notch {
                "top-center"
            } else if rel_x < 0.28 {
                "top-left"
            } else if rel_x > 0.72 {
                "top-right"
            } else {
                "top-center"
            };
            let (tw, th) = if cfg.hud_mode == "dock" && next_mode == "bar" {
                (440.0, 56.0)
            } else {
                (w, h)
            };
            let nx = match pos {
                "top-left" => work.x + MARGIN,
                "top-right" => work.right() - tw - MARGIN,
                _ => work.x + (work.w - tw) / 2.0,
            };
            let ny = if keep_notch { mon.y } else { work.y + MARGIN };
            (pos.to_string(), next_mode, keep_notch, tw, th, nx, ny, true)
        }
        Some((SnapEdge::Bottom, _)) => {
            let next_mode = if auto_orient && cfg.hud_mode == "dock" {
                "bar".to_string()
            } else {
                cfg.hud_mode.clone()
            };
            let pos = if rel_x < 0.28 {
                "bottom-left"
            } else if rel_x > 0.72 {
                "bottom-right"
            } else {
                "bottom-center"
            };
            let (tw, th) = if cfg.hud_mode == "dock" && next_mode == "bar" {
                (440.0, 56.0)
            } else {
                (w, h)
            };
            let nx = match pos {
                "bottom-left" => work.x + MARGIN,
                "bottom-right" => work.right() - tw - MARGIN,
                _ => work.x + (work.w - tw) / 2.0,
            };
            let ny = work.bottom() - th - MARGIN;
            (pos.to_string(), next_mode, false, tw, th, nx, ny, true)
        }
        None => {
            let next_mode = if auto_orient && cfg.hud_mode == "dock" {
                "bar".to_string()
            } else {
                cfg.hud_mode.clone()
            };
            let (tw, th, nx, ny) = if cfg.hud_mode == "dock" && next_mode == "bar" {
                (440.0, 56.0, cx - 220.0, cy - 28.0)
            } else {
                (w, h, placed_x, placed_y)
            };
            ("custom".to_string(), next_mode, false, tw, th, nx, ny, false)
        }
    };

    let (cw, ch) = clamp_size_for_work(work, raw_w, raw_h, &hud_mode);
    let final_x = if cw + 2.0 * MARGIN <= work.w {
        raw_x.clamp(work.x + MARGIN, work.right() - cw - MARGIN)
    } else {
        work.x
    };
    let final_y = if notch && position == "top-center" {
        mon.y
    } else if ch + 2.0 * MARGIN <= work.h {
        raw_y.clamp(work.y + MARGIN, work.bottom() - ch - MARGIN)
    } else {
        work.y
    };

    SnapOutcome {
        position,
        hud_mode,
        notch,
        x: final_x,
        y: final_y,
        w: cw,
        h: ch,
        snapped,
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
        let (_, dh) = clamp_size_for_work(fhd, 72.0, 800.0, "dock");
        assert!(dh <= 560.0, "dock height capped cleanly: {dh}");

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
        // 拖出左边界 → 自动吸附左侧 + 切换竖条 dock
        let s_left = snap_after_drag(mon, work, -35.0, 320.0, 420.0, 56.0, &cfg);
        assert!(s_left.snapped);
        assert_eq!(s_left.position, "left");
        assert_eq!(s_left.hud_mode, "dock");
        assert_eq!(s_left.x, 8.0);
        assert!(s_left.w < 100.0);

        // 拖出右边界 → 自动吸附右侧 + 切换竖条 dock
        let s_right = snap_after_drag(mon, work, 1540.0, 300.0, 420.0, 56.0, &cfg);
        assert!(s_right.snapped);
        assert_eq!(s_right.position, "right");
        assert_eq!(s_right.hud_mode, "dock");
        assert_eq!(s_right.x, 1920.0 - s_right.w - 8.0);

        // 拖到底部边界 → 自动吸附 bottom-* + 横条 bar
        let mut dock_cfg = Settings { hud_mode: "dock".into(), position: "left".into(), ..Settings::default() };
        let s_bot = snap_after_drag(mon, work, 880.0, 820.0, 70.0, 260.0, &dock_cfg);
        assert!(s_bot.snapped);
        assert_eq!(s_bot.position, "bottom-center");
        assert_eq!(s_bot.hud_mode, "bar");
        assert_eq!(s_bot.y, 1040.0 - s_bot.h - 8.0);

        // 竖条拖回屏幕中央 → custom + 恢复横条 bar
        let s_mid = snap_after_drag(mon, work, 760.0, 360.0, 70.0, 260.0, &dock_cfg);
        assert!(!s_mid.snapped);
        assert_eq!(s_mid.position, "custom");
        assert_eq!(s_mid.hud_mode, "bar");

        // 禁用左边缘吸附时不再吸左
        dock_cfg.snap_left = false;
        dock_cfg.hud_mode = "bar".into();
        let s_no_left = snap_after_drag(mon, work, -20.0, 400.0, 420.0, 56.0, &dock_cfg);
        assert_eq!(s_no_left.position, "custom");
        assert_eq!(s_no_left.hud_mode, "bar");

        // 总开关关闭时完全不吸附
        let mut off_cfg = Settings { edge_snap: false, ..Settings::default() };
        off_cfg.edge_auto_orient = true;
        let s_off = snap_after_drag(mon, work, 1600.0, 300.0, 420.0, 56.0, &off_cfg);
        assert!(!s_off.snapped);
        assert_eq!(s_off.position, "custom");
        assert_eq!(s_off.hud_mode, "bar");
    }

    #[test]
    fn effective_mode_place_with_size_and_corner_left_right_priority() {
        let (mon, work) = screen();
        let left_auto = Settings { position: "left".into(), hud_mode: "bar".into(), ..Settings::default() };
        assert_eq!(left_auto.effective_mode(), "dock");
        assert_eq!(left_auto.initial_size_f(), (84.0, 320.0));

        let (px, py) = left_auto.place_with_size(mon, work, 84.0, 320.0);
        assert_eq!(px, 8.0);
        assert_eq!(py, (1040.0 - 320.0) / 2.0);

        let right_auto = Settings { position: "right".into(), hud_mode: "bar".into(), ..Settings::default() };
        let (rx, _) = right_auto.place_with_size(mon, work, 84.0, 320.0);
        assert_eq!(rx, 1920.0 - 84.0 - 8.0);

        // 从顶部横向直接拖贴左上角/右上角时，左右贴边优先转为竖条 dock
        let cfg = Settings::default();
        let top_left_flush = snap_after_drag(mon, work, 2.0, 8.0, 440.0, 56.0, &cfg);
        assert!(top_left_flush.snapped);
        assert_eq!(top_left_flush.position, "left");
        assert_eq!(top_left_flush.hud_mode, "dock");
        assert!(top_left_flush.w <= 88.0);
        assert!(top_left_flush.h >= 220.0);

        let top_right_flush = snap_after_drag(mon, work, 1920.0 - 440.0 - 2.0, 8.0, 440.0, 56.0, &cfg);
        assert!(top_right_flush.snapped);
        assert_eq!(top_right_flush.position, "right");
        assert_eq!(top_right_flush.hud_mode, "dock");
        assert!(top_right_flush.w <= 88.0);
        assert!(top_right_flush.h >= 220.0);
    }

    #[test]
    fn parse_settings_and_try_fetch_handle_failures_cleanly() {
        assert!(parse_settings("{not valid json").is_none(), "非法 JSON 应返回 None");
        let ok = parse_settings(r#"{"enabled":false,"hudMode":"dock","position":"left"}"#).expect("合法 JSON 应返回 Some");
        assert!(!ok.enabled);
        assert_eq!(ok.hud_mode, "dock");
        assert_eq!(ok.position, "left");

        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
        let dead_port = listener.local_addr().expect("local_addr").port();
        drop(listener);
        assert!(try_fetch(dead_port).is_none(), "未监听端口应返回 None 而非默认值");
    }
}

