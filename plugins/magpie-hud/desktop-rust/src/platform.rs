// 平台相关的小能力：点击穿透、全屏应用检测、工作区、单实例。
//
// 点击穿透在 tao 里没有对应 API（winit 的 set_cursor_hittest 没被 tao 暴露），
// 所以这里直接改扩展样式：WS_EX_TRANSPARENT 让鼠标事件落到下面的窗口，
// WS_EX_LAYERED 是 Windows 允许它生效的前提。
// 全屏检测用 SHQueryUserNotificationState：这是系统给「要不要弹通知」的权威回答，
// 比自己去比窗口尺寸靠谱（能识别独占全屏、演示模式）。
use tao::window::Window;

#[cfg(windows)]
mod win_chrome {
    use tao::platform::windows::WindowExtWindows;
    use tao::window::Window;

    #[repr(C)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetWindowLongPtrW(hwnd: isize, index: i32) -> isize;
        fn SetWindowLongPtrW(hwnd: isize, index: i32, value: isize) -> isize;
        fn SetWindowPos(
            hwnd: isize,
            insert_after: isize,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
        fn ShowWindow(hwnd: isize, cmd_show: i32) -> i32;
        fn GetWindowRect(hwnd: isize, rect: *mut Rect) -> i32;
        fn GetClientRect(hwnd: isize, rect: *mut Rect) -> i32;
    }

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmSetWindowAttribute(
            hwnd: isize,
            attr: u32,
            value: *const core::ffi::c_void,
            size: u32,
        ) -> i32;
    }

    const GWL_STYLE: i32 = -16;
    const GWL_EXSTYLE: i32 = -20;

    const WS_CAPTION: u32 = 0x00C0_0000;
    const WS_THICKFRAME: u32 = 0x0004_0000;
    const WS_MINIMIZEBOX: u32 = 0x0002_0000;
    const WS_MAXIMIZEBOX: u32 = 0x0001_0000;
    const WS_SYSMENU: u32 = 0x0008_0000;
    const WS_BORDER: u32 = 0x0080_0000;
    const WS_DLGFRAME: u32 = 0x0040_0000;
    const WS_POPUP: u32 = 0x8000_0000;
    const WS_CLIPSIBLINGS: u32 = 0x0400_0000;
    const WS_CLIPCHILDREN: u32 = 0x0200_0000;

    const FORBIDDEN_STYLE: u32 = WS_CAPTION
        | WS_THICKFRAME
        | WS_MINIMIZEBOX
        | WS_MAXIMIZEBOX
        | WS_SYSMENU
        | WS_BORDER
        | WS_DLGFRAME;

    const WS_EX_WINDOWEDGE: u32 = 0x0000_0100;
    const WS_EX_CLIENTEDGE: u32 = 0x0000_0200;
    const WS_EX_DLGMODALFRAME: u32 = 0x0000_0001;
    const WS_EX_STATICEDGE: u32 = 0x0002_0000;
    const WS_EX_APPWINDOW: u32 = 0x0004_0000;
    const WS_EX_TOOLWINDOW: u32 = 0x0000_0080;
    const WS_EX_NOREDIRECTIONBITMAP: u32 = 0x0020_0000;

    const FORBIDDEN_EX: u32 = WS_EX_WINDOWEDGE
        | WS_EX_CLIENTEDGE
        | WS_EX_DLGMODALFRAME
        | WS_EX_STATICEDGE
        | WS_EX_APPWINDOW;

    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_FRAMECHANGED: u32 = 0x0020;

    const HWND_TOPMOST: isize = -1;
    const HWND_NOTOPMOST: isize = -2;
    const SW_HIDE: i32 = 0;
    const SW_SHOWNOACTIVATE: i32 = 4;

    const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
    const DWMWCP_DONOTROUND: u32 = 1;
    const DWMWA_BORDER_COLOR: u32 = 34;
    const DWMWA_COLOR_NONE: u32 = 0xFFFFFFFE;

    pub fn apply(window: &Window) {
        let hwnd = window.hwnd();
        if hwnd == 0 {
            return;
        }
        unsafe {
            let mut style = GetWindowLongPtrW(hwnd, GWL_STYLE) as usize as u32;
            style &= !FORBIDDEN_STYLE;
            style |= WS_POPUP | WS_CLIPSIBLINGS | WS_CLIPCHILDREN;
            SetWindowLongPtrW(hwnd, GWL_STYLE, style as usize as isize);

            let mut ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as usize as u32;
            ex_style &= !FORBIDDEN_EX;
            ex_style |= WS_EX_TOOLWINDOW | WS_EX_NOREDIRECTIONBITMAP;
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style as usize as isize);

            SetWindowPos(
                hwnd,
                0,
                0,
                0,
                0,
                0,
                SWP_NOSIZE | SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );

            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &DWMWCP_DONOTROUND as *const u32 as *const core::ffi::c_void,
                std::mem::size_of::<u32>() as u32,
            );
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_BORDER_COLOR,
                &DWMWA_COLOR_NONE as *const u32 as *const core::ffi::c_void,
                std::mem::size_of::<u32>() as u32,
            );
        }
    }

    pub fn ensure(window: &Window) {
        let hwnd = window.hwnd();
        if hwnd == 0 {
            return;
        }
        unsafe {
            let style = GetWindowLongPtrW(hwnd, GWL_STYLE) as usize as u32;
            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as usize as u32;
            if (style & FORBIDDEN_STYLE) != 0
                || (style & WS_POPUP) == 0
                || (ex_style & FORBIDDEN_EX) != 0
                || (ex_style & WS_EX_TOOLWINDOW) == 0
                || (ex_style & WS_EX_NOREDIRECTIONBITMAP) == 0
            {
                apply(window);
            }
        }
    }

    pub fn set_visible(window: &Window, visible: bool) {
        let hwnd = window.hwnd();
        if hwnd == 0 {
            return;
        }
        ensure(window);
        unsafe {
            ShowWindow(hwnd, if visible { SW_SHOWNOACTIVATE } else { SW_HIDE });
        }
    }

    pub fn set_topmost(window: &Window, topmost: bool) {
        let hwnd = window.hwnd();
        if hwnd == 0 {
            return;
        }
        ensure(window);
        unsafe {
            SetWindowPos(
                hwnd,
                if topmost { HWND_TOPMOST } else { HWND_NOTOPMOST },
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }

    pub fn set_bounds(window: &Window, x: f64, y: f64, w: f64, h: f64) {
        let hwnd = window.hwnd();
        if hwnd == 0 {
            return;
        }
        ensure(window);
        let scale = window.scale_factor();
        let px = (x * scale).round() as i32;
        let py = (y * scale).round() as i32;
        let pw = (w * scale).round().max(1.0) as i32;
        let ph = (h * scale).round().max(1.0) as i32;
        unsafe {
            SetWindowPos(
                hwnd,
                0,
                px,
                py,
                pw,
                ph,
                SWP_NOZORDER | SWP_NOACTIVATE,
            );
        }
    }

    pub fn set_pos_fast(window: &Window, x: f64, y: f64) {
        let hwnd = window.hwnd();
        if hwnd == 0 {
            return;
        }
        let scale = window.scale_factor();
        let px = (x * scale).round() as i32;
        let py = (y * scale).round() as i32;
        unsafe {
            SetWindowPos(
                hwnd,
                0,
                px,
                py,
                0,
                0,
                SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
            );
        }
    }

    pub fn inspect(window: &Window) -> (u32, u32, i32, i32, i32, i32) {
        let hwnd = window.hwnd();
        if hwnd == 0 {
            return (0, 0, 0, 0, 0, 0);
        }
        unsafe {
            let style = GetWindowLongPtrW(hwnd, GWL_STYLE) as usize as u32;
            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as usize as u32;
            let mut wr = Rect { left: 0, top: 0, right: 0, bottom: 0 };
            let mut cr = Rect { left: 0, top: 0, right: 0, bottom: 0 };
            GetWindowRect(hwnd, &mut wr);
            GetClientRect(hwnd, &mut cr);
            (
                style,
                ex_style,
                wr.right - wr.left,
                wr.bottom - wr.top,
                cr.right - cr.left,
                cr.bottom - cr.top,
            )
        }
    }
}

/// Windows 11 透明浮窗装饰收敛：
///   tao 0.37 在 with_decorations(false) 下仍会保留 WS_CAPTION / WS_SYSMENU 等样式位，
///   且 set_visible / set_always_on_top 会经由 thread_executor 异步调用 apply_diff 写回标题栏样式。
///   这里彻底剥离非客户区样式位并强制 WS_POPUP，并通过同步 Win32 ShowWindow/SetWindowPos 与周期守卫防止回退。
#[cfg(windows)]
pub fn apply_transparent_chrome(window: &Window) {
    win_chrome::apply(window);
}

#[cfg(not(windows))]
pub fn apply_transparent_chrome(_window: &Window) {}

/// O(1) 检查并剥离被 tao 异步队列恢复的标题栏/边框样式位。
#[cfg(windows)]
pub fn ensure_frameless_popup(window: &Window) {
    win_chrome::ensure(window);
}

#[cfg(not(windows))]
pub fn ensure_frameless_popup(_window: &Window) {}

/// 同步切换窗口显隐（Windows 上绕过 tao::Window::set_visible，防止异步恢复 WS_CAPTION）。
#[cfg(windows)]
pub fn set_window_visible(window: &Window, visible: bool) {
    win_chrome::set_visible(window, visible);
}

#[cfg(not(windows))]
pub fn set_window_visible(window: &Window, visible: bool) {
    window.set_visible(visible);
}

/// 同步切换置顶状态（Windows 上绕过 tao::Window::set_always_on_top，防止异步恢复 WS_CAPTION）。
#[cfg(windows)]
pub fn set_window_topmost(window: &Window, topmost: bool) {
    win_chrome::set_topmost(window, topmost);
}

#[cfg(not(windows))]
pub fn set_window_topmost(window: &Window, topmost: bool) {
    window.set_always_on_top(topmost);
}

/// 原子同步设置窗口位置与宽高（逻辑像素），避免拆成异步 position + size 时相互竞争或被约束截断。
#[cfg(windows)]
pub fn set_window_bounds(window: &Window, x: f64, y: f64, w: f64, h: f64) {
    win_chrome::set_bounds(window, x, y, w, h);
}

#[cfg(not(windows))]
pub fn set_window_bounds(window: &Window, x: f64, y: f64, w: f64, h: f64) {
    use tao::dpi::{LogicalPosition, LogicalSize};
    window.set_inner_size(LogicalSize::new(w, h));
    window.set_outer_position(LogicalPosition::new(x, y));
}

/// 60fps 平滑原子位移（不改尺寸、不抢焦点，供小鹊桌宠自由飞行使用）。
#[cfg(windows)]
pub fn set_window_pos_fast(window: &Window, x: f64, y: f64) {
    win_chrome::set_pos_fast(window, x, y);
}

#[cfg(not(windows))]
pub fn set_window_pos_fast(window: &Window, x: f64, y: f64) {
    use tao::dpi::LogicalPosition;
    window.set_outer_position(LogicalPosition::new(x, y));
}

/// 读取全局鼠标指针位置（物理像素），供小鹊「唤来光标旁」与眼动/跟随互动。
#[cfg(windows)]
pub fn cursor_pos() -> Option<(i32, i32)> {
    #[repr(C)]
    struct POINT {
        x: i32,
        y: i32,
    }
    #[link(name = "user32")]
    extern "system" {
        fn GetCursorPos(pt: *mut POINT) -> i32;
    }
    let mut pt = POINT { x: 0, y: 0 };
    if unsafe { GetCursorPos(&mut pt) } != 0 {
        Some((pt.x, pt.y))
    } else {
        None
    }
}

#[cfg(not(windows))]
pub fn cursor_pos() -> Option<(i32, i32)> {
    None
}

/// 检测是否同时按住 Alt+Shift：用于在鼠标穿透模式下临时暂停穿透，方便用户点选/拖动小鹊。
#[cfg(windows)]
pub fn alt_shift_down() -> bool {
    #[link(name = "user32")]
    extern "system" {
        fn GetAsyncKeyState(vkey: i32) -> i16;
    }
    const VK_SHIFT: i32 = 0x10;
    const VK_MENU: i32 = 0x12;
    unsafe {
        (((GetAsyncKeyState(VK_MENU) as u16) & 0x8000) != 0)
            && (((GetAsyncKeyState(VK_SHIFT) as u16) & 0x8000) != 0)
    }
}

#[cfg(not(windows))]
pub fn alt_shift_down() -> bool {
    false
}

/// 返回 (style, ex_style, win_w, win_h, client_w, client_h)，供 --selftest-chrome 验证无边框。
#[cfg(windows)]
pub fn inspect_chrome(window: &Window) -> (u32, u32, i32, i32, i32, i32) {
    win_chrome::inspect(window)
}

#[cfg(not(windows))]
pub fn inspect_chrome(_window: &Window) -> (u32, u32, i32, i32, i32, i32) {
    (0, 0, 0, 0, 0, 0)
}

/// on=true 表示开启穿透（HUD 不再接收鼠标）。返回是否设置成功。
#[cfg(windows)]
pub fn set_click_through(window: &Window, on: bool) -> bool {
    use tao::platform::windows::WindowExtWindows;

    const GWL_EXSTYLE: i32 = -20;
    const WS_EX_TRANSPARENT: isize = 0x0000_0020;
    const WS_EX_LAYERED: isize = 0x0008_0000;

    #[link(name = "user32")]
    extern "system" {
        fn GetWindowLongPtrW(hwnd: isize, index: i32) -> isize;
        fn SetWindowLongPtrW(hwnd: isize, index: i32, value: isize) -> isize;
    }

    let hwnd = window.hwnd();
    if hwnd == 0 {
        return false;
    }
    let mut style = unsafe { GetWindowLongPtrW(hwnd, GWL_EXSTYLE) };
    if on {
        style |= WS_EX_TRANSPARENT | WS_EX_LAYERED;
    } else {
        style &= !WS_EX_TRANSPARENT;
    }
    unsafe { SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style) };
    // SetWindowLongPtr 的返回值 0 既可能是「旧值就是 0」也可能是失败，
    // 所以不靠返回值判断，直接把扩展样式读回来核对目标位。
    let after = unsafe { GetWindowLongPtrW(hwnd, GWL_EXSTYLE) };
    ((after & WS_EX_TRANSPARENT) != 0) == on
}

