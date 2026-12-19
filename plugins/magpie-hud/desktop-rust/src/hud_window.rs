// 顶部 HUD 窗口构建、WebView IPC 接线、几何定位、拖拽吸附与启动自检。

use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::time::{Duration, Instant};

use tao::dpi::{LogicalPosition, LogicalSize};
use tao::event_loop::{ControlFlow, EventLoop};
use tao::window::{Window, WindowBuilder};
use wry::WebViewBuilder;

use crate::hotkey;
use crate::http;
use crate::ipc::{parse_ipc, Ipc, MAX_H, MAX_W, MIN_H, MIN_W};
use crate::open_url;
use crate::platform;
use crate::settings;

/// 拖动结束后这么久窗口坐标不再变化（非 Windows 兜底），或检测到左键松开后最短 16ms 立刻判边吸附
pub const DRAG_SETTLE: Duration = Duration::from_millis(120);
pub const DRAG_SETTLE_RELEASE: Duration = Duration::from_millis(16);

/// 兜底 Esc 隐藏：挂在冒泡阶段，仅当页面自身（hud.mjs 分级 Esc：关菜单→失焦→收抽屉→隐藏）未消费时触发。
const INIT_JS: &str = r#"
window.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape" || ev.defaultPrevented) return;
  ev.preventDefault();
  window.ipc?.postMessage(JSON.stringify({ cmd: "hide" }));
}, false);
"#;

/// 建窗那一刻的占位坐标：真实位置由 apply_geometry 给。
pub fn top_center(w: f64) -> LogicalPosition<f64> {
    LogicalPosition::new(((1920.0 - w) / 2.0).max(0.0), settings::MARGIN)
}

/// 自检：点击穿透在本平台是否可用。
pub fn run_selftest_clickthrough() -> ! {
    let el = EventLoop::new();
    let win = WindowBuilder::new()
        .with_visible(false)
        .with_transparent(true)
        .build(&el)
        .expect("自检建窗失败");
    let normal = platform::set_click_through(&win, false);
    let through = platform::set_click_through(&win, true);
    let back = platform::set_click_through(&win, false);
    println!("正常点击={normal} 穿透={through} 恢复={back}");
    std::process::exit(if normal && through && back { 0 } else { 1 });
}

/// 自检：显隐切换后仍保持纯粹 WS_POPUP 无边框，并验证可收缩至 70×260 侧边竖条。
pub fn run_selftest_chrome() -> ! {
    let mut el = EventLoop::new();
    #[allow(unused_mut)]
    let mut b = WindowBuilder::new()
        .with_title("鹊楼自检")
        .with_decorations(false)
        .with_resizable(false)
        .with_minimizable(false)
        .with_maximizable(false)
        .with_always_on_top(true)
        .with_transparent(true)
        .with_visible(false)
        .with_min_inner_size(LogicalSize::new(52.0, 34.0))
        .with_inner_size(LogicalSize::new(220.0, 64.0));
    #[cfg(windows)]
    {
        use tao::platform::windows::WindowBuilderExtWindows;
        b = b
            .with_skip_taskbar(true)
            .with_undecorated_shadow(false)
            .with_no_redirection_bitmap(true);
    }
    let win = b.build(&el).expect("自检建窗失败");
    platform::apply_transparent_chrome(&win);
    platform::set_window_visible(&win, true);
    {
        use tao::platform::run_return::EventLoopExtRunReturn;
        let deadline = Instant::now() + Duration::from_millis(80);
        el.run_return(|_ev, _target, cf| {
            if Instant::now() >= deadline {
                *cf = ControlFlow::Exit;
            } else {
                *cf = ControlFlow::Poll;
            }
        });
    }
    platform::ensure_frameless_popup(&win);
    let (style, ex, ww, wh, cw, ch) = platform::inspect_chrome(&win);
    let has_caption = (style & 0x00C8_0000) != 0;
    let has_popup = (style & 0x8000_0000) != 0;
    let has_win_edge = (ex & 0x0000_0100) != 0;
    let has_no_redir = (ex & 0x0020_0000) != 0;
    let exact_rect = ww > 0 && ww == cw && wh > 0 && wh == ch;

    platform::set_window_bounds(&win, 8.0, 120.0, 70.0, 260.0);
    {
        use tao::platform::run_return::EventLoopExtRunReturn;
        let deadline = Instant::now() + Duration::from_millis(50);
        el.run_return(|_ev, _target, cf| {
            if Instant::now() >= deadline {
                *cf = ControlFlow::Exit;
            } else {
                *cf = ControlFlow::Poll;
            }
        });
    }
    platform::ensure_frameless_popup(&win);
    let (ds, de, dww, dwh, dcw, dch) = platform::inspect_chrome(&win);
    let scale = win.scale_factor();
    let dock_ok = dww > 0
        && dww == dcw
        && dwh > 0
        && dwh == dch
        && (dww as f64 - 70.0 * scale).abs() <= 2.0
        && (dwh as f64 - 260.0 * scale).abs() <= 2.0
        && (ds & 0x00C8_0000) == 0
        && (ds & 0x8000_0000) != 0
        && (de & 0x0020_0000) != 0;

    println!(
        "style=0x{style:08X} ex=0x{ex:08X} hasCaption={has_caption} hasPopup={has_popup} hasWinEdge={has_win_edge} hasNoRedir={has_no_redir} win={ww}x{wh} client={cw}x{ch} dockWin={dww}x{dwh} dockClient={dcw}x{dch} dockOk={dock_ok}"
    );
    std::process::exit(
        if !has_caption && has_popup && !has_win_edge && has_no_redir && exact_rect && dock_ok {
            0
        } else {
            1
        },
    );
}

