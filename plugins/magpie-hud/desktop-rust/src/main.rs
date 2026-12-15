// 鹊楼桌面 HUD 外壳：tao（窗口）+ wry / WebView2（页面）。
//
// 职责只有四件事，别的都交给页面（webapp/hud.html）：
//   1) 开一个无边框、置顶、不进任务栏、透明的窗口；
//   2) 把插件页面服务的 /hud.html 装进去；
//   3) 接页面的 IPC：拖动窗口、按页面量到的高度改窗口高、打开完整面板、隐藏；
//   4) 位置/尺寸跟插件设置走（platform::work_area + settings::place），拖动后写回。
//
// 为什么不再自己画（winit + softbuffer）：canvas 里没有次像素抗锯齿，中文小字糊；
// 审批按钮、输入框这些交互等于自己写一套控件库。WebView2 用系统的文字渲染，也直接
// 复用主面板那套设计 token。
//
// 端口是唯一入参（--port，默认 3477）；页面里的一切数据都由它自己去取。
mod http;
mod open_url;
mod platform;
mod settings;
mod tray;

use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tao::dpi::{LogicalPosition, LogicalSize};
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoop};
use tao::window::{Window, WindowBuilder};
use wry::WebViewBuilder;

/// 收起态高度：一条状态栏。页面脚本量到真实高度后会立刻报一次，覆盖这个值。
const BAR_H: f64 = 56.0;
/// 尺寸上下限：小于它窗口就点不中，大于它一定超出任何工作区
const MIN_W: f64 = 64.0;
const MAX_W: f64 = 900.0;
const MIN_H: f64 = 40.0;
const MAX_H: f64 = 900.0;
/// 拖动结束后这么久窗口坐标不再变化（非 Windows 兜底），或检测到左键松开后最短 16ms 立刻判边吸附
const DRAG_SETTLE: Duration = Duration::from_millis(120);
const DRAG_SETTLE_RELEASE: Duration = Duration::from_millis(16);
/// 设置轮询周期（面板里改位置/宽度后最多这么久生效）
const POLL: Duration = Duration::from_secs(2);
/// 连续失联超过该次数（~16s）判定插件已卸载/禁用/宿主已关闭，优雅退出以释放 Windows 文件锁
const MAX_MISSED_POLLS: u32 = 8;
/// 空闲轮询上限 150ms；拖动期间提速至 16ms（~60fps）确保松手零延迟落位
const TICK: Duration = Duration::from_millis(150);
const DRAG_TICK: Duration = Duration::from_millis(16);

/// 页面里按 Esc 收起来：WebView 拿到焦点时键盘事件到不了窗口，只能在页面侧接。
const INIT_JS: &str = r#"
window.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape") return;
  ev.preventDefault();
  window.ipc?.postMessage(JSON.stringify({ cmd: "hide" }));
}, true);
"#;

fn port() -> u16 {
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        if a == "--port" {
            if let Some(v) = args.next() {
                if let Ok(p) = v.parse() {
                    return p;
                }
            }
        }
    }
    3477
}

/// 建窗那一刻的占位坐标：真实位置由 apply_geometry 给。
/// 这里跟 settings::MARGIN 对齐——万一 apply_geometry 没跑成，看起来也只是「贴着上边」，
/// 而不是停在一个莫名其妙的 10px 上。
fn top_center(w: f64) -> LogicalPosition<f64> {
    LogicalPosition::new(((1920.0 - w) / 2.0).max(0.0), settings::MARGIN)
}

