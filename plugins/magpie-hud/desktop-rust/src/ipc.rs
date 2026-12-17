// 页面 IPC 协议解析与白名单校验。
//
// 所有来自 WebView（HUD / 小鹊桌宠）的 JSON 指令都在此统一校验范围与来源，
// 参数非法或未知指令保留诊断信息而不静默吞掉。

use crate::mouse_lease::{MAX_LEASE_MS, MIN_LEASE_MS};

/// 收起态高度：一条状态栏。页面脚本量到真实高度后会立刻报一次，覆盖这个值。
pub const BAR_H: f64 = 56.0;
/// 尺寸上下限：小于它窗口就点不中，大于它一定超出任何工作区
pub const MIN_W: f64 = 64.0;
pub const MAX_W: f64 = 900.0;
pub const MIN_H: f64 = 40.0;
pub const MAX_H: f64 = 900.0;

/// 页面发来的一条 IPC 指令（已校验过来源与范围）。
#[derive(Debug, PartialEq)]
pub enum Ipc {
    Ready,
    Drag,
    DragPet,
    Resize {
        w: Option<f64>,
        h: f64,
        mode: Option<String>,
        position: Option<String>,
    },
    ResizePet {
        w: f64,
        h: f64,
    },
    MovePet {
        x: f64,
        y: f64,
    },
    SavePetPos {
        x: f64,
        y: f64,
    },
    QueryPetEnv,
    SetPetClickThrough {
        enabled: bool,
    },
    /// 桌宠鼠标穿透有限租约申请/释放（默认 1500ms）
    PetMouseLease {
        hold: bool,
        ttl_ms: Option<u64>,
    },
    /// 页面上报的渲染层致命错误（触发带退避的受控重建）
    RendererError {
        code: Option<u32>,
        reason: String,
    },
    Open(String),
    /// 点会话行：打开完整面板并定位到这条会话（id 由 Rust 侧编码，页面不用管转义）
    OpenSession(String),
    /// 请求打开的地址不在白名单里：退回打开完整面板（不能什么都不做，人会以为按钮坏了）
    OpenPanel,
    Notify {
        title: String,
        body: String,
    },
    Hide,
    /// 页面自己报的错（fetch 失败、脚本异常）
    Log(String),
    Unknown(String),
}

/// 解析一条 IPC。返回 None 表示这条不是 JSON（调用方要打日志，不能静默丢）。
pub fn parse_ipc(body: &str, port: u16) -> Option<Ipc> {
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
            Ipc::Resize {
                w: want_w,
                h: want_h,
                mode,
                position,
            }
        }
        Some("resize_pet") => {
            let want_w = msg
                .get("w")
                .and_then(|x| x.as_f64())
                .unwrap_or(124.0)
                .clamp(96.0, 460.0);
            let want_h = msg
                .get("h")
                .and_then(|x| x.as_f64())
                .unwrap_or(132.0)
                .clamp(96.0, 560.0);
            Ipc::ResizePet { w: want_w, h: want_h }
        }
        Some("move_pet") => {
            let x = msg
                .get("x")
                .and_then(|x| x.as_f64())
                .unwrap_or(0.0)
                .clamp(-8192.0, 16384.0);
            let y = msg
                .get("y")
                .and_then(|x| x.as_f64())
                .unwrap_or(0.0)
                .clamp(-8192.0, 16384.0);
            Ipc::MovePet { x, y }
        }
        Some("save_pet_pos") => {
            let x = msg
                .get("x")
                .and_then(|x| x.as_f64())
                .unwrap_or(0.0)
                .clamp(-8192.0, 16384.0);
            let y = msg
                .get("y")
                .and_then(|x| x.as_f64())
                .unwrap_or(0.0)
                .clamp(-8192.0, 16384.0);
            Ipc::SavePetPos { x, y }
        }
        Some("get_pet_env") => Ipc::QueryPetEnv,
        Some("set_pet_click_through") => {
            let enabled = msg.get("enabled").and_then(|x| x.as_bool()).unwrap_or(false);
            Ipc::SetPetClickThrough { enabled }
        }
        Some("pet_mouse_lease") => {
            let hold = msg.get("hold").and_then(|x| x.as_bool()).unwrap_or(false);
            let ttl_ms = msg
                .get("ttlMs")
                .or_else(|| msg.get("ttl_ms"))
                .and_then(|x| x.as_u64())
                .map(|v| v.clamp(MIN_LEASE_MS, MAX_LEASE_MS));
            Ipc::PetMouseLease { hold, ttl_ms }
        }
        Some("renderer_error") => {
            let code = msg
                .get("code")
                .and_then(|x| x.as_u64())
                .and_then(|v| u32::try_from(v).ok());
            let reason = msg
                .get("reason")
                .and_then(|x| x.as_str())
                .unwrap_or("renderer-error")
                .to_string();
            Ipc::RendererError { code, reason }
        }
        Some("notify") => Ipc::Notify {
            title: msg
                .get("title")
                .and_then(|x| x.as_str())
                .unwrap_or("鹊楼 Magpie HUD")
                .to_string(),
            body: msg
                .get("body")
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .to_string(),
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

#[cfg(test)]
mod ipc_tests {
    use super::*;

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
            Ipc::Resize { w: Some(MIN_W), h: 100.0, mode: None, position: None }
        );
        assert_eq!(
            at(3477, r#"{"cmd":"resize","w":9999,"h":100}"#),
            Ipc::Resize { w: Some(MAX_W), h: 100.0, mode: None, position: None }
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
        assert_eq!(
            at(3477, r#"{"cmd":"launch-missiles"}"#),
            Ipc::Unknown("launch-missiles".to_string())
        );
        assert_eq!(at(3477, r#"{"h":120}"#), Ipc::Unknown("<no cmd>".to_string()));
    }

    #[test]
    fn parses_page_log() {
        assert_eq!(
            at(3477, r#"{"cmd":"log","text":"state: HTTP 403"}"#),
            Ipc::Log("state: HTTP 403".to_string())
        );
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

    #[test]
    fn parses_pet_mouse_lease_and_clamps_ttl() {
        assert_eq!(
            at(3477, r#"{"cmd":"pet_mouse_lease","hold":true}"#),
            Ipc::PetMouseLease { hold: true, ttl_ms: None }
        );
        assert_eq!(
            at(3477, r#"{"cmd":"pet_mouse_lease","hold":true,"ttlMs":50}"#),
            Ipc::PetMouseLease { hold: true, ttl_ms: Some(MIN_LEASE_MS) }
        );
        assert_eq!(
            at(3477, r#"{"cmd":"pet_mouse_lease","hold":true,"ttl_ms":99999}"#),
            Ipc::PetMouseLease { hold: true, ttl_ms: Some(MAX_LEASE_MS) }
        );
        assert_eq!(
            at(3477, r#"{"cmd":"pet_mouse_lease","hold":false}"#),
            Ipc::PetMouseLease { hold: false, ttl_ms: None }
        );
    }

    #[test]
    fn parses_renderer_error_with_optional_hex_exit_code() {
        assert_eq!(
            at(3477, r#"{"cmd":"renderer_error","code":3221225477,"reason":"oom"}"#),
            Ipc::RendererError { code: Some(0xC000_0005), reason: "oom".into() }
        );
        assert_eq!(
            at(3477, r#"{"cmd":"renderer_error"}"#),
            Ipc::RendererError { code: None, reason: "renderer-error".into() }
        );
    }
}