/// 构建无边框、置顶、透明 HUD 窗口。
pub fn build_hud_window(
    event_loop: &EventLoop<()>,
    cfg: &settings::Settings,
    width: f64,
    init_h: f64,
) -> Result<Rc<Window>, tao::error::OsError> {
    #[allow(unused_mut)]
    let mut builder = WindowBuilder::new()
        .with_title("鹊楼")
        .with_decorations(false)
        .with_resizable(false)
        .with_minimizable(false)
        .with_maximizable(false)
        .with_always_on_top(cfg.always_on_top)
        .with_transparent(true)
        .with_visible(false)
        .with_min_inner_size(LogicalSize::new(52.0, 34.0))
        .with_inner_size(LogicalSize::new(width, init_h))
        .with_position(top_center(width));
    #[cfg(windows)]
    {
        use tao::platform::windows::WindowBuilderExtWindows;
        builder = builder
            .with_skip_taskbar(true)
            .with_undecorated_shadow(false)
            .with_no_redirection_bitmap(true);
    }
    #[cfg(target_os = "macos")]
    {
        use tao::platform::macos::WindowBuilderExtMacOS;
        builder = builder.with_has_shadow(false);
    }
    let window = Rc::new(builder.build(event_loop)?);
    platform::apply_transparent_chrome(&window);
    Ok(window)
}

/// HUD 窗口与页面 IPC 共享状态句柄。
#[derive(Clone)]
pub struct HudShared {
    pub dyn_width: Rc<Cell<f64>>,
    pub height: Rc<Cell<f64>>,
    pub current_mode: Rc<RefCell<String>>,
    pub current_position: Rc<RefCell<String>>,
    pub drag_request: Rc<Cell<Option<Instant>>>,
    pub ready: Rc<Cell<bool>>,
    pub renderer_error: Rc<RefCell<Option<(Option<u32>, String)>>>,
}

