// 桌宠透明窗口鼠标穿透有限租约状态机（借鉴 Coopanion/mouse-lease.cjs）。
//
// 设计原则：
//   1. 宿主（Rust）拥有点击穿透的最终裁决权；前端交互区通过 `{ cmd: "pet_mouse_lease", hold: true }`
//      仅能拿到有限时长租约（默认 1500ms），WebView2 卡死或停止续租时自动过期回到穿透态；
//   2. 托盘/配置开启穿透锁 `set_lock(true)` 时优先级高于一切页面请求与拖拽，直接忽略页面续租；
//   3. `Alt+Shift` 硬覆盖逃生通道可在任意时刻临时解除穿透，防止用户无法找回桌宠；
//   4. 处于 `PetDragWatch` 活跃拖拽期时自动挂起过期计时，拖拽结束重新恢复 1500ms 宽限窗口；
//   5. 每 `reassert_ms = 2000ms` 重申一次 OS 窗口扩展样式（WS_EX_TRANSPARENT），防切屏/重绘漂移。

use std::time::{Duration, Instant};

/// 前端单次租约默认时长（ms）
pub const DEFAULT_LEASE_MS: u64 = 1500;
/// OS 窗口穿透样式重申周期（ms）
pub const DEFAULT_REASSERT_MS: u64 = 2000;
/// 允许前端自定义 TTL 的安全上下限（ms）
pub const MIN_LEASE_MS: u64 = 200;
pub const MAX_LEASE_MS: u64 = 5000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LeaseDecision {
    /// 当前时刻应当应用给 OS 窗口的点击穿透目标态
    pub click_through: bool,
    /// 是否需要调用 `platform::set_click_through`（状态变化或达到重申周期）
    pub should_apply: bool,
    /// 本拍是否发生了有限租约超时回收
    pub expired: bool,
    /// 本拍是否触发了周期性 OS 样式重申
    pub reasserted: bool,
}

pub struct MouseLease {
    lease_duration: Duration,
    reassert_interval: Duration,
    locked: bool,
    drag_active: bool,
    lease_until: Option<Instant>,
    last_applied: Option<bool>,
    last_applied_at: Option<Instant>,
    force_reassert: bool,
}

impl Default for MouseLease {
    fn default() -> Self {
        Self::new()
    }
}

impl MouseLease {
    pub fn new() -> Self {
        Self::with_durations(
            Duration::from_millis(DEFAULT_LEASE_MS),
            Duration::from_millis(DEFAULT_REASSERT_MS),
        )
    }

    pub fn with_durations(lease_duration: Duration, reassert_interval: Duration) -> Self {
        Self {
            lease_duration,
            reassert_interval,
            locked: false,
            drag_active: false,
            lease_until: None,
            last_applied: None,
            last_applied_at: None,
            force_reassert: false,
        }
    }

    /// 托盘/快捷键穿透锁：开启后立即清掉现有页面租约并拒绝后续页面持锁请求。
    pub fn set_lock(&mut self, locked: bool) {
        self.locked = locked;
        if locked {
            self.lease_until = None;
        }
        self.force_reassert = true;
    }

    pub fn is_locked(&self) -> bool {
        self.locked
    }

    /// 前端发送 `{ cmd: "pet_mouse_lease", hold, ttlMs? }` 时调用。
    /// 返回是否接受该请求（锁定时 `hold = true` 返回 `false`）。
    pub fn set_hold(&mut self, hold: bool, now: Instant, ttl_ms: Option<u64>) -> bool {
        if hold {
            if self.locked {
                return false;
            }
            let dur = ttl_ms
                .map(|ms| Duration::from_millis(ms.clamp(MIN_LEASE_MS, MAX_LEASE_MS)))
                .unwrap_or(self.lease_duration);
            self.lease_until = Some(now + dur);
            true
        } else {
            self.lease_until = None;
            true
        }
    }

    /// 拖拽期间自动挂起租约过期计时，拖拽结束恢复一个完整的 `lease_duration` 宽限窗。
    pub fn set_drag_active(&mut self, active: bool, now: Instant) {
        if active {
            self.drag_active = true;
        } else if self.drag_active {
            self.drag_active = false;
            if !self.locked {
                self.lease_until = Some(now + self.lease_duration);
            }
        }
    }