fn main() {
    let port = port();

    // 自检：点击穿透在本平台是否可用（真实效果要人拿鼠标试，这里只验调用成败）
    if std::env::args().any(|a| a == "--selftest-clickthrough") {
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

    // 自检：显隐切换后仍保持纯粹 WS_POPUP 无边框（WS_CAPTION=0 且 win == client），并验证可收缩至 70×260 侧边竖条
    if std::env::args().any(|a| a == "--selftest-chrome") {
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
            .with_min_inner_size(LogicalSize::new(56.0, 40.0))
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
        std::process::exit(if !has_caption && has_popup && !has_win_edge && has_no_redir && exact_rect && dock_ok { 0 } else { 1 });
    }

    let event_loop = EventLoop::new();

    // 单实例：命名互斥已经存在就说明有 HUD 在跑——把那个窗口叫到前面，本进程退出。
    // 不做这一步，双击两次就是两个 HUD 叠在一起，看起来像「窗口位置不对」。
    if !platform::claim_single_instance(port) {
        let raised = platform::focus_existing_hud();
        println!("已有 HUD 在运行（port={}），本实例退出；前置已有窗口={}", port, raised);
        std::process::exit(0);
    }

    // WebView2 默认在 exe 旁边建 `<exe>.WebView2/`：装在插件目录里就变成一堆缓存垃圾
    // （还会被打进 tarball）。指到 %LOCALAPPDATA%\magpie-hud\webview。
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

    let mut cfg = settings::fetch(port);
    let (width, init_h) = cfg.initial_size_f();

    #[allow(unused_mut)]
    let mut builder = WindowBuilder::new()
        // 单实例前置窗口靠这个标题找（platform::focus_existing_hud）
        .with_title("鹊楼")
        .with_decorations(false)
        .with_resizable(false)
        .with_minimizable(false)
        .with_maximizable(false)
        .with_always_on_top(cfg.always_on_top)
        .with_transparent(true)
        // 先藏起来：摆好位置再显示，免得用户看到窗口从屏幕中间跳过去
        .with_visible(false)
        .with_min_inner_size(LogicalSize::new(56.0, 40.0))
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
    let window: Rc<Window> = match builder.build(&event_loop) {
        Ok(w) => Rc::new(w),
        Err(err) => {
            eprintln!("建窗失败：{err}");
            std::process::exit(1);
        }
    };
    platform::apply_transparent_chrome(&window);

    // 独立透明桌宠窗口「小鹊」（与顶部 HUD 同进程双窗协同，可独立显示/隐藏/拖拽）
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
    let pet_window: Option<Rc<Window>> = pet_builder.build(&event_loop).ok().map(Rc::new);
    if let Some(pw) = &pet_window {
        platform::apply_transparent_chrome(pw);
    }

    // 页面报上来的动态宽高：药丸/刘海/星环/侧边条切换与展开收起均由页面量准后上报
    let dyn_width = Rc::new(Cell::new(width));
    let height = Rc::new(Cell::new(init_h));
    let current_mode = Rc::new(RefCell::new(cfg.effective_mode().to_string()));
    let current_position = Rc::new(RefCell::new(cfg.position.clone()));
    let drag_request: Rc<Cell<Option<Instant>>> = Rc::new(Cell::new(None));
    let pet_drag_request: Rc<Cell<Option<Instant>>> = Rc::new(Cell::new(None));
    let pet_env_request: Rc<Cell<bool>> = Rc::new(Cell::new(false));
    let pet_ct_request: Rc<Cell<Option<bool>>> = Rc::new(Cell::new(None));
    let pet_size: Rc<Cell<(f64, f64)>> = Rc::new(Cell::new((124.0, 132.0)));
    let hud_ready = Rc::new(Cell::new(false));
    let pet_ready = Rc::new(Cell::new(false));
    let url = format!("http://127.0.0.1:{port}/hud.html");
    let pet_url = format!("http://127.0.0.1:{port}/pet.html");

    // 变量要活到事件循环结束：WebView 一 drop，窗口里就只剩一片空白
    let webview = match build_webview(&window, &dyn_width, &height, &current_mode, &current_position, &url, port, &drag_request, &hud_ready) {
        Ok(wv) => wv,
        Err(err) => {
            eprintln!("WebView2 初始化失败：{err}");
            std::process::exit(1);
        }
    };
    let pet_webview = pet_window
        .as_ref()
        .and_then(|pw| {
            build_pet_webview(
                pw,
                &pet_size,
                &pet_url,
                port,
                &pet_drag_request,
                &pet_ready,
                &pet_env_request,
                &pet_ct_request,
            )
            .ok()
        });

    // 显示器清单上报给插件，页面才能渲染「显示器」选择器（>1 块屏时才显示）
    report_displays(port, &window);
    apply_geometry(&window, &cfg, dyn_width.get(), height.get());
    if let Some(pw) = &pet_window {
        let (pw_w, pw_h) = pet_size.get();
        apply_pet_geometry(pw, &window, &cfg, pw_w, pw_h);
    }

    // 后台线程异步拉取设置，绝不阻塞 Win32 GUI 事件循环导致窗口无响应或白块；
    // 若连续失联超过 MAX_MISSED_POLLS 次，说明插件已卸载/禁用或宿主已退出，通知主循环优雅退出（exit 0，不留孤儿窗/文件锁）。
    let polled_settings: Arc<Mutex<Option<(Instant, settings::Settings)>>> = Arc::new(Mutex::new(None));
    let service_gone = Arc::new(AtomicBool::new(false));
    let polled_tx = Arc::clone(&polled_settings);
    let gone_tx = Arc::clone(&service_gone);
    std::thread::spawn(move || {
        let mut missed: u32 = 0;
        let mut prev_raw: Option<String> = None;
        loop {
            std::thread::sleep(POLL);
            let fetched_at = Instant::now();
            match settings::try_fetch_if_changed(port, &mut prev_raw) {
                settings::PollSettings::Changed(next) => {
                    missed = 0;
                    if let Ok(mut slot) = polled_tx.lock() {
                        *slot = Some((fetched_at, next));
                    }
                }
                settings::PollSettings::Unchanged => {
                    missed = 0;
                }
                settings::PollSettings::Failed => {
                    missed = missed.saturating_add(1);
                    if missed >= MAX_MISSED_POLLS {
                        gone_tx.store(true, Ordering::Relaxed);
                        break;
                    }
                }
            }
        }
    });

    // 托盘：Esc 隐藏之后还能从这里回来
    let tray = tray::build();

    let started_at = Instant::now();
    let mut last_poll = Instant::now();
    let mut last_local_save: Option<Instant> = None;
    let mut geometry_done = false;
    let mut drag: Option<DragWatch> = None;
    let mut pet_drag: Option<PetDragWatch> = None;
    let mut auto_hidden = false;
    let mut user_hidden = false;
    let mut pet_user_hidden = false;
    // 穿透后窗口收不到鼠标，唯一能把它关掉的入口就是托盘菜单——所以状态放在这里
    let mut click_through = false;
    let mut pet_click_through = cfg.pet_click_through;
    let mut pet_ct_applied = false;
    let mut last_visible = false;
    let mut last_pet_visible = false;
    let mut last_pet_env_push = Instant::now();

    event_loop.run(move |event, _target, control_flow| {
        let active_drag = drag.is_some() || pet_drag.is_some() || pet_env_request.get();
        *control_flow = ControlFlow::WaitUntil(Instant::now() + if active_drag { DRAG_TICK } else { TICK });
        // 保持 WebView2 实例存活至事件循环退出
        let _keep_alive = (&webview, &pet_webview);
        match event {
            Event::WindowEvent { window_id, event, .. } => match event {
                WindowEvent::CloseRequested => *control_flow = ControlFlow::Exit,
                WindowEvent::ScaleFactorChanged { .. } if window_id == window.id() => {
                    apply_geometry(&window, &cfg, dyn_width.get(), height.get());
                }
                _ => {}
            },
            Event::MainEventsCleared => {
                if service_gone.load(Ordering::Relaxed) {
                    *control_flow = ControlFlow::Exit;
                    return;
                }
                // 持续守卫：防止 tao 内部任何异步消息把标题栏样式位写回来
                platform::ensure_frameless_popup(&window);
                if let Some(pw) = &pet_window {
                    platform::ensure_frameless_popup(pw);
                }

                // 首轮：窗口已经 map，这时设位置才算数（Windows 上建窗时的坐标会被忽略）
                if !geometry_done {
                    apply_geometry(&window, &cfg, dyn_width.get(), height.get());
                    if let Some(pw) = &pet_window {
                        let (pw_w, pw_h) = pet_size.get();
                        apply_pet_geometry(pw, &window, &cfg, pw_w, pw_h);
                    }
                    geometry_done = true;
                }

                // 托盘菜单（只有 Windows/macOS 有托盘实现）
                #[cfg(any(windows, target_os = "macos"))]
                while let Ok(ev) = tray_icon::menu::MenuEvent::receiver().try_recv() {
                    if let Some(t) = &tray {
                        if ev.id == t.toggle {
                            user_hidden = !user_hidden;
                        } else if ev.id == t.toggle_pet {
                            let next_pet = !cfg.pet_enabled || pet_user_hidden;
                            pet_user_hidden = !next_pet;
                            cfg.pet_enabled = next_pet;
                            std::thread::spawn(move || {
                                let _ = settings::save_pet_enabled(port, next_pet);
                            });
                        } else if ev.id == t.sleep_pet {
                            let next_sleep = !cfg.pet_sleep;
                            cfg.pet_sleep = next_sleep;
                            std::thread::spawn(move || {
                                let _ = settings::save_pet_sleep(port, next_sleep);
                            });
                        } else if ev.id == t.switch_mode {
                            let next_mode = match cfg.hud_mode.as_str() {
                                "bar" => "notch",
                                "notch" => "orb",
                                _ => "bar",
                            };
                            if settings::save_mode(port, next_mode) {
                                last_local_save = Some(Instant::now());
                                if let Ok(mut slot) = polled_settings.try_lock() {
                                    *slot = None;
                                }
                                cfg.hud_mode = next_mode.to_string();
                                cfg.notch = next_mode == "notch";
                                let eff = cfg.effective_mode().to_string();
                                *current_mode.borrow_mut() = eff;
                                let (nw, nh) = cfg.initial_size_f();
                                dyn_width.set(nw);
                                height.set(nh);
                                apply_geometry(&window, &cfg, nw, nh);
                            }
                        } else if ev.id == t.panel {
                            open_url::panel(port);
                        } else if ev.id == t.doctor {
                            open_url::doctor(port);
                        } else if ev.id == t.through {
                            click_through = !click_through;
                            if !platform::set_click_through(&window, click_through) {
                                click_through = false;
                                eprintln!("点击穿透在这个环境里设不了");
                            }
                        } else if ev.id == t.quit {
                            *control_flow = ControlFlow::Exit;
                        }
                    }
                }

                // 首帧透明绘制握手（{cmd:"ready"}）完成后才显现窗口，彻底消灭未渲染白块；兜底 3.5s
                let hud_can_show = hud_ready.get() || started_at.elapsed() >= Duration::from_millis(3500);
                let visible = hud_can_show && !(user_hidden || auto_hidden);
                if visible != last_visible {
                    platform::set_window_visible(&window, visible);
                    last_visible = visible;
                }
                if let Some(pw) = &pet_window {
                    let pet_can_show = pet_ready.get() || started_at.elapsed() >= Duration::from_millis(3500);
                    let p_vis = pet_can_show && cfg.pet_enabled && !pet_user_hidden && !auto_hidden;
                    if p_vis != last_pet_visible {
                        platform::set_window_visible(pw, p_vis);
                        last_pet_visible = p_vis;
                    }
                }

                // O(1) 读取后台线程采到的最新设置，绝不在 UI 线程同步阻塞 HTTP；拖动期间及过时快照一律丢弃，防止拖后回弹
                if drag.is_none() {
                    if let Ok(mut slot) = polled_settings.try_lock() {
                        if let Some((fetched_at, next)) = slot.take() {
                            let stale = last_local_save.map(|t| fetched_at < t).unwrap_or(false);
                            if !stale {
                                if !next.enabled {
                                    *control_flow = ControlFlow::Exit;
                                    return;
                                }
                                if next.always_on_top != cfg.always_on_top {
                                    platform::set_window_topmost(&window, next.always_on_top);
                                    if let Some(pw) = &pet_window {
                                        platform::set_window_topmost(pw, next.always_on_top);
                                    }
                                }
                                let pet_pos_changed = next.pet_x != cfg.pet_x || next.pet_y != cfg.pet_y;
                                let prev_eff = cfg.effective_mode().to_string();
                                let next_eff = next.effective_mode().to_string();
                                let eff_mode_changed = prev_eff != next_eff;
                                let changed = eff_mode_changed
                                    || next.hud_mode != cfg.hud_mode
                                    || next.position != cfg.position
                                    || next.notch != cfg.notch
                                    || next.auto_shape != cfg.auto_shape
                                    || next.width != cfg.width
                                    || next.height != cfg.height
                                    || next.screen != cfg.screen
                                    || next.x != cfg.x
                                    || next.y != cfg.y;
                                if changed {
                                    cfg = next;
                                    *current_mode.borrow_mut() = next_eff.clone();
                                    *current_position.borrow_mut() = cfg.position.clone();
                                    if eff_mode_changed {
                                        let (nw, nh) = cfg.initial_size_f();
                                        dyn_width.set(nw);
                                        height.set(nh);
                                    }
                                    apply_geometry(&window, &cfg, dyn_width.get(), height.get());
                                } else {
                                    cfg.always_on_top = next.always_on_top;
                                    cfg.edge_snap = next.edge_snap;
                                    cfg.edge_snap_threshold = next.edge_snap_threshold;
                                    cfg.edge_auto_orient = next.edge_auto_orient;
                                    cfg.snap_left = next.snap_left;
                                    cfg.snap_right = next.snap_right;
                                    cfg.snap_top = next.snap_top;
                                    cfg.snap_bottom = next.snap_bottom;
                                    cfg.pet_enabled = next.pet_enabled;
                                    cfg.pet_sleep = next.pet_sleep;
                                    cfg.pet_free_flight = next.pet_free_flight;
                                    if next.pet_click_through != cfg.pet_click_through {
                                        cfg.pet_click_through = next.pet_click_through;
                                        pet_click_through = next.pet_click_through;
                                    }
                                    cfg.pet_x = next.pet_x;
                                    cfg.pet_y = next.pet_y;
                                }
                                if pet_pos_changed {
                                    if let Some(pw) = &pet_window {
                                        let (pw_w, pw_h) = pet_size.get();
                                        apply_pet_geometry(pw, &window, &cfg, pw_w, pw_h);
                                    }
                                }
                            }
                        }
                    }
                }

                // 拖动落点观测放在主循环 tick（~150ms），松手后 220ms 即可完成四边磁吸与横竖形态切换
                if drag.is_none() {
                    if let Some(at) = drag_request.take() {
                        drag = Some(DragWatch::started_at(at));
                    }
                }
                if let Some(d) = drag.as_mut() {
                    if let Some(placed) = d.observe(&window, &cfg) {
                        last_local_save = Some(Instant::now());
                        if let Ok(mut slot) = polled_settings.try_lock() {
                            *slot = None;
                        }
                        let mode_changed = placed.snap.hud_mode != cfg.hud_mode;
                        cfg.position = placed.snap.position.clone();
                        cfg.hud_mode = placed.snap.hud_mode.clone();
                        cfg.notch = placed.snap.notch;
                        cfg.screen = placed.screen.clone();
                        cfg.x = placed.snap.x.round() as i32;
                        cfg.y = placed.snap.y.round() as i32;
                        cfg.width = (placed.snap.w.round() as i32).clamp(240, 900);
                        cfg.height = (placed.snap.h.round() as i32).clamp(120, 900);
                        *current_mode.borrow_mut() = cfg.effective_mode().to_string();
                        *current_position.borrow_mut() = cfg.position.clone();
                        if placed.snap.snapped || mode_changed {
                            let patch = serde_json::json!({
                                "hudMode": placed.snap.hud_mode,
                                "position": placed.snap.position,
                                "notch": placed.snap.notch,
                            });
                            let _ = webview.evaluate_script(&format!(
                                "window.__magpieApplySnap&&window.__magpieApplySnap({patch});"
                            ));
                            dyn_width.set(placed.snap.w);
                            height.set(placed.snap.h);
                            platform::set_window_bounds(
                                &window,
                                placed.snap.x,
                                placed.snap.y,
                                placed.snap.w,
                                placed.snap.h,
                            );
                        }
                        let sc = placed.screen.clone();
                        let sn = placed.snap.clone();
                        std::thread::spawn(move || {
                            if !settings::save_snapped_placement(port, &sc, &sn) {
                                eprintln!("拖动落点没能写回设置（服务没响应？）");
                            }
                        });
                        drag = None;
                    }
                }

                if let Some(pw) = &pet_window {
                    // 桌宠鼠标穿透 + Alt+Shift 临时暂停穿透（借鉴 Coopanion）
                    if let Some(want_ct) = pet_ct_request.take() {
                        pet_click_through = want_ct;
                    }
                    let effective_pet_ct = pet_click_through && !platform::alt_shift_down();
                    if effective_pet_ct != pet_ct_applied {
                        if platform::set_click_through(pw, effective_pet_ct) {
                            pet_ct_applied = effective_pet_ct;
                        }
                    }

                    // 响应桌宠环境坐标请求（工作区 / HUD 位置 / 桌宠位置 / 全局光标）
                    let should_push_env = pet_env_request.take()
                        || (cfg.pet_enabled && cfg.pet_free_flight && last_pet_env_push.elapsed() >= Duration::from_secs(2));
                    if should_push_env {
                        last_pet_env_push = Instant::now();
                        if let Some(pwv) = &pet_webview {
                            let env_json = build_pet_env_json(pw, &window, pet_click_through);
                            let _ = pwv.evaluate_script(&format!(
                                "window.__magpiePetEnv&&window.__magpiePetEnv({env_json});"
                            ));
                        }
                    }

                    if pet_drag.is_none() {
                        if let Some(at) = pet_drag_request.take() {
                            pet_drag = Some(PetDragWatch::started_at(at));
                        }
                    }
                    if let Some(pd) = pet_drag.as_mut() {
                        if let Some((px, py)) = pd.observe(pw) {
                            cfg.pet_x = px.round() as i32;
                            cfg.pet_y = py.round() as i32;
                            std::thread::spawn(move || {
                                let _ = settings::save_pet_placement(port, px, py);
                            });
                            pet_drag = None;
                        }
                    }
                }

                if last_poll.elapsed() >= POLL {
                    last_poll = Instant::now();

                    // 全屏/演示时自动收起，退出后自动回来
                    auto_hidden = platform::fullscreen_app_active();
                }
            }
            _ => {}
        }
    });
}

/// 装上页面并接好 IPC。
///
/// 三个指令都是页面为了「看起来不像个网页」才需要的：拖动、改高、开面板/收起。
/// 参数不合法时打印出来而不是静默丢弃——HUD 上出问题的时候，这行 stderr 是唯一线索。
fn build_webview(
    window: &Rc<Window>,
    dyn_width: &Rc<Cell<f64>>,
    height: &Rc<Cell<f64>>,
    current_mode: &Rc<RefCell<String>>,
    current_position: &Rc<RefCell<String>>,
    url: &str,
    port: u16,
    started: &Rc<Cell<Option<Instant>>>,
    ready: &Rc<Cell<bool>>,
) -> Result<wry::WebView, wry::Error> {
    let win = Rc::clone(window);
    let dw = Rc::clone(dyn_width);
    let h = Rc::clone(height);
    let mode_ipc = Rc::clone(current_mode);
    let pos_ipc = Rc::clone(current_position);
    let started_ipc = Rc::clone(started);
    let ready_ipc = Rc::clone(ready);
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
                    ready_ipc.set(true);
                }
                Ipc::Drag => {
                    // 系统模态拖动：拿到鼠标后自己接管移动，直到松手
                    if let Err(err) = win.drag_window() {
                        eprintln!("拖动失败：{err}");
                    }
                    started_ipc.set(Some(Instant::now()));
                }
                Ipc::Resize { w, h: want_h, mode: ipc_mode, position: ipc_pos } => {
                    if let Some(m) = ipc_mode {
                        if matches!(m.as_str(), "bar" | "notch" | "orb" | "dock") {
                            *mode_ipc.borrow_mut() = m;
                        }
                    }
                    if let Some(p) = ipc_pos {
                        if !p.is_empty() {
                            *pos_ipc.borrow_mut() = p;
                        }
                    }
                    let old_w = logical_width(&win);
                    let raw_w = w.unwrap_or(old_w);
                    let (mon, work) = mon_work_for_window(&win);
                    let mode_str = mode_ipc.borrow().clone();
                    let pos_str = pos_ipc.borrow().clone();
                    let (width, want_h) = settings::clamp_size_for_work(work, raw_w, want_h, &mode_str);
                    h.set(want_h);
                    if w.is_some() {
                        dw.set(width);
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
                                if (width - old_w).abs() > 2.0 {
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
                        let ny = if mode_str == "notch" {
                            mon.y
                        } else if pos_str.starts_with("bottom") {
                            work.bottom() - want_h - settings::MARGIN
                        } else if pos_str.starts_with("top") {
                            work.y + settings::MARGIN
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
                | Ipc::SetPetClickThrough { .. } => {}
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

/// 装上互动桌宠「小鹊」独立窗口 WebView，支持 60fps 自由飞行位移、底部锚定缩放、环境坐标查询与穿透控制。
fn build_pet_webview(
    window: &Rc<Window>,
    pet_size: &Rc<Cell<(f64, f64)>>,
    url: &str,
    port: u16,
    started: &Rc<Cell<Option<Instant>>>,
    ready: &Rc<Cell<bool>>,
    env_request: &Rc<Cell<bool>>,
    ct_request: &Rc<Cell<Option<bool>>>,
) -> Result<wry::WebView, wry::Error> {
    let win = Rc::clone(window);
    let ps = Rc::clone(pet_size);
    let started_ipc = Rc::clone(started);
    let ready_ipc = Rc::clone(ready);
    let env_ipc = Rc::clone(env_request);
    let ct_ipc = Rc::clone(ct_request);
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
                    ready_ipc.set(true);
                    env_ipc.set(true);
                }
                Ipc::DragPet | Ipc::Drag => {
                    let _ = win.drag_window();
                    started_ipc.set(Some(Instant::now()));
                }
                Ipc::MovePet { x, y } => {
                    let (w, h) = ps.get();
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
                    env_ipc.set(true);
                }
                Ipc::SetPetClickThrough { enabled } => {
                    ct_ipc.set(Some(enabled));
                }
                Ipc::ResizePet { w, h } => {
                    let (old_w, old_h) = ps.get();
                    if (old_w - w).abs() < 1.5 && (old_h - h).abs() < 1.5 {
                        return;
                    }
                    // 底部中心锚定：气泡弹出时向上扩展并按工作区夹紧，防止在屏幕边缘裁切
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
                    ps.set((w, h));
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

/// 异步把通知派发给本地服务原生 Toast 路由，绝不阻塞事件循环。
fn spawn_native_notify(port: u16, title: String, body: String) {
    std::thread::spawn(move || {
        let payload = serde_json::json!({ "title": title, "body": body }).to_string();
        let _ = http::post(port, "/api/notify/test", &payload);
    });
}

/// 页面发来的一条 IPC 指令（已校验过来源与范围）。
#[derive(Debug, PartialEq)]
enum Ipc {
    Ready,
    Drag,
    DragPet,
    Resize {
        w: Option<f64>,
        h: f64,
        mode: Option<String>,
        position: Option<String>,
    },
    ResizePet { w: f64, h: f64 },
    MovePet { x: f64, y: f64 },
    SavePetPos { x: f64, y: f64 },
    QueryPetEnv,
    SetPetClickThrough { enabled: bool },
    Open(String),
    /// 点会话行：打开完整面板并定位到这条会话（id 由 Rust 侧编码，页面不用管转义）
    OpenSession(String),
    /// 请求打开的地址不在白名单里：退回打开完整面板（不能什么都不做，人会以为按钮坏了）
    OpenPanel,
    Notify { title: String, body: String },
    Hide,
    /// 页面自己报的错（fetch 失败、脚本异常）：没有它，窗口里只剩一排「—」，
    /// 分不清是服务没起来还是页面脚本挂了
    Log(String),
    Unknown(String),
}

/// 解析一条 IPC。返回 None 表示这条不是 JSON（调用方要打日志，不能静默丢）。
fn parse_ipc(body: &str, port: u16) -> Option<Ipc> {
    let msg: serde_json::Value = serde_json::from_str(body).ok()?;
    let cmd = msg.get("cmd").and_then(|c| c.as_str());
    Some(match cmd {
        Some("ready") => Ipc::Ready,
        Some("drag") => Ipc::Drag,
        Some("drag_pet") => Ipc::DragPet,
        Some("resize") => {
            let want_h = msg
                .get("h")
                .and_then(|x| x.as_f64())
                .unwrap_or(BAR_H)
                .clamp(MIN_H, MAX_H);
            let want_w = msg
                .get("w")
                .and_then(|x| x.as_f64())
                .map(|x| x.clamp(MIN_W, MAX_W));
            let mode = msg
                .get("mode")
                .and_then(|x| x.as_str())
                .map(|s| s.to_string());
            let position = msg
                .get("position")
                .and_then(|x| x.as_str())
                .map(|s| s.to_string());
            Ipc::Resize { w: want_w, h: want_h, mode, position }
        }
        Some("resize_pet") => {
            let want_w = msg.get("w").and_then(|x| x.as_f64()).unwrap_or(124.0).clamp(96.0, 460.0);
            let want_h = msg.get("h").and_then(|x| x.as_f64()).unwrap_or(132.0).clamp(96.0, 560.0);
            Ipc::ResizePet { w: want_w, h: want_h }
        }
        Some("move_pet") => {
            let x = msg.get("x").and_then(|x| x.as_f64()).unwrap_or(0.0).clamp(-8192.0, 16384.0);
            let y = msg.get("y").and_then(|x| x.as_f64()).unwrap_or(0.0).clamp(-8192.0, 16384.0);
            Ipc::MovePet { x, y }
        }
        Some("save_pet_pos") => {
            let x = msg.get("x").and_then(|x| x.as_f64()).unwrap_or(0.0).clamp(-8192.0, 16384.0);
            let y = msg.get("y").and_then(|x| x.as_f64()).unwrap_or(0.0).clamp(-8192.0, 16384.0);
            Ipc::SavePetPos { x, y }
        }
        Some("get_pet_env") => Ipc::QueryPetEnv,
        Some("set_pet_click_through") => {
            let enabled = msg.get("enabled").and_then(|x| x.as_bool()).unwrap_or(false);
            Ipc::SetPetClickThrough { enabled }
        }
        Some("notify") => Ipc::Notify {
            title: msg.get("title").and_then(|x| x.as_str()).unwrap_or("鹊楼 Magpie HUD").to_string(),
            body: msg.get("body").and_then(|x| x.as_str()).unwrap_or("").to_string(),
        },
        Some("open") if msg.get("id").and_then(|x| x.as_str()).is_some() => {
            Ipc::OpenSession(msg.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string())
        }
        Some("open") => {
            let target = msg.get("url").and_then(|x| x.as_str()).unwrap_or("");
            // 只允许打开本机这个服务：页面上不该有能打开任意 URL 的能力
            if target.starts_with(&format!("http://127.0.0.1:{port}/")) {
                Ipc::Open(target.to_string())
            } else {
                Ipc::OpenPanel
            }
        }
        Some("hide") => Ipc::Hide,
        Some("log") => Ipc::Log(
            msg.get("text")
                .and_then(|x| x.as_str())
                .unwrap_or("<empty>")
                .to_string(),
        ),
        Some(other) => Ipc::Unknown(other.to_string()),
        None => Ipc::Unknown("<no cmd>".to_string()),
    })
}

/// 窗口当前宽度（逻辑像素）：改高度时宽度保持不变
fn logical_width(window: &Window) -> f64 {
    let scale = window.scale_factor();
    window.inner_size().width as f64 / scale
}

/// 拖动落点观察器。
///
/// 页面发 `drag` 之后窗口由系统拖着走，我们拿不到「松手」事件（鼠标事件在 WebView 里），
/// 所以只能看坐标：停住 DRAG_SETTLE 之后认为拖动结束，把落点写回设置。
struct DragWatch {
    started: Instant,
    last: Option<(i32, i32)>,
    changed_at: Instant,
}

struct Placed {
    screen: String,
    snap: settings::SnapOutcome,
}

impl DragWatch {
    /// 以「页面按下拖动的那一刻」为起点：settle 判定要从那一刻开始算，
    /// 否则按住不动的那两秒会被当成「已经停稳」。
    fn started_at(started: Instant) -> Self {
        Self { started, last: None, changed_at: started }
    }

    /// 还在按住或移动就返回 None；一旦检测到松手（或停稳）立刻执行四边磁吸并交由上层即时同步/异步落盘。
    fn observe(&mut self, window: &Window, cfg: &settings::Settings) -> Option<Placed> {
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

/// 把设置换算成窗口尺寸与位置并应用。
///
/// 单位注意：tao 的 monitor.position()/size() 是**物理像素**，而窗口坐标/尺寸走
/// **逻辑像素**。高 DPI 下两者差 1.25/1.5 倍——直接拿物理当逻辑用，125% 缩放时窗口
/// 会算到屏幕右边外面去。所以先把显示器矩形按 scale_factor 折成逻辑，再交给
/// settings::place 求位置。
///
/// 高度用页面报上来的值（height），不吃设置里的 height：窗口高度应当等于内容高度。
struct PetDragWatch {
    started: Instant,
    last: Option<(i32, i32)>,
    changed_at: Instant,
}

impl PetDragWatch {
    fn started_at(started: Instant) -> Self {
        Self { started, last: None, changed_at: started }
    }
    fn observe(&mut self, window: &Window) -> Option<(f64, f64)> {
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
fn apply_pet_geometry(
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

fn mon_work_for_window(window: &Window) -> (settings::Rect, settings::Rect) {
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

fn work_rect_for_window(window: &Window) -> settings::Rect {
    mon_work_for_window(window).1
}

/// 组装桌宠环境快照 JSON（工作区逻辑坐标、桌宠自身位置、HUD 窗口位置、全局光标位置）。
fn build_pet_env_json(pet_window: &Window, hud_window: &Window, click_through: bool) -> String {
    let scale = pet_window.scale_factor().max(1.0);
    let work = work_rect_for_window(pet_window);
    let pet_pos = pet_window.outer_position().ok().map(|p| (p.x as f64 / scale, p.y as f64 / scale));
    let pet_sz = pet_window.inner_size();
    let (pw, ph) = (pet_sz.width as f64 / scale, pet_sz.height as f64 / scale);
    let hud_scale = hud_window.scale_factor().max(1.0);
    let hud_pos = hud_window.outer_position().ok().map(|p| (p.x as f64 / hud_scale, p.y as f64 / hud_scale));
    let hud_sz = hud_window.inner_size();
    let (hw, hh) = (hud_sz.width as f64 / hud_scale, hud_sz.height as f64 / hud_scale);
    let cursor = platform::cursor_pos().map(|(cx, cy)| serde_json::json!({
        "x": (cx as f64 / scale).round(),
        "y": (cy as f64 / scale).round(),
    }));
    serde_json::json!({
        "work": { "x": work.x, "y": work.y, "w": work.w, "h": work.h },
        "pet": pet_pos.map(|(x, y)| serde_json::json!({ "x": x, "y": y, "w": pw, "h": ph })),
        "hud": hud_pos.map(|(x, y)| serde_json::json!({ "x": x, "y": y, "w": hw, "h": hh })),
        "cursor": cursor,
        "clickThrough": click_through,
    })
    .to_string()
}

fn apply_geometry(window: &Window, cfg: &settings::Settings, dyn_width: f64, height: f64) {
    let eff_mode = cfg.effective_mode();
    let (cfg_w, _) = cfg.size_f();
    let raw_w = if eff_mode == "orb" || eff_mode == "dock" || eff_mode == "notch" || eff_mode == "bar" {
        dyn_width.clamp(MIN_W, MAX_W)
    } else {
        cfg_w.clamp(MIN_W, MAX_W)
    };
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
            // 工作区（扣任务栏）拿不到就退回整屏：宁可靠边，也不要压在任务栏下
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
    let (w, h) = settings::clamp_size_for_work(work, raw_w, raw_h, eff_mode);
    let (x, y) = cfg.place_with_size(mon, work, w, h);
    platform::set_window_bounds(window, x, y, w, h);
}

fn hide(window: &Window) {
    platform::set_window_visible(window, false);
}

/// 显示器标识：优先用系统名，退化为尺寸+位置（保证同一块屏每次都算出同一个 id）
fn monitor_id(m: &tao::monitor::MonitorHandle) -> String {
    if let Some(name) = m.name() {
        if !name.is_empty() {
            return name;
        }
    }
    format!("{}_{}x{}", m.position().x, m.size().width, m.size().height)
}

/// 把显示器清单 POST 给插件服务（页面据此渲染选择器）
fn report_displays(port: u16, window: &Window) {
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
    let body = serde_json::json!({ "screens": screens }).to_string();
    let _ = http::post(port, "/api/display", &body);
}

#[cfg(test)]
mod ipc_tests {
    use super::{parse_ipc, Ipc, BAR_H, MAX_H, MIN_H};

    fn at(port: u16, body: &str) -> Ipc {
        parse_ipc(body, port).expect("合法 JSON 不该返回 None")
    }

    #[test]
    fn parses_ready_drag_and_hide() {
        assert_eq!(at(3477, r#"{"cmd":"ready"}"#), Ipc::Ready);
        assert_eq!(at(3477, r#"{"cmd":"drag"}"#), Ipc::Drag);
        assert_eq!(at(3477, r#"{"cmd":"hide"}"#), Ipc::Hide);
    }

    #[test]
    fn resize_uses_page_height() {
        assert_eq!(
            at(3477, r#"{"cmd":"resize","h":312.4}"#),
            Ipc::Resize { w: None, h: 312.4, mode: None, position: None }
        );
        assert_eq!(
            at(3477, r#"{"cmd":"resize","w":114,"h":114,"mode":"dock","position":"left"}"#),
            Ipc::Resize {
                w: Some(114.0),
                h: 114.0,
                mode: Some("dock".into()),
                position: Some("left".into()),
            }
        );
    }

    #[test]
    fn resize_clamps_both_ends() {
        assert_eq!(
            at(3477, r#"{"cmd":"resize","h":10}"#),
            Ipc::Resize { w: None, h: MIN_H, mode: None, position: None }
        );
        assert_eq!(
            at(3477, r#"{"cmd":"resize","h":9000}"#),
            Ipc::Resize { w: None, h: MAX_H, mode: None, position: None }
        );
        assert_eq!(
            at(3477, r#"{"cmd":"resize","w":10,"h":100}"#),
            Ipc::Resize { w: Some(super::MIN_W), h: 100.0, mode: None, position: None }
        );
        assert_eq!(
            at(3477, r#"{"cmd":"resize","w":9999,"h":100}"#),
            Ipc::Resize { w: Some(super::MAX_W), h: 100.0, mode: None, position: None }
        );
    }

    #[test]
    fn resize_falls_back_to_bar_height() {
        assert_eq!(
            at(3477, r#"{"cmd":"resize"}"#),
            Ipc::Resize { w: None, h: BAR_H, mode: None, position: None }
        );
        assert_eq!(
            at(3477, r#"{"cmd":"resize","h":"tall"}"#),
            Ipc::Resize { w: None, h: BAR_H, mode: None, position: None }
        );
    }

    #[test]
    fn open_only_accepts_this_port() {
        assert_eq!(
            at(3477, r#"{"cmd":"open","url":"http://127.0.0.1:3477/"}"#),
            Ipc::Open("http://127.0.0.1:3477/".to_string())
        );
    }

    #[test]
    fn open_rejects_foreign_targets() {
        // 别的端口、别的协议、外站、空字符串 —— 一律退回落完整面板
        for body in [
            r#"{"cmd":"open","url":"http://127.0.0.1:9999/"}"#,
            r#"{"cmd":"open","url":"file:///C:/Windows/"}"#,
            r#"{"cmd":"open","url":"https://evil.example/"}"#,
            r#"{"cmd":"open"}"#,
        ] {
            assert_eq!(at(3477, body), Ipc::OpenPanel, "{body}");
        }
    }

    #[test]
    fn unknown_command_is_reported_not_swallowed() {
        assert_eq!(at(3477, r#"{"cmd":"launch-missiles"}"#), Ipc::Unknown("launch-missiles".to_string()));
        assert_eq!(at(3477, r#"{"h":120}"#), Ipc::Unknown("<no cmd>".to_string()));
    }

    #[test]
    fn parses_page_log() {
        assert_eq!(at(3477, r#"{"cmd":"log","text":"state: HTTP 403"}"#), Ipc::Log("state: HTTP 403".to_string()));
        assert_eq!(at(3477, r#"{"cmd":"log"}"#), Ipc::Log("<empty>".to_string()));
    }

    #[test]
    fn open_with_session_id_targets_that_session() {
        assert_eq!(
            at(3477, r#"{"cmd":"open","id":"abc-123"}"#),
            Ipc::OpenSession("abc-123".to_string())
        );
    }

    #[test]
    fn non_json_is_none() {
        assert!(parse_ipc("not json", 3477).is_none());
        assert!(parse_ipc("", 3477).is_none());
    }

    #[test]
    fn parses_pet_and_notify_commands() {
        assert_eq!(at(3477, r#"{"cmd":"drag_pet"}"#), Ipc::DragPet);
        assert_eq!(
            at(3477, r#"{"cmd":"resize_pet","w":240,"h":320}"#),
            Ipc::ResizePet { w: 240.0, h: 320.0 }
        );
        assert_eq!(
            at(3477, r#"{"cmd":"move_pet","x":520.5,"y":210}"#),
            Ipc::MovePet { x: 520.5, y: 210.0 }
        );
        assert_eq!(
            at(3477, r#"{"cmd":"save_pet_pos","x":600,"y":400}"#),
            Ipc::SavePetPos { x: 600.0, y: 400.0 }
        );
        assert_eq!(at(3477, r#"{"cmd":"get_pet_env"}"#), Ipc::QueryPetEnv);
        assert_eq!(
            at(3477, r#"{"cmd":"set_pet_click_through","enabled":true}"#),
            Ipc::SetPetClickThrough { enabled: true }
        );
        assert_eq!(
            at(3477, r#"{"cmd":"notify","title":"T","body":"B"}"#),
            Ipc::Notify { title: "T".into(), body: "B".into() }
        );
    }
}