#[cfg(target_os = "macos")]
pub fn set_click_through(window: &Window, on: bool) -> bool {
    use core::ffi::{c_char, c_void};
    use tao::platform::macos::WindowExtMacOS;

    #[link(name = "objc")]
    extern "C" {
        fn sel_registerName(name: *const c_char) -> *const c_void;
        fn objc_msgSend();
    }

    let ns_window = window.ns_window();
    if ns_window.is_null() {
        return false;
    }
    unsafe {
        let sel = sel_registerName(b"setIgnoresMouseEvents:\0".as_ptr() as *const c_char);
        let send: extern "C" fn(*mut c_void, *const c_void, i8) =
            std::mem::transmute(objc_msgSend as *const ());
        send(ns_window, sel, if on { 1 } else { 0 });
    }
    true
}

#[cfg(all(not(windows), not(target_os = "macos")))]
pub fn set_click_through(_window: &Window, _on: bool) -> bool {
    false // X11/Wayland 没有统一的「整窗穿透」开关
}

/// 系统当前是否处于「不该打扰」的状态（全屏 / 演示）。
#[cfg(windows)]
pub fn fullscreen_app_active() -> bool {
    let mut state: i32 = 0;
    // 直接链接 shell32：比 LoadLibrary/GetProcAddress 简单，mingw 提供 libshell32.a
    let hr = unsafe { SHQueryUserNotificationState(&mut state) };
    hr == 0 && should_hide(state)
}