    #[allow(dead_code)]
    pub fn is_drag_active(&self) -> bool {
        self.drag_active
    }

    #[allow(dead_code)]
    pub fn has_active_lease(&self, now: Instant) -> bool {
        !self.locked && (self.drag_active || self.lease_until.is_some_and(|u| now < u))
    }

    /// 系统休眠唤醒后强制在下一拍重申 OS 样式。
    pub fn on_suspend_resume(&mut self) {
        self.force_reassert = true;
    }

    /// 推进一拍状态机并返回 OS 样式应用决策。
    pub fn tick(&mut self, now: Instant, alt_shift_escape: bool) -> LeaseDecision {
        let mut expired = false;
        let desired = if alt_shift_escape {
            false
        } else if self.locked {
            true
        } else if self.drag_active {
            false
        } else if let Some(until) = self.lease_until {
            if now < until {
                false
            } else {
                self.lease_until = None;
                expired = true;
                true
            }
        } else {
            true
        };

        let changed = self.last_applied != Some(desired);
        let due_reassert = self.force_reassert
            || self
                .last_applied_at
                .map(|t| now.saturating_duration_since(t) >= self.reassert_interval)
                .unwrap_or(true);

        LeaseDecision {
            click_through: desired,
            should_apply: changed || due_reassert,
            expired,
            reasserted: !changed && due_reassert,
        }
    }

