// 鹊楼桌面 HUD 原生外壳：tao（双透明置顶窗）+ wry / WebView2。
//
// 模块拆分（v9 Phase 3）：
//   - ipc.rs          页面 IPC 协议解析与白名单校验
//   - hud_window.rs   HUD 窗口构建、四边吸附、显示器/能力上报与自检
//   - pet_window.rs   桌宠「小鹊」窗口构建、拖拽监控与环境坐标快照
//   - mouse_lease.rs  桌宠鼠标穿透有限租约（1500ms TTL / 锁优先 / 2000ms OS 重申）
//   - watchdog.rs     休眠免疫看门狗（SuspendReceipt）与 WebView 崩溃指数退避重建
//   - hotkey.rs       跨平台全局快捷键（Win / macOS CoreGraphics / 诚实降级）与 Esc×2 急停
//   - main.rs         单实例引导、设置后台轮询与事件主循环（<= 550 行）

mod hotkey;
mod http;
mod hud_window;
mod ipc;
mod mouse_lease;
mod open_url;
mod pet_window;
mod platform;
mod settings;
mod sidecar;
mod tray;
mod watchdog;

use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant, SystemTime};

use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoop};

use hud_window::{
    apply_geometry, build_hud_webview, build_hud_window, commit_drag_placed,
    configure_webview_data_dir, report_displays, run_selftest_chrome, run_selftest_clickthrough,
    spawn_settings_poller, DragWatch, HudShared,
};
use mouse_lease::MouseLease;
use pet_window::{
    apply_pet_geometry, build_pet_env_json, build_pet_webview, build_pet_window,
    cursor_inside_window, PetDragWatch, PetShared,
};
use watchdog::{RecoveryDecision, SleepWatchdog, WebViewHealth};

const POLL: Duration = Duration::from_secs(2);
const MAX_MISSED_POLLS: u32 = 8;
const TICK: Duration = Duration::from_millis(150);
const HOTKEY_TICK: Duration = Duration::from_millis(25);
const DRAG_TICK: Duration = Duration::from_millis(16);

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

fn eval_opt(wv: &Option<wry::WebView>, js: &str) {
    if let Some(view) = wv {
        let _ = view.evaluate_script(js);
    }
}