#[cfg(windows)]
#[link(name = "shell32")]
extern "system" {
    fn SHQueryUserNotificationState(state: *mut i32) -> i32;
}

#[cfg(not(windows))]
pub fn fullscreen_app_active() -> bool {
    false
}

/// 某块屏的工作区（扣掉任务栏），**物理像素**。
/// tao 的 MonitorHandle 只给整屏尺寸，没有工作区概念；Windows 上
/// GetMonitorInfoW 的 rcWork 就是系统自己去算的答案，比按尺寸猜任务栏在哪靠谱。
/// 拿不到就返回 None，调用方回落到整屏——总比不显示强。
#[cfg(windows)]
pub fn work_area(monitor: &tao::monitor::MonitorHandle) -> Option<(i32, i32, u32, u32)> {
    use tao::platform::windows::MonitorHandleExtWindows;

    #[repr(C)]
    struct RECT {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }
    #[repr(C)]
    struct MONITORINFO {
        cb_size: u32,
        rc_monitor: RECT,
        rc_work: RECT,
        flags: u32,
    }
    #[link(name = "user32")]
    extern "system" {
        fn GetMonitorInfoW(monitor: *mut core::ffi::c_void, info: *mut MONITORINFO) -> i32;
    }

    let mut info = MONITORINFO {
        cb_size: std::mem::size_of::<MONITORINFO>() as u32,
        rc_monitor: RECT { left: 0, top: 0, right: 0, bottom: 0 },
        rc_work: RECT { left: 0, top: 0, right: 0, bottom: 0 },
        flags: 0,
    };
    // hmonitor 是 isize 起的裸句柄；传指针类型只是为了让 ABI 对上
    let ok = unsafe { GetMonitorInfoW(monitor.hmonitor() as *mut core::ffi::c_void, &mut info) };
    if ok == 0 {
        return None;
    }
    let w = info.rc_work.right - info.rc_work.left;
    let h = info.rc_work.bottom - info.rc_work.top;
    if w <= 0 || h <= 0 {
        return None;
    }
    Some((info.rc_work.left, info.rc_work.top, w as u32, h as u32))
}