/// 装上 HUD 页面并接好 IPC。
pub fn build_hud_webview(
    window: &Rc<Window>,
    shared: &HudShared,
    url: &str,
    port: u16,
) -> Result<wry::WebView, wry::Error> {
    let win = Rc::clone(window);
    let st = shared.clone();
    let builder = WebViewBuilder::new()
        .with_url(url)
        .with_transparent(true)
        .with_background_color((0, 0, 0, 0))
        .with_devtools(false)
        .with_initialization_script(INIT_JS)
        .with_ipc_handler(move |req: wry::http::Request<String>| {
            let Some(msg) = parse_ipc(req.body(), port) else {
                eprintln!("HUD IPC 不是 JSON：{:?}", req.body());
                return;
            };
            match msg {
                Ipc::Ready => {
                    st.ready.set(true);
                }
                Ipc::Drag => {
                    if let Err(err) = win.drag_window() {
                        eprintln!("拖动失败：{err}");
                    }
                    st.drag_request.set(Some(Instant::now()));
                }
                Ipc::Resize { w, h: want_h, mode: ipc_mode, position: ipc_pos } => {
                    let is_vbar_req = ipc_mode.as_deref() == Some("bar-vertical");
                    if let Some(m) = ipc_mode {
                        *st.current_mode.borrow_mut() = settings::normalize_mode(&m).to_string();
                    }
                    if let Some(p) = ipc_pos {
                        if !p.is_empty() {
                            *st.current_position.borrow_mut() = p;
                        }
                    }
                    let old_w = logical_width(&win);
                    let old_h = logical_height(&win);
                    let raw_w = w.unwrap_or(old_w);
                    let (mon, work) = mon_work_for_window(&win);
                    let mode_str = st.current_mode.borrow().clone();
                    let pos_str = st.current_position.borrow().clone();
                    let clamp_mode = if is_vbar_req || (mode_str == "bar" && matches!(pos_str.as_str(), "left" | "right")) {
                        "bar-vertical"
                    } else {
                        mode_str.as_str()
                    };
                    let (width, want_h) = settings::clamp_size_for_work(work, raw_w, want_h, clamp_mode);
                    st.height.set(want_h);
                    if w.is_some() {
                        st.dyn_width.set(width);
                    }
                    let (nx, ny) = if let Ok(pos) = win.outer_position() {
                        let scale = win.scale_factor();
                        let cur_x = pos.x as f64 / scale;
                        let cur_y = pos.y as f64 / scale;
                        let raw_nx = match pos_str.as_str() {
                            "left" | "top-left" | "bottom-left" => work.x + settings::MARGIN,
                            "right" | "top-right" | "bottom-right" => work.right() - width - settings::MARGIN,
                            "top-center" | "bottom-center" => work.x + (work.w - width) / 2.0,
                            _ => {
                                if (width - old_w).abs() > 1.0 {
                                    cur_x - (width - old_w) / 2.0
                                } else {
                                    cur_x
                                }
                            }
                        };
                        let nx = if width + 2.0 * settings::MARGIN <= work.w {
                            raw_nx.clamp(work.x + settings::MARGIN, work.right() - width - settings::MARGIN)
                        } else {
                            work.x
                        };
                        let ny = if mode_str == "notch"
                            && (pos_str.starts_with("top") || (pos_str == "custom" && cur_y <= mon.y + 4.0))
                        {
                            mon.y
                        } else if pos_str.starts_with("bottom") {
                            work.bottom() - want_h - settings::MARGIN
                        } else if pos_str.starts_with("top") {
                            work.y + settings::MARGIN
                        } else if matches!(pos_str.as_str(), "left" | "right") {
                            let cur_cy = cur_y + old_h / 2.0;
                            let work_cy = work.y + work.h / 2.0;
                            let target_y = if (cur_cy - work_cy).abs() <= settings::CENTER_SNAP_RADIUS {
                                work_cy - want_h / 2.0
                            } else {
                                cur_cy - want_h / 2.0
                            };
                            if want_h + 2.0 * settings::MARGIN <= work.h {
                                target_y.clamp(work.y + settings::MARGIN, work.bottom() - want_h - settings::MARGIN)
                            } else {
                                work.y
                            }
                        } else if want_h + 2.0 * settings::MARGIN <= work.h {
                            cur_y.clamp(work.y + settings::MARGIN, work.bottom() - want_h - settings::MARGIN)
                        } else {
                            work.y
                        };
                        (nx, ny)
                    } else {
                        let nx = if width + 2.0 * settings::MARGIN <= work.w {
                            work.x + (work.w - width) / 2.0
                        } else {
                            work.x
                        };
                        (nx, work.y + settings::MARGIN)
                    };
                    platform::set_window_bounds(&win, nx, ny, width, want_h);
                }
                Ipc::RendererError { code, reason } => {
                    *st.renderer_error.borrow_mut() = Some((code, reason));
                }
                Ipc::Open(target) => open_url::open(&target),
                Ipc::OpenSession(id) => open_url::session(port, &id),
                Ipc::OpenPanel => open_url::panel(port),
                Ipc::Notify { title, body } => spawn_native_notify(port, title, body),
                Ipc::Hide => hide(&win),
                Ipc::Log(text) => eprintln!("HUD 页面：{text}"),
                Ipc::DragPet
                | Ipc::ResizePet { .. }
                | Ipc::MovePet { .. }
                | Ipc::SavePetPos { .. }
                | Ipc::QueryPetEnv
                | Ipc::SetPetClickThrough { .. }
                | Ipc::PetMouseLease { .. } => {}
                Ipc::Unknown(other) => eprintln!("未知 IPC 指令：{other:?}"),
            }
        });
    #[cfg(target_os = "linux")]
    {
        use tao::platform::unix::WindowExtUnix;
        use wry::WebViewBuilderExtUnix;
        let vbox = window.default_vbox().ok_or_else(|| wry::Error::InitScriptError)?;
        builder.build_gtk(vbox)
    }
    #[cfg(not(target_os = "linux"))]
    {
        builder.build(&**window)
    }
}

