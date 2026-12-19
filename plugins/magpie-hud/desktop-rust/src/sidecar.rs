// 独立安装包侧车自动拉起与生命周期回收（零额外 crate 依赖）。
//
// 当用户直接双击桌面独立安装的 `magpie-hud-native[.exe]`（无 Magpie 宿主、也未先跑 CLI）时：
//   1) 若 127.0.0.1:<port> 已有鹊楼服务在响应（例如宿主 Magpie 或外部 CLI 已拉起），直接复用；
//   2) 若未运行且同级目录或 macOS `.app/Contents/Resources/` 下存在 `magpie-hud-server[.exe]`，
//      则静默拉起 `magpie-hud-server start --port <port> --no-hud`（Windows 附加 CREATE_NO_WINDOW，无黑框）；
//   3) 轮询 `/api/settings` 最多 8 秒待服务就绪；
//   4) HUD 退出时通过 `SidecarGuard::stop()` / `Drop` 回收由自己拉起的侧车进程，绝不留下孤儿进程。
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const READY_TIMEOUT: Duration = Duration::from_secs(8);
const CONNECT_PROBE_TIMEOUT: Duration = Duration::from_millis(80);
const IO_PROBE_TIMEOUT: Duration = Duration::from_millis(250);

fn poll_interval_for(elapsed: Duration) -> Duration {
    if elapsed < Duration::from_millis(400) {
        Duration::from_millis(25)
    } else if elapsed < Duration::from_millis(1500) {
        Duration::from_millis(50)
    } else {
        Duration::from_millis(80)
    }
}

pub struct SidecarGuard {
    child: Option<Child>,
}

impl SidecarGuard {
    pub fn empty() -> Self {
        Self { child: None }
    }

    #[cfg(test)]
    pub fn has_child(&self) -> bool {
        self.child.is_some()
    }

    pub fn stop(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

impl Drop for SidecarGuard {
    fn drop(&mut self) {
        self.stop();
    }
}

pub fn parse_no_sidecar(args: &[String]) -> bool {
    args.iter().any(|a| a == "--no-sidecar")
}

pub fn resolve_sidecar_candidates_for(exe_path: &Path, is_windows: bool) -> Vec<PathBuf> {
    let bin_name = if is_windows {
        "magpie-hud-server.exe"
    } else {
        "magpie-hud-server"
    };
    let mut out = Vec::new();
    if let Some(dir) = exe_path.parent() {
        out.push(dir.join(bin_name));
        out.push(dir.join("..").join("Resources").join(bin_name));
        out.push(dir.join("..").join(bin_name));
    }
    out
}

pub fn resolve_sidecar_candidates(exe_path: &Path) -> Vec<PathBuf> {
    resolve_sidecar_candidates_for(exe_path, cfg!(windows))
}

/// 单连接极速探活：在同一个 TcpStream 上完成建连与 GET /api/settings 状态行校验，
/// 消除双重握手并避免被异常占用端口的 8 秒阻塞拖慢冷启动。
fn probe_service_ready(port: u16) -> bool {
    if port == 0 {
        return false;
    }
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, CONNECT_PROBE_TIMEOUT) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(IO_PROBE_TIMEOUT));
    let _ = stream.set_write_timeout(Some(IO_PROBE_TIMEOUT));
    let req = format!(
        "GET /api/settings HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
    );
    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }
    let mut buf = [0u8; 64];
    let Ok(n) = stream.read(&mut buf) else {
        return false;
    };
    if n < 12 {
        return false;
    }
    let head = String::from_utf8_lossy(&buf[..n]);
    head.starts_with("HTTP/1.1 200") || head.starts_with("HTTP/1.0 200")
}

fn find_sidecar_binary(candidates: &[PathBuf]) -> Option<PathBuf> {
    candidates.iter().find(|p| p.is_file()).cloned()
}

