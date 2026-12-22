# Stage 2.1 — Magpie Host Page-Capability Security Specification

Status: **Implemented in Stage 2.1 patch; automated/Web and Stage 2.1.1 native Desktop verification evidence complete; Stage 2.1 is OWNER REVIEW under `STAGE2.1.2-OWNER-REVIEW.md` pending owner sign-off and authorized-fork integration. See `STAGE2.1-IMPLEMENTATION.md`, `STAGE2.1-TEST-REPORT.md`, and `STAGE2.1.1-DESKTOP-VERIFICATION.md`.**
Date: 2026-12-20
Blocks: **Stage 3 — Unified Chat** (real Chat must not be enabled while this gate is unmet)
Owner: Magpie Host upstream patch, kept on the project's authorized `local` branch only; not submitted upstream automatically.

## 1. Purpose

Stage 2 delivered the Control Center UI and verified functional Desktop/Web integration, but live inspection of Magpie showed that the existing Page Service token is not a page-session security capability:

- `internal/gui/pluginpage.go:54-68` creates one process-wide random `pageSecret`; `pageToken(spec)` is deterministic `hex(HMAC-SHA256(pageSecret, spec))[:16]`.
- `internal/gui/pluginpage.go:369-394` (`servePluginPage`) checks token equality only.
- `internal/gui/pageservice.go:119-132` enforces Origin/Cookie policy but adds no token TTL, scope, page-instance session, revocation, or replay protection.
- Live Magpie 0.1.6863 verification showed the same token path survives page reload in one process and the previous token still receives HTTP 200 for a service request.

An SSE `ready` event proves the functional transport works; it does **not** prove token lifecycle, scope, or replay security. Stage 2 is therefore PARTIAL. Stage 2.1 closes the security boundary before real Chat is exposed.

## 2. Scope

In scope:

- Page-instance-scoped capabilities issued by the Magpie Host.
- Secure random token generation, scoped metadata, TTL, refresh, revocation, replay protection, and process-restart invalidation.
- Validation at page file serving, Desktop loopback, and Web token-proxy boundaries.
- Request nonce / idempotency for replay-sensitive requests, while preserving long-lived SSE and SSE reconnect.
- Minimal upstream patch plus focused Go tests and real embedded integration tests.
- Regression proof for Desktop loopback, Web token proxy, CSP, Origin, Cookie stripping, and page refresh.

Out of scope / forbidden:

- No Stage 3 Chat, Browser Runtime engine installer, browser launch, account mutation, or general UI redesign.
- No direct Web exposure of a local HTTP port.
- No Origin-only authentication, no CSP relaxation, no cookie credential forwarding.
- No guessing or binary patching without exact matching source.
- No broad refactor of Magpie Page Service or existing HUD/Nest implementation.
- No upstream push, PR, tag, or release.

## 3. Security model and required design

### 3.1 Session capability vs request nonce

Two mechanisms MUST remain distinct:

1. **Page Session Capability** — a random, opaque capability created when a Page Instance is created. It is sent as the page/service access credential and may authorize multiple requests for that page instance during its lifetime. It is not a one-time token because pages load multiple assets and API calls and SSE connections stay open.
2. **Request Nonce / Idempotency Key** — for replay-sensitive or side-effecting requests, the Host/client uses a distinct per-request nonce (and idempotency key where applicable). A request nonce is not reused; SSE reconnect gets a new request nonce. SSE itself remains valid for a long-lived connection and reconnects only while the page session is active.

Making every HTTP request single-use would break module loads, API calls, and SSE. It is expressly rejected.

### 3.2 Required capability fields

The host MUST generate the capability from a CSPRNG; `HMAC(spec)` must not be used as the page-session token. The token should be opaque; no sensitive material is put in logs. Server-side active-session metadata MUST include at least:

| Field | Requirement |
|---|---|
| `token` | Random, unguessable (>= 256-bit recommended), never logged raw; log-safe identifier/hash only |
| `pluginId` | Issuing plugin identity |
| `pageSpec` / `pageId` | Page route/manifest identity (not enough alone to isolate instances) |
| `pageInstanceId` | Unique per page creation/load, independent for concurrent pages |
| `serviceId` | Service binding; a token for service A must not authorize service B |
| `permissions` | Bound least-privilege permission scope (e.g. `providers:list`) checked at use |
| `issuedAt` | Host monotonic/wall time of issue |
| `expiresAt` / `ttl` | Short TTL; refresh is explicit and auditable |
| `nonce` / session secret material | Unique per instance; never deterministic from `spec` |
| `revokedAt` / reason | Close, navigation, reload, plugin unload, expiry, process end |

### 3.3 Lifecycle and validation

