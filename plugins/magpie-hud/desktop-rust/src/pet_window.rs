// 独立透明桌宠窗口「小鹊」构建、WebView IPC、几何定位、拖拽监听与环境快照。

use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::time::Instant;

use tao::dpi::{LogicalPosition, LogicalSize};
use tao::event_loop::EventLoop;
use tao::window::{Window, WindowBuilder};
use wry::WebViewBuilder;

use crate::hud_window::{
    hide, monitor_id, spawn_native_notify, work_rect_for_window, DRAG_SETTLE, DRAG_SETTLE_RELEASE,
};
use crate::ipc::{parse_ipc, Ipc};
use crate::open_url;
use crate::platform;
use crate::settings;

/// 构建独立透明桌宠窗口「小鹊」。
pub fn build_pet_window(event_loop: &EventLoop<()>, cfg: &settings::Settings) -> Option<Rc<Window>> {
    #[allow(unused_mut)]
    let mut pet_builder = WindowBuilder::new()
        .with_title("鹊楼 · 小鹊桌宠")
        .with_decorations(false)
        .with_resizable(false)
        .with_minimizable(false)
        .with_maximizable(false)
        .with_always_on_top(cfg.always_on_top)
        .with_transparent(true)
        .with_visible(false)
        .with_inner_size(LogicalSize::new(124.0, 132.0));
    #[cfg(windows)]
    {
        use tao::platform::windows::WindowBuilderExtWindows;
        pet_builder = pet_builder
            .with_skip_taskbar(true)
            .with_undecorated_shadow(false)
            .with_no_redirection_bitmap(true);
    }
    #[cfg(target_os = "macos")]
    {
        use tao::platform::macos::WindowBuilderExtMacOS;
        pet_builder = pet_builder.with_has_shadow(false);
    }
    let pet_window = pet_builder.build(event_loop).ok().map(Rc::new);
    if let Some(pw) = &pet_window {
        platform::apply_transparent_chrome(pw);
    }
    pet_window
}

/// 桌宠窗口与主循环共享状态句柄。
#[derive(Clone)]
pub struct PetShared {
    pub size: Rc<Cell<(f64, f64)>>,
    pub drag_request: Rc<Cell<Option<Instant>>>,
    pub ready: Rc<Cell<bool>>,
    pub env_request: Rc<Cell<bool>>,
    pub ct_request: Rc<Cell<Option<bool>>>,
    pub lease_request: Rc<Cell<Option<(bool, Option<u64>)>>>,
    pub renderer_error: Rc<RefCell<Option<(Option<u32>, String)>>>,
}

impl PetShared {
    pub fn new() -> Self {
        Self {
            size: Rc::new(Cell::new((124.0, 132.0))),
            drag_request: Rc::new(Cell::new(None)),
            ready: Rc::new(Cell::new(false)),
            env_request: Rc::new(Cell::new(false)),
            ct_request: Rc::new(Cell::new(None)),
            lease_request: Rc::new(Cell::new(None)),
            renderer_error: Rc::new(RefCell::new(None)),
        }
    }
}

