// 休眠免疫看门狗与 WebView 崩溃/无响应指数退避重建观测器
// （借鉴 orca/hang-stall-tier.ts + Coopanion/renderer-gone.cjs）。
//
// 1. SleepWatchdog：同时维护单调钟 (Instant) 与墙钟 (SystemTime) 双基线。
//    当墙钟跳变远大于单调钟增量（默认差值 > 5s）时，记录 SuspendReceipt 并开启 15s 唤醒宽限窗，
//    广播 `window.__magpieSystemResume()` 抑制休眠唤醒后的卡顿误报与会话陈旧误报。
// 2. WebViewHealth：观测 HUD/桌宠 WebView 的 ready 握手超时与异常退出（Windows 格式化为 0x%08X），
//    采用指数退避（1s → 2s → 4s，最多 3 次）执行受控重建，并在休眠唤醒时自动免疫。

use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// 判定系统经历休眠/挂起的最小墙钟-单调钟差值（秒）
pub const DEFAULT_SUSPEND_SKEW_SECS: u64 = 5;
/// 休眠恢复后的误报抑制宽限期（秒）
pub const DEFAULT_RESUME_GRACE_SECS: u64 = 15;
/// WebView 异常退出或未就绪的最大受控重建次数
pub const MAX_REBUILD_RETRIES: u32 = 3;
/// WebView 建窗后等待首帧 `{ cmd: "ready" }` 的最长时限（秒）
pub const DEFAULT_READY_TIMEOUT_SECS: u64 = 12;
/// 指数退避基数（ms）：1000 → 2000 → 4000
pub const DEFAULT_BACKOFF_BASE_MS: u64 = 1000;