#[cfg(target_os = "macos")]
pub fn work_area(monitor: &tao::monitor::MonitorHandle) -> Option<(i32, i32, u32, u32)> {
    // macOS 主屏顶部菜单栏约占 25 逻辑像素；按 scale_factor 换算成物理像素扣除。
    let scale = monitor.scale_factor().max(1.0);
    let pos = monitor.position();
    let siz = monitor.size();
    let menubar_px = (25.0 * scale).round() as i32;
    if siz.height as i32 <= menubar_px {
        return None;
    }
    Some((pos.x, pos.y + menubar_px, siz.width, siz.height - menubar_px as u32))
}

#[cfg(all(not(windows), not(target_os = "macos")))]
pub fn work_area(_monitor: &tao::monitor::MonitorHandle) -> Option<(i32, i32, u32, u32)> {
    None // Linux/Wayland 无统一工作区查询，回退到整屏
}

/// 已经有 HUD 在跑时，把那个窗口提到前面——第二实例自己退出，用户看到的是同一个窗口。
/// 找不到窗口（同名程序、别的会话）也返回 false，调用方照常退出即可。
#[cfg(windows)]
pub fn focus_existing_hud() -> bool {
    #[link(name = "user32")]
    extern "system" {
        fn FindWindowW(class: *const u16, title: *const u16) -> isize;
        fn ShowWindow(hwnd: isize, cmd: i32) -> i32;
        fn SetForegroundWindow(hwnd: isize) -> i32;
    }
    let title: Vec<u16> = "鹊楼\0".encode_utf16().collect();
    let hwnd = unsafe { FindWindowW(std::ptr::null(), title.as_ptr()) };
    if hwnd == 0 {
        return false;
    }
    unsafe {
        ShowWindow(hwnd, 5); // SW_SHOW：托盘里藏起来过也能叫回来
        SetForegroundWindow(hwnd);
    }
    true
}