/// 异步把通知派发给本地服务原生 Toast 路由，绝不阻塞事件循环。
pub fn spawn_native_notify(port: u16, title: String, body: String) {
    std::thread::spawn(move || {
        let payload = serde_json::json!({ "title": title, "body": body }).to_string();
        let _ = http::post(port, "/api/notify/test", &payload);
    });
}

/// 窗口当前宽度（逻辑像素）：改高度时宽度保持不变
pub fn logical_width(window: &Window) -> f64 {
    let scale = window.scale_factor();
    window.inner_size().width as f64 / scale
}

/// 窗口当前高度（逻辑像素）
pub fn logical_height(window: &Window) -> f64 {
    let scale = window.scale_factor();
    window.inner_size().height as f64 / scale
}

/// HUD 拖动落点观察器。
pub struct DragWatch {
    started: Instant,
    last: Option<(i32, i32)>,
    changed_at: Instant,
}

pub struct Placed {
    pub screen: String,
    pub snap: settings::SnapOutcome,
}

impl DragWatch {
    pub fn started_at(started: Instant) -> Self {
        Self { started, last: None, changed_at: started }
    }

    pub fn observe(&mut self, window: &Window, cfg: &settings::Settings) -> Option<Placed> {
        let Ok(pos) = window.outer_position() else {
            return None;
        };
        let now = Instant::now();
        let cur = (pos.x, pos.y);
        if self.last != Some(cur) {
            self.last = Some(cur);
            self.changed_at = now;
        }
        match platform::left_mouse_down() {
            Some(true) => {
                self.changed_at = now;
                return None;
            }
            Some(false) => {
                if now.duration_since(self.started) < DRAG_SETTLE_RELEASE {
                    return None;
                }
            }
            None => {
                if now.duration_since(self.changed_at) < DRAG_SETTLE
                    || now.duration_since(self.started) < DRAG_SETTLE
                {
                    return None;
                }
            }
        }
        let scale = window.scale_factor();
        let size = window.inner_size();
        let lx = pos.x as f64 / scale;
        let ly = pos.y as f64 / scale;
        let lw = size.width as f64 / scale;
        let lh = size.height as f64 / scale;
        let screen = window.current_monitor().map(|m| monitor_id(&m)).unwrap_or_default();
        let (mon, work) = mon_work_for_window(window);
        let snap = settings::snap_after_drag(mon, work, lx, ly, lw, lh, cfg);
        Some(Placed { screen, snap })
    }
}