fn main() {
    let port = port();
    if std::env::args().any(|a| a == "--selftest-clickthrough") {
        run_selftest_clickthrough();
    }
    if std::env::args().any(|a| a == "--selftest-chrome") {
        run_selftest_chrome();
    }

    let event_loop = EventLoop::new();
    if !platform::claim_single_instance(port) {
        let raised = platform::focus_existing_hud();
        println!("已有 HUD 在运行（port={port}），本实例退出；前置已有窗口={raised}");
        std::process::exit(0);
    }
    configure_webview_data_dir();
    let mut sidecar_guard = sidecar::maybe_start_sidecar(port);

    let mut cfg = settings::fetch(port);
    let (width, init_h) = cfg.initial_size_f();
    let window = match build_hud_window(&event_loop, &cfg, width, init_h) {
        Ok(w) => w,
        Err(err) => {
            eprintln!("建窗失败：{err}");
            sidecar_guard.stop();
            std::process::exit(1);
        }
    };
    let pet_window = build_pet_window(&event_loop, &cfg);

    let hud_st = HudShared {
        dyn_width: Rc::new(Cell::new(width)),
        height: Rc::new(Cell::new(init_h)),
        current_mode: Rc::new(RefCell::new(cfg.effective_mode().to_string())),
        current_position: Rc::new(RefCell::new(cfg.position.clone())),
        drag_request: Rc::new(Cell::new(None)),
        ready: Rc::new(Cell::new(false)),
        renderer_error: Rc::new(RefCell::new(None)),
    };
    let pet_st = PetShared::new();
    let url = format!("http://127.0.0.1:{port}/hud.html");
    let pet_url = format!("http://127.0.0.1:{port}/pet.html");

    let mut webview = match build_hud_webview(&window, &hud_st, &url, port) {
        Ok(wv) => Some(wv),
        Err(err) => {
            eprintln!("WebView2 初始化失败：{err}");
            sidecar_guard.stop();
            std::process::exit(1);
        }
    };
    let mut pet_webview = pet_window
        .as_ref()
        .and_then(|pw| build_pet_webview(pw, &pet_st, &pet_url, port).ok());

    report_displays(port, &window);
    apply_geometry(&window, &cfg, hud_st.dyn_width.get(), hud_st.height.get());
    if let Some(pw) = &pet_window {
        let (pw_w, pw_h) = pet_st.size.get();
        apply_pet_geometry(pw, &window, &cfg, pw_w, pw_h);
    }

    let (polled_settings, service_gone) = spawn_settings_poller(port, POLL, MAX_MISSED_POLLS);
    let tray = tray::build();

    let started_at = Instant::now();
    let mut last_poll = started_at;
    let mut last_local_save: Option<Instant> = None;
    let mut geometry_done = false;
    let mut drag: Option<DragWatch> = None;
    let mut pet_drag: Option<PetDragWatch> = None;
    let mut auto_hidden = false;
    let mut user_hidden = false;
    let mut pet_user_hidden = false;
    let mut click_through = false;
    let mut last_visible = false;
    let mut last_pet_visible = false;
    let mut last_pet_env_push = started_at;

    let mut hotkeys = hotkey::GlobalHotkeyManager::from_settings(&cfg);
    let mut sleep_wd = SleepWatchdog::new(started_at, SystemTime::now());
    let mut hud_health = WebViewHealth::new("hud", started_at);
    let mut pet_health = WebViewHealth::new("pet", started_at);

    let mut pet_lease = MouseLease::new();
    pet_lease.set_lock(cfg.pet_click_through);
    let mut pet_lease_mode = false;
    let mut pet_cursor_was_inside = false;
    let mut pet_ct_applied = false;

    event_loop.run(move |event, _target, control_flow| {
        let active_drag = drag.is_some() || pet_drag.is_some() || pet_st.env_request.get();
        let tick = if active_drag {
            DRAG_TICK
        } else if hotkeys.is_active() || hotkeys.capability().supported {
            HOTKEY_TICK
        } else {
            TICK
        };
        *control_flow = ControlFlow::WaitUntil(Instant::now() + tick);

        match event {
            Event::WindowEvent { window_id, event, .. } => match event {
                WindowEvent::CloseRequested => *control_flow = ControlFlow::Exit,
                WindowEvent::ScaleFactorChanged { .. } if window_id == window.id() => {
                    apply_geometry(&window, &cfg, hud_st.dyn_width.get(), hud_st.height.get());
                }
                _ => {}
            },
            Event::MainEventsCleared => {
                if service_gone.load(Ordering::Relaxed) {
                    *control_flow = ControlFlow::Exit;
                    return;
                }
                let now = Instant::now();

                // 1. 休眠免疫看门狗：检测墙钟跳变 > 5s，广播唤醒事件并抑制误报
                if let Some(receipt) = sleep_wd.observe(now, SystemTime::now()) {
                    eprintln!(
                        "[magpie-hud] 检测到系统休眠恢复（wall={}ms mono={}ms skew={}ms）",
                        receipt.wall_jump_ms, receipt.mono_delta_ms, receipt.skew_ms
                    );
                    pet_lease.on_suspend_resume();
                    hud_health.on_suspend_resume(now);
                    pet_health.on_suspend_resume(now);
                    let js = format!(
                        "window.__magpieSystemResume&&window.__magpieSystemResume({});",
                        receipt.to_json()
                    );
                    eval_opt(&webview, &js);
                    eval_opt(&pet_webview, &js);
                }
                let in_sleep_grace = sleep_wd.is_in_resume_grace(now);

                // 2. 守卫无边框样式与首轮几何落位
                platform::ensure_frameless_popup(&window);
                if let Some(pw) = &pet_window {
                    platform::ensure_frameless_popup(pw);
                }
                if !geometry_done {
                    apply_geometry(&window, &cfg, hud_st.dyn_width.get(), hud_st.height.get());
                    if let Some(pw) = &pet_window {
                        let (pw_w, pw_h) = pet_st.size.get();
                        apply_pet_geometry(pw, &window, &cfg, pw_w, pw_h);
                    }
                    geometry_done = true;
                }

                // 3. WebView 异常退出观测与指数退避受控重建（上限 3 次）
                if hud_st.ready.get() {
                    hud_health.mark_ready();
                }
                if let Some((code, reason)) = hud_st.renderer_error.borrow_mut().take() {
                    hud_health.record_crash(code, &reason, now);
                }
                if let RecoveryDecision::RebuildNow { attempt, reason } =
                    hud_health.poll(now, in_sleep_grace)
                {
                    eprintln!("[magpie-hud] HUD WebView 受控重建第 {attempt} 次（{reason}）");
                    hud_st.ready.set(false);
                    webview = None;
                    match build_hud_webview(&window, &hud_st, &url, port) {
                        Ok(wv) => {
                            webview = Some(wv);
                            hud_health.mark_rebuilt(now);
                        }
                        Err(err) => {
                            hud_health.record_crash(None, &format!("rebuild-err:{err}"), now);
                        }
                    }
                }
                if let Some(pw) = &pet_window {
                    if pet_st.ready.get() {
                        pet_health.mark_ready();
                    }
                    if let Some((code, reason)) = pet_st.renderer_error.borrow_mut().take() {
                        pet_health.record_crash(code, &reason, now);
                    }
                    if cfg.pet_enabled {
                        if let RecoveryDecision::RebuildNow { attempt, reason } =
                            pet_health.poll(now, in_sleep_grace)
                        {
                            eprintln!("[magpie-hud] 桌宠 WebView 受控重建第 {attempt} 次（{reason}）");
                            pet_st.ready.set(false);
                            pet_webview = None;
                            match build_pet_webview(pw, &pet_st, &pet_url, port) {
                                Ok(pwv) => {
                                    pet_webview = Some(pwv);
                                    pet_health.mark_rebuilt(now);
                                }
                                Err(err) => {
                                    pet_health.record_crash(None, &format!("rebuild-err:{err}"), now);
                                }
                            }
                        }
                    }
                }

                // 4. 托盘菜单事件
                #[cfg(any(windows, target_os = "macos"))]
                while let Ok(ev) = tray_icon::menu::MenuEvent::receiver().try_recv() {
                    let Some(t) = &tray else { continue };
                    if ev.id == t.toggle {
                        user_hidden = !user_hidden;
                    } else if ev.id == t.toggle_pet {
                        let next_pet = !cfg.pet_enabled || pet_user_hidden;
                        pet_user_hidden = !next_pet;
                        cfg.pet_enabled = next_pet;
                        std::thread::spawn(move || { let _ = settings::save_pet_enabled(port, next_pet); });
                    } else if ev.id == t.sleep_pet {
                        let next_sleep = !cfg.pet_sleep;
                        cfg.pet_sleep = next_sleep;
                        std::thread::spawn(move || { let _ = settings::save_pet_sleep(port, next_sleep); });
                    } else if ev.id == t.switch_mode {
                        let next_mode = if cfg.effective_mode() == "notch" { "bar" } else { "notch" };
                        if settings::save_mode(port, next_mode) {
                            last_local_save = Some(Instant::now());
                            if let Ok(mut slot) = polled_settings.try_lock() { *slot = None; }
                            cfg.hud_mode = next_mode.to_string();
                            cfg.notch = next_mode == "notch";
                            if cfg.notch { cfg.position = "top-center".to_string(); }
                            *hud_st.current_mode.borrow_mut() = cfg.effective_mode().to_string();
                            *hud_st.current_position.borrow_mut() = cfg.position.clone();
                            let patch = serde_json::json!({
                                "hudMode": cfg.hud_mode, "notch": cfg.notch, "position": cfg.position,
                            });
                            eval_opt(&webview, &format!("window.__magpieApplySnap&&window.__magpieApplySnap({patch});"));
                            let (nw, nh) = cfg.initial_size_f();
                            hud_st.dyn_width.set(nw);
                            hud_st.height.set(nh);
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
                    } else if ev.id == t.pet_through_lock {
                        let next_lock = !pet_lease.is_locked();
                        pet_lease.set_lock(next_lock);
                        cfg.pet_click_through = next_lock;
                    } else if ev.id == t.quit {
                        *control_flow = ControlFlow::Exit;
                    }
                }

                // 5. 首帧就绪后显隐同步
                let hud_vis = (hud_st.ready.get() || started_at.elapsed() >= Duration::from_millis(3500))
                    && !(user_hidden || auto_hidden);
                if hud_vis != last_visible {
                    platform::set_window_visible(&window, hud_vis);
                    last_visible = hud_vis;
                }
                if let Some(pw) = &pet_window {
                    let pet_vis = (pet_st.ready.get() || started_at.elapsed() >= Duration::from_millis(3500))
                        && cfg.pet_enabled && !pet_user_hidden && !auto_hidden;
                    if pet_vis != last_pet_visible {
                        platform::set_window_visible(pw, pet_vis);
                        last_pet_visible = pet_vis;
                    }
                }

                // 6. 消费后台设置快照
                if drag.is_none() {
                    if let Ok(mut slot) = polled_settings.try_lock() {
                        if let Some((fetched_at, next)) = slot.take() {
                            if !last_local_save.is_some_and(|t| fetched_at < t) {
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
                                let eff_mode_changed = cfg.effective_mode() != next.effective_mode()
                                    || cfg.is_vertical_bar() != next.is_vertical_bar();
                                let geom_changed = eff_mode_changed
                                    || next.hud_mode != cfg.hud_mode || next.position != cfg.position
                                    || next.notch != cfg.notch || next.auto_shape != cfg.auto_shape
                                    || next.width != cfg.width || next.height != cfg.height
                                    || next.screen != cfg.screen || next.x != cfg.x || next.y != cfg.y;
                                if next.pet_click_through != cfg.pet_click_through {
                                    pet_lease.set_lock(next.pet_click_through);
                                }
                                cfg = next;
                                *hud_st.current_mode.borrow_mut() = cfg.effective_mode().to_string();
                                *hud_st.current_position.borrow_mut() = cfg.position.clone();
                                if geom_changed {
                                    if eff_mode_changed {
                                        let (nw, nh) = cfg.initial_size_f();
                                        hud_st.dyn_width.set(nw);
                                        hud_st.height.set(nh);
                                    }
                                    apply_geometry(&window, &cfg, hud_st.dyn_width.get(), hud_st.height.get());
                                }
                                hotkeys.reconfigure(&cfg);
                                if pet_pos_changed {
                                    if let Some(pw) = &pet_window {
                                        let (pw_w, pw_h) = pet_st.size.get();
                                        apply_pet_geometry(pw, &window, &cfg, pw_w, pw_h);
                                    }
                                }
                            }
                        }
                    }
                }

                // 7. HUD 拖动吸附落盘
                if drag.is_none() {
                    if let Some(at) = hud_st.drag_request.take() {
                        drag = Some(DragWatch::started_at(at));
                    }
                }
                if let Some(d) = drag.as_mut() {
                    if let Some(placed) = d.observe(&window, &cfg) {
                        last_local_save = Some(Instant::now());
                        if let Ok(mut slot) = polled_settings.try_lock() { *slot = None; }
                        commit_drag_placed(&window, &webview, &hud_st, &mut cfg, placed, port);
                        drag = None;
                    }
                }

                // 8. 桌宠 MouseLease 穿透租约、拖拽状态机与环境快照
                if let Some(pw) = &pet_window {
                    if let Some(want_lock) = pet_st.ct_request.take() {
                        pet_lease.set_lock(want_lock);
                        cfg.pet_click_through = want_lock;
                    }
                    if let Some((hold, ttl_ms)) = pet_st.lease_request.take() {
                        pet_lease_mode = true;
                        pet_lease.set_hold(hold, now, ttl_ms);
                    }
                    if pet_drag.is_none() {
                        if let Some(at) = pet_st.drag_request.take() {
                            pet_drag = Some(PetDragWatch::started_at(at));
                            pet_lease.set_drag_active(true, now);
                        }
                    }
                    if let Some(pd) = pet_drag.as_mut() {
                        if let Some((px, py)) = pd.observe(pw) {
                            cfg.pet_x = px.round() as i32;
                            cfg.pet_y = py.round() as i32;
                            std::thread::spawn(move || { let _ = settings::save_pet_placement(port, px, py); });
                            pet_drag = None;
                            pet_lease.set_drag_active(false, now);
                        }
                    }

                    let cursor_in = cursor_inside_window(pw);
                    if pet_lease_mode && !pet_lease.is_locked() && cursor_in && !pet_cursor_was_inside {
                        pet_lease.set_hold(true, now, Some(600));
                    }
                    pet_cursor_was_inside = cursor_in;

                    if pet_lease.is_locked() || pet_lease_mode {
                        let decision = pet_lease.tick(now, platform::alt_shift_down());
                        if decision.should_apply && platform::set_click_through(pw, decision.click_through) {
                            pet_lease.mark_applied(decision.click_through, now);
                            pet_ct_applied = decision.click_through;
                        }
                    } else if pet_ct_applied && platform::set_click_through(pw, false) {
                        pet_ct_applied = false;
                    }

                    let push_env = pet_st.env_request.take()
                        || (cfg.pet_enabled && cfg.pet_free_flight && last_pet_env_push.elapsed() >= Duration::from_secs(2));
                    if push_env {
                        last_pet_env_push = now;
                        let env_json = build_pet_env_json(pw, &window, pet_ct_applied, pet_lease.is_locked());
                        eval_opt(&pet_webview, &format!("window.__magpiePetEnv&&window.__magpiePetEnv({env_json});"));
                    }
                }

                // 9. 全局快捷键与 Esc×2 急停派发
                for hk_ev in hotkeys.poll(now) {
                    let payload = serde_json::json!({
                        "action": hk_ev.action.as_str(),
                        "kind": hk_ev.kind.as_str(),
                    });
                    let js = format!("window.__magpieHotkey&&window.__magpieHotkey({payload});");
                    match hk_ev.action {
                        hotkey::HotkeyAction::ToggleHud => {
                            if user_hidden {
                                user_hidden = false;
                                platform::set_window_visible(&window, true);
                                last_visible = true;
                            } else {
                                eval_opt(&webview, &js);
                            }
                        }
                        hotkey::HotkeyAction::SummonPet => {
                            if let Some(pw) = &pet_window {
                                if !last_pet_visible && cfg.pet_enabled {
                                    pet_user_hidden = false;
                                    platform::set_window_visible(pw, true);
                                    last_pet_visible = true;
                                }
                            }
                            pet_st.env_request.set(true);
                            eval_opt(&pet_webview, &js);
                        }
                        hotkey::HotkeyAction::Voice => {
                            if cfg.pet_voice_mode != "off" && cfg.pet_enabled {
                                if let Some(pw) = &pet_window {
                                    if !last_pet_visible {
                                        pet_user_hidden = false;
                                        platform::set_window_visible(pw, true);
                                        last_pet_visible = true;
                                    }
                                }
                                eval_opt(&pet_webview, &js);
                            }
                        }
                        hotkey::HotkeyAction::EmergencyStop => {
                            eval_opt(&webview, &js);
                            eval_opt(&pet_webview, &js);
                        }
                    }
                }

                if last_poll.elapsed() >= POLL {
                    last_poll = now;
                    auto_hidden = platform::fullscreen_app_active();
                }
            }
            Event::LoopDestroyed => {
                sidecar_guard.stop();
            }
            _ => {}
        }
    });
}