#[cfg(not(windows))]
pub fn focus_existing_hud() -> bool {
    false
}

/// 实时检测鼠标左键是否处于按下状态，用于在松手瞬间立刻结算四边磁吸，无需死等 220ms。
#[cfg(windows)]
pub fn left_mouse_down() -> Option<bool> {
    #[link(name = "user32")]
    extern "system" {
        fn GetAsyncKeyState(vkey: i32) -> i16;
    }
    const VK_LBUTTON: i32 = 0x01;
    let state = unsafe { GetAsyncKeyState(VK_LBUTTON) };
    Some(((state as u16) & 0x8000) != 0)
}

#[cfg(not(windows))]
pub fn left_mouse_down() -> Option<bool> {
    None
}

/// 单实例：同一个端口只允许一个 HUD 进程。
///
/// 用命名互斥而不是锁文件：进程崩掉时内核自动释放，不会留下「锁着但没人跑」的死锁文件。
/// 名字里带端口——不同服务的 HUD 各是各的，不该互相拦。
/// 返回 false 表示已有实例在跑，本进程应当退出。
#[cfg(windows)]
pub fn claim_single_instance(port: u16) -> bool {
    #[link(name = "kernel32")]
    extern "system" {
        fn CreateMutexW(attrs: *mut core::ffi::c_void, owner: i32, name: *const u16) -> isize;
        fn GetLastError() -> u32;
    }
    const ERROR_ALREADY_EXISTS: u32 = 183;
    let name: Vec<u16> = format!("Local\\magpie-hud-{port}\0").encode_utf16().collect();
    let handle = unsafe { CreateMutexW(std::ptr::null_mut(), 0, name.as_ptr()) };
    if handle == 0 {
        return true; // 创建失败（权限之类）不该拦着用户用 HUD
    }
    unsafe { GetLastError() != ERROR_ALREADY_EXISTS }
}