pub fn mon_work_for_window(window: &Window) -> (settings::Rect, settings::Rect) {
    let handle = window
        .current_monitor()
        .or_else(|| window.primary_monitor());
    match handle.as_ref() {
        Some(m) => {
            let scale = m.scale_factor();
            let pos = m.position();
            let siz = m.size();
            let mon = settings::Rect {
                x: pos.x as f64 / scale,
                y: pos.y as f64 / scale,
                w: siz.width as f64 / scale,
                h: siz.height as f64 / scale,
            };
            let (wx, wy, ww, wh) =
                platform::work_area(m).unwrap_or((pos.x, pos.y, siz.width, siz.height));
            let work = settings::Rect {
                x: wx as f64 / scale,
                y: wy as f64 / scale,
                w: ww as f64 / scale,
                h: wh as f64 / scale,
            };
            (mon, work)
        }
        None => {
            let full = settings::Rect { x: 0.0, y: 0.0, w: 1920.0, h: 1080.0 };
            (full, full)
        }
    }
}

pub fn work_rect_for_window(window: &Window) -> settings::Rect {
    mon_work_for_window(window).1
}

pub fn apply_geometry(window: &Window, cfg: &settings::Settings, dyn_width: f64, height: f64) {
    let eff_mode = cfg.effective_mode();
    let raw_w = dyn_width.clamp(MIN_W, MAX_W);
    let raw_h = height.clamp(MIN_H, MAX_H);
    let picked = if cfg.screen.is_empty() {
        None
    } else {
        window.available_monitors().find(|m| monitor_id(m) == cfg.screen)
    };
    let handle = picked
        .or_else(|| window.current_monitor())
        .or_else(|| window.primary_monitor());
    let (mon, work) = match handle.as_ref() {
        Some(m) => {
            let scale = m.scale_factor();
            let pos = m.position();
            let siz = m.size();
            let mon = settings::Rect {
                x: pos.x as f64 / scale,
                y: pos.y as f64 / scale,
                w: siz.width as f64 / scale,
                h: siz.height as f64 / scale,
            };
            let (wx, wy, ww, wh) =
                platform::work_area(m).unwrap_or((pos.x, pos.y, siz.width, siz.height));
            let work = settings::Rect {
                x: wx as f64 / scale,
                y: wy as f64 / scale,
                w: ww as f64 / scale,
                h: wh as f64 / scale,
            };
            (mon, work)
        }
        None => (
            settings::Rect { x: 0.0, y: 0.0, w: 1920.0, h: 1080.0 },
            settings::Rect { x: 0.0, y: 0.0, w: 1920.0, h: 1080.0 },
        ),
    };
    let clamp_mode = if cfg.is_vertical_bar() { "bar-vertical" } else { eff_mode };
    let (w, h) = settings::clamp_size_for_work(work, raw_w, raw_h, clamp_mode);
    let (x, y) = cfg.place_with_size(mon, work, w, h);
    platform::set_window_bounds(window, x, y, w, h);
}

pub fn hide(window: &Window) {
    platform::set_window_visible(window, false);
}

/// 显示器标识：优先用系统名，退化为尺寸+位置（保证同一块屏每次都算出同一个 id）
pub fn monitor_id(m: &tao::monitor::MonitorHandle) -> String {
    if let Some(name) = m.name() {
        if !name.is_empty() {
            return name;
        }
    }
    format!("{}_{}x{}", m.position().x, m.size().width, m.size().height)
}

/// 把显示器清单与原生热键能力自报 POST 给插件服务（页面据此渲染显示器选择器与跨端热键状态）。
pub fn report_displays(port: u16, window: &Window) {
    let primary = window.primary_monitor().map(|m| monitor_id(&m));
    let mut screens = Vec::new();
    for m in window.available_monitors() {
        let id = monitor_id(&m);
        screens.push(serde_json::json!({
            "id": id,
            "name": id,
            "width": m.size().width,
            "height": m.size().height,
            "primary": primary.as_deref() == Some(id.as_str()),
        }));
    }
    let hk_cap = hotkey::capability();
    let body = serde_json::json!({
        "screens": screens,
        "hotkeyCapability": hk_cap.to_json(),
    })
    .to_string();
    let _ = http::post(port, "/api/display", &body);
}