/// 装上互动桌宠「小鹊」独立窗口 WebView，支持 60fps 自由飞行位移、底部锚定缩放、环境坐标查询与穿透租约。
pub fn build_pet_webview(
    window: &Rc<Window>,
    shared: &PetShared,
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
        .with_ipc_handler(move |req: wry::http::Request<String>| {
            let Some(msg) = parse_ipc(req.body(), port) else {
                return;
            };
            match msg {
                Ipc::Ready => {
                    st.ready.set(true);
                    st.env_request.set(true);
                }
                Ipc::DragPet | Ipc::Drag => {
                    let _ = win.drag_window();
                    st.drag_request.set(Some(Instant::now()));
                }
                Ipc::MovePet { x, y } => {
                    let (w, h) = st.size.get();
                    let work = work_rect_for_window(&win);
                    let nx = x.clamp(work.x + 2.0, (work.right() - w - 2.0).max(work.x + 2.0));
                    let ny = y.clamp(work.y + 2.0, (work.bottom() - h - 2.0).max(work.y + 2.0));
                    platform::set_window_pos_fast(&win, nx, ny);
                }
                Ipc::SavePetPos { x, y } => {
                    std::thread::spawn(move || {
                        let _ = settings::save_pet_placement(port, x, y);
                    });
                }
                Ipc::QueryPetEnv => {
                    st.env_request.set(true);
                }
                Ipc::SetPetClickThrough { enabled } => {
                    st.ct_request.set(Some(enabled));
                }
                Ipc::PetMouseLease { hold, ttl_ms } => {
                    st.lease_request.set(Some((hold, ttl_ms)));
                }
                Ipc::RendererError { code, reason } => {
                    *st.renderer_error.borrow_mut() = Some((code, reason));
                }
                Ipc::ResizePet { w, h } => {
                    let (old_w, old_h) = st.size.get();
                    if (old_w - w).abs() < 1.5 && (old_h - h).abs() < 1.5 {
                        return;
                    }
                    if let Ok(pos) = win.outer_position() {
                        let scale = win.scale_factor();
                        let work = work_rect_for_window(&win);
                        let lx = pos.x as f64 / scale;
                        let ly = pos.y as f64 / scale;
                        let raw_nx = lx - (w - old_w) / 2.0;
                        let raw_ny = ly - (h - old_h);
                        let nx = raw_nx.clamp(work.x + 6.0, (work.right() - w - 6.0).max(work.x + 6.0));
                        let ny = raw_ny.clamp(work.y + 6.0, (work.bottom() - h - 6.0).max(work.y + 6.0));
                        platform::set_window_bounds(&win, nx, ny, w, h);
                    } else {
                        win.set_inner_size(LogicalSize::new(w, h));
                    }
                    st.size.set((w, h));
                }
                Ipc::Open(target) => open_url::open(&target),
                Ipc::OpenSession(id) => open_url::session(port, &id),
                Ipc::OpenPanel => open_url::panel(port),
                Ipc::Notify { title, body } => spawn_native_notify(port, title, body),
                Ipc::Hide => hide(&win),
                Ipc::Log(text) => eprintln!("桌宠页面：{text}"),
                _ => {}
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

/// 桌宠拖动落点观察器。
pub struct PetDragWatch {
    started: Instant,
    last: Option<(i32, i32)>,
    changed_at: Instant,
}

impl PetDragWatch {
    pub fn started_at(started: Instant) -> Self {
        Self { started, last: None, changed_at: started }
    }

    pub fn observe(&mut self, window: &Window) -> Option<(f64, f64)> {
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
        let lx = pos.x as f64 / scale;
        let ly = pos.y as f64 / scale;
        Some((lx, ly))
    }
}

/// 桌宠初始/配置定位：未自定义坐标时自动停靠在目标显示器工作区右下角。
pub fn apply_pet_geometry(
    pet_window: &Window,
    hud_window: &Window,
    cfg: &settings::Settings,
    w: f64,
    h: f64,
) {
    let picked = if cfg.screen.is_empty() {
        None
    } else {
        hud_window.available_monitors().find(|m| monitor_id(m) == cfg.screen)
    };
    let handle = picked
        .or_else(|| hud_window.primary_monitor())
        .or_else(|| hud_window.current_monitor());
    let work = match handle.as_ref() {
        Some(m) => {
            let scale = m.scale_factor();
            let pos = m.position();
            let siz = m.size();
            let (wx, wy, ww, wh) =
                platform::work_area(m).unwrap_or((pos.x, pos.y, siz.width, siz.height));
            settings::Rect {
                x: wx as f64 / scale,
                y: wy as f64 / scale,
                w: ww as f64 / scale,
                h: wh as f64 / scale,
            }
        }
        None => settings::Rect { x: 0.0, y: 0.0, w: 1920.0, h: 1040.0 },
    };
    let (x, y) = if cfg.pet_x >= 0 && cfg.pet_y >= 0 {
        (
            (cfg.pet_x as f64).clamp(work.x + 6.0, (work.right() - w - 6.0).max(work.x)),
            (cfg.pet_y as f64).clamp(work.y + 6.0, (work.bottom() - h - 6.0).max(work.y)),
        )
    } else {
        (
            (work.right() - w - 24.0).max(work.x + 8.0),
            (work.bottom() - h - 18.0).max(work.y + 8.0),
        )
    };
    pet_window.set_inner_size(LogicalSize::new(w, h));
    pet_window.set_outer_position(LogicalPosition::new(x, y));
}

/// 组装桌宠环境快照 JSON（工作区逻辑坐标、桌宠自身位置、HUD 窗口位置、全局光标位置）。
pub fn build_pet_env_json(
    pet_window: &Window,
    hud_window: &Window,
    click_through: bool,
    lease_locked: bool,
) -> String {
    let scale = pet_window.scale_factor().max(1.0);
    let work = work_rect_for_window(pet_window);
    let pet_pos = pet_window
        .outer_position()
        .ok()
        .map(|p| (p.x as f64 / scale, p.y as f64 / scale));
    let pet_sz = pet_window.inner_size();
    let (pw, ph) = (pet_sz.width as f64 / scale, pet_sz.height as f64 / scale);
    let hud_scale = hud_window.scale_factor().max(1.0);
    let hud_pos = hud_window
        .outer_position()
        .ok()
        .map(|p| (p.x as f64 / hud_scale, p.y as f64 / hud_scale));
    let hud_sz = hud_window.inner_size();
    let (hw, hh) = (hud_sz.width as f64 / hud_scale, hud_sz.height as f64 / hud_scale);
    let cursor = platform::cursor_pos().map(|(cx, cy)| {
        serde_json::json!({
            "x": (cx as f64 / scale).round(),
            "y": (cy as f64 / scale).round(),
        })
    });
    serde_json::json!({
        "work": { "x": work.x, "y": work.y, "w": work.w, "h": work.h },
        "pet": pet_pos.map(|(x, y)| serde_json::json!({ "x": x, "y": y, "w": pw, "h": ph })),
        "hud": hud_pos.map(|(x, y)| serde_json::json!({ "x": x, "y": y, "w": hw, "h": hh })),
        "cursor": cursor,
        "clickThrough": click_through,
        "leaseLocked": lease_locked,
    })
    .to_string()
}

/// 判断全局鼠标光标是否落在桌宠窗口物理矩形内（用于未锁定时移入上升沿唤醒租约探针）。
pub fn cursor_inside_window(window: &Window) -> bool {
    let Some((cx, cy)) = platform::cursor_pos() else {
        return false;
    };
    let Ok(pos) = window.outer_position() else {
        return false;
    };
    let size = window.inner_size();
    cx >= pos.x
        && cx <= pos.x + size.width as i32
        && cy >= pos.y
        && cy <= pos.y + size.height as i32
}