#[cfg(unix)]
pub fn claim_single_instance(port: u16) -> bool {
    use std::fs::OpenOptions;
    use std::os::unix::io::AsRawFd;

    const LOCK_EX: i32 = 2;
    const LOCK_NB: i32 = 4;
    extern "C" {
        fn flock(fd: i32, operation: i32) -> i32;
    }

    let path = std::env::temp_dir().join(format!("magpie-hud-{port}.lock"));
    let Ok(file) = OpenOptions::new().create(true).read(true).write(true).open(&path) else {
        return true; // 打开锁文件失败不拦用户
    };
    let rc = unsafe { flock(file.as_raw_fd(), LOCK_EX | LOCK_NB) };
    if rc == 0 {
        // 保持文件描述符存活到进程退出，进程崩溃后内核自动释放 flock
        std::mem::forget(file);
        true
    } else {
        false
    }
}

#[cfg(all(not(windows), not(unix)))]
pub fn claim_single_instance(_port: u16) -> bool {
    true
}

/// 判定逻辑单独抽出来，方便单测（不依赖 Windows）
pub fn should_hide(notification_state: i32) -> bool {
    matches!(notification_state, 3 | 4)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hides_only_in_fullscreen_or_presentation() {
        assert!(!should_hide(1), "NOT_PRESENT");
        assert!(!should_hide(2), "BUSY 不该隐藏（用户可能只是忙）");
        assert!(should_hide(3), "D3D 全屏");
        assert!(should_hide(4), "演示模式");
        assert!(!should_hide(5), "ACCEPTS_NOTIFICATIONS");
        assert!(!should_hide(6), "QUIET_TIME");
        assert!(!should_hide(7), "APP");
    }
}