    /// 确认 OS 层 `set_click_through` 执行成功后刷新基线。
    pub fn mark_applied(&mut self, click_through: bool, now: Instant) {
        self.last_applied = Some(click_through);
        self.last_applied_at = Some(now);
        self.force_reassert = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_state_is_click_through_until_leased() {
        let t0 = Instant::now();
        let mut lease = MouseLease::new();
        let d = lease.tick(t0, false);
        assert!(d.click_through);
        assert!(d.should_apply);
        assert!(!d.expired);
        lease.mark_applied(d.click_through, t0);

        let d2 = lease.tick(t0 + Duration::from_millis(500), false);
        assert!(d2.click_through);
        assert!(!d2.should_apply);
    }

    #[test]
    fn finite_lease_grants_1500ms_and_auto_expires_on_stall() {
        let t0 = Instant::now();
        let mut lease = MouseLease::new();
        lease.mark_applied(true, t0);

        assert!(lease.set_hold(true, t0, None));
        let d1 = lease.tick(t0 + Duration::from_millis(100), false);
        assert!(!d1.click_through, "租约生效期间应可交互");
        assert!(d1.should_apply);
        lease.mark_applied(d1.click_through, t0 + Duration::from_millis(100));

        // 1499ms 仍在租约内
        let d2 = lease.tick(t0 + Duration::from_millis(1499), false);
        assert!(!d2.click_through);
        assert!(!d2.expired);

        // 1500ms 自动释放回点击穿透
        let d3 = lease.tick(t0 + Duration::from_millis(1500), false);
        assert!(d3.click_through, "WebView 停止续租 1500ms 后应自动回穿透");
        assert!(d3.should_apply);
        assert!(d3.expired);
    }

    #[test]
    fn hold_renewal_and_explicit_release_work() {
        let t0 = Instant::now();
        let mut lease = MouseLease::new();
        assert!(lease.set_hold(true, t0, None));
        // 在 1000ms 续租一次 -> 延长至 2500ms
        assert!(lease.set_hold(true, t0 + Duration::from_millis(1000), None));
        assert!(lease.has_active_lease(t0 + Duration::from_millis(2000)));
        let d = lease.tick(t0 + Duration::from_millis(2000), false);
        assert!(!d.click_through);

        // 前端主动释放
        assert!(lease.set_hold(false, t0 + Duration::from_millis(2100), None));
        let d2 = lease.tick(t0 + Duration::from_millis(2100), false);
        assert!(d2.click_through);
        assert!(!d2.expired);
    }

    #[test]
    fn lock_has_highest_priority_and_rejects_page_lease() {
        let t0 = Instant::now();
        let mut lease = MouseLease::new();
        assert!(lease.set_hold(true, t0, None));
        assert!(!lease.tick(t0, false).click_through);

        // 开启穿透锁：立即清空已有租约，并拒绝新租约
        lease.set_lock(true);
        assert!(lease.is_locked());
        assert!(!lease.set_hold(true, t0 + Duration::from_millis(10), None));
        let d = lease.tick(t0 + Duration::from_millis(10), false);
        assert!(d.click_through);
        assert!(d.should_apply);

        // 解锁后恢复允许页面申请租约
        lease.set_lock(false);
        assert!(lease.set_hold(true, t0 + Duration::from_millis(20), None));
        assert!(!lease.tick(t0 + Duration::from_millis(20), false).click_through);
    }

    #[test]
    fn alt_shift_escape_hatch_temporarily_overrides_lock() {
        let t0 = Instant::now();
        let mut lease = MouseLease::new();
        lease.set_lock(true);
        lease.mark_applied(true, t0);

        let escaped = lease.tick(t0 + Duration::from_millis(50), true);
        assert!(!escaped.click_through, "Alt+Shift 硬逃生应临时解除穿透");
        assert!(escaped.should_apply);
        lease.mark_applied(escaped.click_through, t0 + Duration::from_millis(50));

        let restored = lease.tick(t0 + Duration::from_millis(100), false);
        assert!(restored.click_through, "松开 Alt+Shift 应立刻恢复锁定穿透");
        assert!(restored.should_apply);
    }

    #[test]
    fn active_drag_suspends_lease_expiry_and_restores_window_on_end() {
        let t0 = Instant::now();
        let mut lease = MouseLease::new();
        assert!(lease.set_hold(true, t0, None));
        lease.set_drag_active(true, t0 + Duration::from_millis(100));

        // 拖拽持续 4 秒（远超 1500ms）仍不应误穿透
        let during = lease.tick(t0 + Duration::from_secs(4), false);
        assert!(!during.click_through, "拖拽期间必须挂起租约过期计时");
        assert!(!during.expired);

        // 拖拽在 4s 结束，恢复新的 1500ms 宽限期（至 5.5s）
        lease.set_drag_active(false, t0 + Duration::from_secs(4));
        let after_1s = lease.tick(t0 + Duration::from_millis(5000), false);
        assert!(!after_1s.click_through);

        let after_2s = lease.tick(t0 + Duration::from_millis(5600), false);
        assert!(after_2s.click_through);
        assert!(after_2s.expired);
    }

    #[test]
    fn periodic_reassert_fires_every_2000ms_and_on_suspend_resume() {
        let t0 = Instant::now();
        let mut lease = MouseLease::new();
        let d0 = lease.tick(t0, false);
        assert!(d0.should_apply);
        lease.mark_applied(d0.click_through, t0);

        let d1 = lease.tick(t0 + Duration::from_millis(1999), false);
        assert!(!d1.should_apply);
        assert!(!d1.reasserted);

        let d2 = lease.tick(t0 + Duration::from_millis(2000), false);
        assert!(d2.should_apply, "2000ms 后应重申 OS 穿透样式");
        assert!(d2.reasserted);
        lease.mark_applied(d2.click_through, t0 + Duration::from_millis(2000));

        // 休眠恢复后即使未满 2000ms 也立即重申一次
        lease.on_suspend_resume();
        let d3 = lease.tick(t0 + Duration::from_millis(2100), false);
        assert!(d3.should_apply);
        assert!(d3.reasserted);
    }

    #[test]
    fn custom_ttl_is_clamped_within_safe_bounds() {
        let t0 = Instant::now();
        let mut lease = MouseLease::new();
        assert!(lease.set_hold(true, t0, Some(10))); // 钳制到 200ms
        assert!(!lease.tick(t0 + Duration::from_millis(150), false).click_through);
        assert!(lease.tick(t0 + Duration::from_millis(210), false).click_through);

        assert!(lease.set_hold(true, t0 + Duration::from_secs(1), Some(60_000))); // 钳制到 5000ms
        assert!(!lease.tick(t0 + Duration::from_millis(5900), false).click_through);
        assert!(lease.tick(t0 + Duration::from_millis(6001), false).click_through);
    }
}