- On page creation/navigation/reload, Host generates a fresh capability and active session; old page session is revoked (invalidate old token immediately, not merely when GC runs).
- Validation checks all of: active session exists, capability matches page instance, scope/plugin/page/service/permission match, TTL not expired, not revoked, and nonce/replay policy passes.
- Page close, navigation, plugin unload, and Host process exit revoke the session. Process restart MUST invalidate every old token (fresh random secret/state can guarantee this, but old tokens still must be rejected even if another process reuses a URL).
- Two simultaneously open pages MUST have independent sessions; page A's token cannot access page B.
- Token TTL expiry rejects with an explicit safe error (e.g. 401/403/404 per design; do not redirect to another page or silently renew).
- SSE: an already-established long-lived stream may remain open while its session is valid; once session expires/revokes, no new request or reconnect succeeds. Reconnect uses a fresh request nonce while the page session remains valid. Old-session reconnect MUST be rejected.
- Replay-sensitive requests carry a distinct request nonce (and idempotency key for side effects); reusing a consumed nonce or cross-session nonce fails. Request nonce validation must not become a per-request single-use token for GET/module/SSE transport requests unless explicitly designed and tested.
- Errors and logs must never print the token, request nonce secret, cookie, account pin, or Authorization material. A log/redaction test MUST fail if a token appears in logs.

### 3.4 Scope/transport invariants

- Desktop loopback and Web token proxy remain separate transports; Web must continue using the Host token proxy, never a direct local port.
- Origin checks are necessary but not sufficient; capability + active page session are authoritative. Preserve `Origin: null` validation for sandboxed frames, Cookie stripping, Set-Cookie stripping, Host checks, and referrer policy.
- CSP remains strict: boot page `connect-src 'none'`; service response policy keeps sandbox and does not gain broad wildcard/insecure sources.
- Permission enforcement remains least privilege (`providers:list` for this plugin); unauthorized permission use rejects.
- Honest limitation: a bearer token held by active page JS can be stolen by XSS in that page. Short-lived page-scoped sessions reduce window/scope but do not replace CSP, XSS prevention, permission minimisation, and same-origin isolation. Never claim bearer tokens make malicious in-page scripts harmless.

## 4. Minimal Host patch strategy

1. Acquire source that **exactly matches the running Magpie 0.1.6863 build** (tag/commit/archive + checksum) before editing. Record the commit SHA and build/version proof in the execution evidence.
2. Audit only Page Service lifecycle and page token handling (`internal/gui/pluginpage.go`, `internal/gui/pageservice.go`, related tests/bridge callers). Do not refactor unrelated host code.
3. Implement the smallest coherent Host patch for session issuance, validation, revocation, request nonce/idempotency hooks, and test hooks.
4. Keep the patch isolated on an authorized local branch/worktree under project governance; record every upstream-owned modified file, exact upstream commit, patch risk, and sync/reapply notes in `docs/browser-runtime/PATCH_MANIFEST.md`. Never push or submit upstream automatically.
5. If exact matching source cannot be obtained/audited, **stop after producing a patch design/proposal**. Do not patch a binary, guess symbols, or fabricate test results.

## 5. Acceptance test matrix (required)

All tests must be executed against the patched Host and, where applicable, the real plugin package. Negative tests must assert rejection (not just absence of crash), and logs must be scanned for secrets.

| # | Test | Expected |
|---:|---|---|
| 1 | Same page reload | New `pageInstanceId` / Session ID and new token; old session invalidated |
| 2 | Replay old token after reload/close | Rejected (401/403/404 per design) |
| 3 | Token expires past TTL | Rejected; no silent renewal |
| 4 | Access after page close/navigation | Rejected |
| 5 | Page A token accesses page B | Rejected |
| 6 | Token for service A used on service B | Rejected |
| 7 | Wrong/missing permission | Rejected |
| 8 | Two pages open simultaneously | Independent sessions; each works; neither accepts other's token |
| 9 | SSE long connection | Works while session valid; `ready` delivered; no premature expiry |
| 10 | SSE reconnect | Reconnect works with fresh Request Nonce and active session |
| 11 | Old session reconnect | Rejected |
| 12 | Magpie process restart | All old tokens rejected |
| 13 | Token in logs | Test fails if raw token/nonce appears in logs or errors |
| 14 | Desktop Loopback regression | Control Center loads and reads real DTOs; CSP/Origin/Cookie behavior preserved |
| 15 | Web Token Proxy regression | Real Magpie Web embedding works through proxy; no direct local port path |
| 16 | Page refresh regression | UI recovers with new session; host service reconnect/loading works |

Additional required security tests: missing/expired/revoked capability, wrong plugin/page/service binding, replay of consumed request nonce, idempotency behavior, concurrent tab isolation, token rotation/refresh, and log redaction.

## 6. Exit gate and reporting

Stage 2.1 may be marked **PASS** only when:

- exact matching source commit and checksum are recorded;
- minimal Host patch is applied on authorized local branch and documented in `PATCH_MANIFEST.md`;
- all rows 1–16 and additional security cases pass with real command output;
- existing Desktop/Web/Control Center integration and package test suite still pass;
- no secret appears in logs/artifacts/docs; no forbidden shortcut (direct port, Origin-only, CSP weakening, unbounded token) exists;
- `STAGE2.1-IMPLEMENTATION.md` and `STAGE2.1-TEST-REPORT.md` contain files, call chain, before/after behavior, historical vs new failures, NOT RUN items and risks.

Permitted final statuses: `PASS`, `PARTIAL`, `BLOCKED`. `PASS WITH BLOCKERS` is not allowed for an unmet mandatory security property. If exact source or patched-host tests are unavailable, status MUST be `PARTIAL` or `BLOCKED` with the precise reason and no implementation claim.

Stage 3 must not open real Chat requests until this exit gate is PASS or the project owner explicitly grants a written, scoped security exception.