/// Windows 下将 WebView2 用户数据目录指到 `%LOCALAPPDATA%\magpie-hud\webview`，避免污染插件目录。
pub fn configure_webview_data_dir() {
    #[cfg(windows)]
    {
        if std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_none() {
            let base = std::env::var_os("LOCALAPPDATA")
                .map(std::path::PathBuf::from)
                .unwrap_or_else(std::env::temp_dir);
            let dir = base.join("magpie-hud").join("webview");
            let _ = std::fs::create_dir_all(&dir);
            std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", dir);
        }
    }
}

/// 后台轮询插件设置，绝不阻塞 Win32 GUI 线程；连续失联超过 `max_missed` 次触发优雅退出。
pub fn spawn_settings_poller(
    port: u16,
    poll_interval: Duration,
    max_missed: u32,
) -> (
    std::sync::Arc<std::sync::Mutex<Option<(Instant, settings::Settings)>>>,
    std::sync::Arc<std::sync::atomic::AtomicBool>,
) {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};

    let polled: Arc<Mutex<Option<(Instant, settings::Settings)>>> = Arc::new(Mutex::new(None));
    let gone = Arc::new(AtomicBool::new(false));
    let (polled_tx, gone_tx) = (Arc::clone(&polled), Arc::clone(&gone));
    std::thread::spawn(move || {
        let mut missed: u32 = 0;
        let mut prev_raw: Option<String> = None;
        loop {
            std::thread::sleep(poll_interval);
            let fetched_at = Instant::now();
            match settings::try_fetch_if_changed(port, &mut prev_raw) {
                settings::PollSettings::Changed(next) => {
                    missed = 0;
                    if let Ok(mut slot) = polled_tx.lock() {
                        *slot = Some((fetched_at, next));
                    }
                }
                settings::PollSettings::Unchanged => missed = 0,
                settings::PollSettings::Failed => {
                    missed = missed.saturating_add(1);
                    if missed >= max_missed {
                        gone_tx.store(true, Ordering::Relaxed);
                        break;
                    }
                }
            }
        }
    });
    (polled, gone)
}

/// 应用 HUD 拖动吸附结果并异步写回设置。
pub fn commit_drag_placed(
    window: &Window,
    webview: &Option<wry::WebView>,
    hud_st: &HudShared,
    cfg: &mut settings::Settings,
    placed: Placed,
    port: u16,
) {
    let mode_changed = placed.snap.hud_mode != cfg.hud_mode;
    let pos_changed = placed.snap.position != cfg.position;
    cfg.position = placed.snap.position.clone();
    cfg.hud_mode = placed.snap.hud_mode.clone();
    cfg.notch = placed.snap.notch;
    cfg.screen = placed.screen.clone();
    cfg.x = placed.snap.x.round() as i32;
    cfg.y = placed.snap.y.round() as i32;
    cfg.width = (placed.snap.w.round() as i32).clamp(240, 900);
    cfg.height = (placed.snap.h.round() as i32).clamp(120, 900);
    *hud_st.current_mode.borrow_mut() = cfg.effective_mode().to_string();
    *hud_st.current_position.borrow_mut() = cfg.position.clone();
    if placed.snap.snapped || mode_changed || placed.snap.orientation_changed || pos_changed {
        let patch = serde_json::json!({
            "hudMode": placed.snap.hud_mode,
            "position": placed.snap.position,
            "notch": placed.snap.notch,
            "x": cfg.x,
            "y": cfg.y,
        });
        if let Some(wv) = webview {
            let _ = wv.evaluate_script(&format!(
                "window.__magpieApplySnap&&window.__magpieApplySnap({patch});"
            ));
        }
        hud_st.dyn_width.set(placed.snap.w);
        hud_st.height.set(placed.snap.h);
        platform::set_window_bounds(
            window,
            placed.snap.x,
            placed.snap.y,
            placed.snap.w,
            placed.snap.h,
        );
    }
    let (sc, sn) = (placed.screen, placed.snap);
    std::thread::spawn(move || {
        if !settings::save_snapped_placement(port, &sc, &sn) {
            eprintln!("拖动落点没能写回设置（服务没响应？）");
        }
    });
}