/// 将 Windows NTSTATUS / HRESULT / 进程退出码统一格式化为 `0x%08X`。
pub fn format_exit_code(code: u32) -> String {
    format!("0x{code:08X}")
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SuspendReceipt {
    pub detected_at_ms: u64,
    pub wall_jump_ms: u64,
    pub mono_delta_ms: u64,
    pub skew_ms: u64,
}

impl SuspendReceipt {
    pub fn to_json(&self) -> serde_json::Value {
        serde_json::json!({
            "detectedAt": self.detected_at_ms,
            "wallJumpMs": self.wall_jump_ms,
            "monoDeltaMs": self.mono_delta_ms,
            "skewMs": self.skew_ms,
        })
    }
}

pub struct SleepWatchdog {
    last_mono: Instant,
    last_wall: SystemTime,
    skew_threshold: Duration,
    resume_grace: Duration,
    resume_grace_until: Option<Instant>,
    last_receipt: Option<SuspendReceipt>,
}

impl SleepWatchdog {
    pub fn new(now_mono: Instant, now_wall: SystemTime) -> Self {
        Self::with_config(
            now_mono,
            now_wall,
            Duration::from_secs(DEFAULT_SUSPEND_SKEW_SECS),
            Duration::from_secs(DEFAULT_RESUME_GRACE_SECS),
        )
    }

    pub fn with_config(
        now_mono: Instant,
        now_wall: SystemTime,
        skew_threshold: Duration,
        resume_grace: Duration,
    ) -> Self {
        Self {
            last_mono: now_mono,
            last_wall: now_wall,
            skew_threshold,
            resume_grace,
            resume_grace_until: None,
            last_receipt: None,
        }
    }

    /// 对比单调钟与墙钟增量；若墙钟正向跳变远超单调钟增量（> 5s）则产出 `SuspendReceipt`。
    /// 墙钟回调（如 NTP 校时向后跳）会被安全吞掉并重设基线，绝不误报休眠。
    pub fn observe(&mut self, now_mono: Instant, now_wall: SystemTime) -> Option<SuspendReceipt> {
        let mono_delta = now_mono.saturating_duration_since(self.last_mono);
        let receipt = match now_wall.duration_since(self.last_wall) {
            Ok(wall_delta) => {
                let skew = wall_delta.saturating_sub(mono_delta);
                if skew > self.skew_threshold {
                    let detected_at_ms = now_wall
                        .duration_since(UNIX_EPOCH)
                        .map(|d| d.as_millis() as u64)
                        .unwrap_or(0);
                    let r = SuspendReceipt {
                        detected_at_ms,
                        wall_jump_ms: wall_delta.as_millis() as u64,
                        mono_delta_ms: mono_delta.as_millis() as u64,
                        skew_ms: skew.as_millis() as u64,
                    };
                    self.resume_grace_until = Some(now_mono + self.resume_grace);
                    self.last_receipt = Some(r.clone());
                    Some(r)
                } else {
                    None
                }
            }
            Err(_) => None,
        };
        self.last_mono = now_mono;
        self.last_wall = now_wall;
        receipt
    }

    pub fn is_in_resume_grace(&self, now_mono: Instant) -> bool {
        self.resume_grace_until.is_some_and(|until| now_mono < until)
    }

    #[allow(dead_code)]
    pub fn last_receipt(&self) -> Option<&SuspendReceipt> {
        self.last_receipt.as_ref()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RecoveryDecision {
    None,
    RebuildNow { attempt: u32, reason: String },
    Exhausted,
}

pub struct WebViewHealth {
    name: &'static str,
    created_at: Instant,
    ready: bool,
    retries: u32,
    max_retries: u32,
    ready_timeout: Duration,
    backoff_base: Duration,
    pending_reason: Option<String>,
    next_retry_at: Option<Instant>,
    exhausted_reported: bool,
}

impl WebViewHealth {
    pub fn new(name: &'static str, now: Instant) -> Self {
        Self::with_config(
            name,
            now,
            MAX_REBUILD_RETRIES,
            Duration::from_secs(DEFAULT_READY_TIMEOUT_SECS),
            Duration::from_millis(DEFAULT_BACKOFF_BASE_MS),
        )
    }

    pub fn with_config(
        name: &'static str,
        now: Instant,
        max_retries: u32,
        ready_timeout: Duration,
        backoff_base: Duration,
    ) -> Self {
        Self {
            name,
            created_at: now,
            ready: false,
            retries: 0,
            max_retries,
            ready_timeout,
            backoff_base,
            pending_reason: None,
            next_retry_at: None,
            exhausted_reported: false,
        }
    }

    pub fn mark_ready(&mut self) {
        self.ready = true;
        self.pending_reason = None;
        self.next_retry_at = None;
    }

    /// 休眠唤醒后顺延建窗计时，防止系统挂起被误判为 ready 超时。
    pub fn on_suspend_resume(&mut self, now: Instant) {
        if !self.ready {
            self.created_at = now;
        }
    }

    /// 记录一次渲染进程异常退出或严重错误，按指数退避排期受控重建。
    pub fn record_crash(&mut self, exit_code: Option<u32>, reason: &str, now: Instant) -> Option<Duration> {
        let code_str = exit_code
            .map(|c| format!(" (exit={})", format_exit_code(c)))
            .unwrap_or_default();
        let detail = format!("{}{}", reason, code_str);
        eprintln!("[magpie-hud] WebView({}) 异常：{}", self.name, detail);

        if self.retries >= self.max_retries {
            self.pending_reason = Some(detail);
            self.next_retry_at = None;
            return None;
        }
        let shift = self.retries.min(5);
        let delay = self.backoff_base.saturating_mul(1u32 << shift);
        self.ready = false;
        self.pending_reason = Some(detail);
        self.next_retry_at = Some(now + delay);
        Some(delay)
    }

    /// 周期观测：触发定时退避重建或 ready 握手超时重建（休眠宽限期内静默跳过）。
    pub fn poll(&mut self, now: Instant, in_sleep_grace: bool) -> RecoveryDecision {
        if let Some(at) = self.next_retry_at {
            if now >= at {
                self.next_retry_at = None;
                if self.retries >= self.max_retries {
                    return self.report_exhausted();
                }
                self.retries += 1;
                let reason = self
                    .pending_reason
                    .clone()
                    .unwrap_or_else(|| "renderer-crash".to_string());
                return RecoveryDecision::RebuildNow {
                    attempt: self.retries,
                    reason,
                };
            }
            return RecoveryDecision::None;
        }

        if self.retries >= self.max_retries && !self.ready {
            return self.report_exhausted();
        }

        if !self.ready && !in_sleep_grace && now.saturating_duration_since(self.created_at) >= self.ready_timeout {
            self.record_crash(None, "ready-timeout", now);
        }

        RecoveryDecision::None
    }

    /// 重建成功后重置建窗基线，等待新 WebView 发出 `ready`。
    pub fn mark_rebuilt(&mut self, now: Instant) {
        self.created_at = now;
        self.ready = false;
        self.next_retry_at = None;
    }

    #[allow(dead_code)]
    pub fn retries(&self) -> u32 {
        self.retries
    }

    fn report_exhausted(&mut self) -> RecoveryDecision {
        if self.exhausted_reported {
            RecoveryDecision::None
        } else {
            self.exhausted_reported = true;
            RecoveryDecision::Exhausted
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normal_ticks_do_not_trigger_suspend_receipt() {
        let m0 = Instant::now();
        let w0 = UNIX_EPOCH + Duration::from_secs(1_700_000_000);
        let mut wd = SleepWatchdog::new(m0, w0);

        assert!(wd.observe(m0 + Duration::from_secs(2), w0 + Duration::from_secs(2)).is_none());
        assert!(wd.observe(m0 + Duration::from_secs(4), w0 + Duration::from_secs(5)).is_none());
        assert!(!wd.is_in_resume_grace(m0 + Duration::from_secs(4)));
    }

    #[test]
    fn wall_clock_jump_above_5s_emits_suspend_receipt_and_arms_grace() {
        let m0 = Instant::now();
        let w0 = UNIX_EPOCH + Duration::from_secs(1_700_000_000);
        let mut wd = SleepWatchdog::new(m0, w0);

        // 单调钟仅走 1s，墙钟跳变 45s -> 差值 44s > 5s
        let m1 = m0 + Duration::from_secs(1);
        let w1 = w0 + Duration::from_secs(45);
        let receipt = wd.observe(m1, w1).expect("应产出 SuspendReceipt");
        assert_eq!(receipt.wall_jump_ms, 45_000);
        assert_eq!(receipt.mono_delta_ms, 1_000);
        assert_eq!(receipt.skew_ms, 44_000);
        assert!(wd.is_in_resume_grace(m1 + Duration::from_secs(5)));
        assert!(!wd.is_in_resume_grace(m1 + Duration::from_secs(16)));
        assert_eq!(wd.last_receipt(), Some(&receipt));
    }

    #[test]
    fn backward_ntp_clock_adjustment_is_ignored_cleanly() {
        let m0 = Instant::now();
        let w0 = UNIX_EPOCH + Duration::from_secs(1_700_000_000);
        let mut wd = SleepWatchdog::new(m0, w0);

        // 墙钟回拨 30s
        let m1 = m0 + Duration::from_secs(1);
        let w1 = w0 - Duration::from_secs(30);
        assert!(wd.observe(m1, w1).is_none());
        assert!(!wd.is_in_resume_grace(m1));
    }

    #[test]
    fn format_exit_code_renders_8_digit_uppercase_hex() {
        assert_eq!(format_exit_code(0xC000_0005), "0xC0000005");
        assert_eq!(format_exit_code(0x8007_000E), "0x8007000E");
        assert_eq!(format_exit_code(1), "0x00000001");
    }

    #[test]
    fn webview_health_uses_exponential_backoff_and_caps_at_3_retries() {
        let t0 = Instant::now();
        let mut health = WebViewHealth::new("hud", t0);

        // 第 1 次崩溃：退避 1000ms
        assert_eq!(
            health.record_crash(Some(0xC000_0005), "process-exited", t0),
            Some(Duration::from_millis(1000))
        );
        assert_eq!(health.poll(t0 + Duration::from_millis(999), false), RecoveryDecision::None);
        match health.poll(t0 + Duration::from_millis(1000), false) {
            RecoveryDecision::RebuildNow { attempt, reason } => {
                assert_eq!(attempt, 1);
                assert!(reason.contains("0xC0000005"));
            }
            other => panic!("expected RebuildNow(1), got {other:?}"),
        }
        health.mark_rebuilt(t0 + Duration::from_millis(1000));

        // 第 2 次崩溃：退避 2000ms
        let t1 = t0 + Duration::from_millis(1100);
        assert_eq!(
            health.record_crash(None, "gpu-reset", t1),
            Some(Duration::from_millis(2000))
        );
        assert_eq!(
            health.poll(t1 + Duration::from_millis(2000), false),
            RecoveryDecision::RebuildNow { attempt: 2, reason: "gpu-reset".into() }
        );
        health.mark_rebuilt(t1 + Duration::from_millis(2000));

        // 第 3 次崩溃：退避 4000ms
        let t2 = t1 + Duration::from_millis(2100);
        assert_eq!(
            health.record_crash(None, "renderer-gone", t2),
            Some(Duration::from_millis(4000))
        );
        assert_eq!(
            health.poll(t2 + Duration::from_millis(4000), false),
            RecoveryDecision::RebuildNow { attempt: 3, reason: "renderer-gone".into() }
        );
        health.mark_rebuilt(t2 + Duration::from_millis(4000));

        // 第 4 次崩溃：耗尽重试上限
        let t3 = t2 + Duration::from_millis(4100);
        assert_eq!(health.record_crash(None, "still-dead", t3), None);
        assert_eq!(health.poll(t3, false), RecoveryDecision::Exhausted);
        assert_eq!(health.poll(t3 + Duration::from_secs(10), false), RecoveryDecision::None);
    }

    #[test]
    fn ready_timeout_is_immune_during_sleep_grace() {
        let t0 = Instant::now();
        let mut health = WebViewHealth::new("pet", t0);

        // 在休眠恢复宽限期内，即便超过 12s 也不触发 ready-timeout
        assert_eq!(health.poll(t0 + Duration::from_secs(20), true), RecoveryDecision::None);
        health.on_suspend_resume(t0 + Duration::from_secs(20));

        // 唤醒重设基线后 5s 仍不超时
        assert_eq!(health.poll(t0 + Duration::from_secs(25), false), RecoveryDecision::None);

        // 离开宽限期且超过 12s 后才排期重建（首次退避 1s）
        assert_eq!(health.poll(t0 + Duration::from_secs(33), false), RecoveryDecision::None);
        assert_eq!(
            health.poll(t0 + Duration::from_secs(34), false),
            RecoveryDecision::RebuildNow { attempt: 1, reason: "ready-timeout".into() }
        );
    }
}