fn spawn_sidecar(bin: &Path, port: u16) -> Option<Child> {
    let mut cmd = Command::new(bin);
    cmd.args(["start", "--port", &port.to_string(), "--no-hud"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if let Some(dir) = bin.parent() {
        cmd.current_dir(dir);
        if std::env::var_os("MAGPIE_HUD_APP_ROOT").is_none() {
            cmd.env("MAGPIE_HUD_APP_ROOT", dir);
        }
    }
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    match cmd.spawn() {
        Ok(child) => Some(child),
        Err(err) => {
            eprintln!("[magpie-hud] 拉起侧车服务失败（{}）：{err}", bin.display());
            None
        }
    }
}

fn maybe_start_sidecar_with(
    port: u16,
    args: &[String],
    env_disabled: bool,
    candidates: &[PathBuf],
) -> SidecarGuard {
    if env_disabled || parse_no_sidecar(args) {
        return SidecarGuard::empty();
    }
    if probe_service_ready(port) {
        return SidecarGuard::empty();
    }
    let Some(bin) = find_sidecar_binary(candidates) else {
        return SidecarGuard::empty();
    };
    let Some(mut child) = spawn_sidecar(&bin, port) else {
        return SidecarGuard::empty();
    };

    let started = Instant::now();
    let deadline = started + READY_TIMEOUT;
    while Instant::now() < deadline {
        if probe_service_ready(port) {
            return SidecarGuard { child: Some(child) };
        }
        if let Ok(Some(_status)) = child.try_wait() {
            return SidecarGuard::empty();
        }
        std::thread::sleep(poll_interval_for(started.elapsed()));
    }

    SidecarGuard { child: Some(child) }
}

pub fn maybe_start_sidecar(port: u16) -> SidecarGuard {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let env_disabled = std::env::var("MAGPIE_HUD_NO_SIDECAR").ok().as_deref() == Some("1");
    let candidates = std::env::current_exe()
        .map(|p| resolve_sidecar_candidates(&p))
        .unwrap_or_default();
    maybe_start_sidecar_with(port, &args, env_disabled, &candidates)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    #[test]
    fn resolves_adjacent_and_macos_resources_candidates() {
        let win_exe = Path::new(r"C:\Apps\MagpieHUD\magpie-hud-native.exe");
        let win_cands = resolve_sidecar_candidates_for(win_exe, true);
        assert_eq!(win_cands[0], PathBuf::from(r"C:\Apps\MagpieHUD\magpie-hud-server.exe"));
        assert!(win_cands[1].ends_with(Path::new("Resources").join("magpie-hud-server.exe")));

        let mac_exe = Path::new("/Applications/Magpie HUD.app/Contents/MacOS/magpie-hud-native");
        let mac_cands = resolve_sidecar_candidates_for(mac_exe, false);
        assert_eq!(
            mac_cands[0],
            PathBuf::from("/Applications/Magpie HUD.app/Contents/MacOS/magpie-hud-server")
        );
        assert_eq!(
            mac_cands[1],
            PathBuf::from("/Applications/Magpie HUD.app/Contents/MacOS/../Resources/magpie-hud-server")
        );
    }

    #[test]
    fn parses_no_sidecar_flag() {
        let with_flag = vec!["--port".to_string(), "3477".to_string(), "--no-sidecar".to_string()];
        let without_flag = vec!["--port".to_string(), "3477".to_string()];
        assert!(parse_no_sidecar(&with_flag));
        assert!(!parse_no_sidecar(&without_flag));
    }

    #[test]
    fn skips_spawn_when_port_already_responds() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).expect("bind ephemeral port");
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            // 单连接极速探活：只需接受 1 次连接即可完成 HTTP 200 校验
            if let Ok((mut stream, _)) = listener.accept() {
                let mut buf = [0u8; 512];
                let _ = stream.set_read_timeout(Some(Duration::from_millis(300)));
                let n = stream.read(&mut buf).unwrap_or(0);
                if n > 0 {
                    let resp = b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}";
                    let _ = stream.write_all(resp);
                }
            }
        });

        let fake_existing = std::env::current_exe().unwrap();
        let guard = maybe_start_sidecar_with(port, &[], false, &[fake_existing]);
        assert!(!guard.has_child(), "port already responds, must reuse without spawning sidecar");
        let _ = handle.join();
    }

    #[test]
    fn probe_rejects_non_200_and_adaptive_poll_is_fast() {
        assert_eq!(poll_interval_for(Duration::from_millis(50)), Duration::from_millis(25));
        assert_eq!(poll_interval_for(Duration::from_millis(600)), Duration::from_millis(50));
        assert_eq!(poll_interval_for(Duration::from_secs(2)), Duration::from_millis(80));

        let listener = TcpListener::bind(("127.0.0.1", 0)).expect("bind ephemeral port");
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let mut buf = [0u8; 256];
                let _ = stream.set_read_timeout(Some(Duration::from_millis(200)));
                let _ = stream.read(&mut buf);
                let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            }
        });
        assert!(!probe_service_ready(port), "HTTP 404 must not count as ready");
        let _ = handle.join();
    }
}
