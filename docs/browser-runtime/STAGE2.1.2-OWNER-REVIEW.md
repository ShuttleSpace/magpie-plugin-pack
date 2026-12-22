# Stage 2.1.2 — Owner Review & Patch Integration

Date: 2026-12-20
Status: **IN PROGRESS — Step 2 trust-boundary review recorded; owner disposition required; Stage 2.1 remains OWNER REVIEW and Stage 3 stays BLOCKED.**
Scope: review the frozen Stage 2.1 Host patch, close the Desktop/Web trust-boundary questions, integrate only on an owner-authorized Magpie fork/branch, then record the final build and regression evidence. No feature work belongs in this stage.

## 1. Frozen inputs and patch authority

Only this patch version is valid for Stage 2.1.2:

| Item | Required value |
|---|---|
| Base Magpie | 0.1.6863, commit `9a0ebaddbd3f38364cbd31f1db0b3b2b571f6b7f` |
| Patch | `docs/browser-runtime/patches/stage2.1-magpie-0.1.6863.patch` |
| Patch SHA-256 | `f451ba70de5db452b92319e7306abd9979feee1b9a2ed47085174298e9a73a7f` |
| Patch shape | 2,153 lines; 12 files; `+1706 / -68` |
| Prior artifact | SHA-256 `511fd1eb48f660a1ab5b315ec44b9c0b9d74189b30b9b11c0f7c7626290b85e2` is **SUPERSEDED**; it must not be applied, referenced as current, or archived as the valid patch |
| Verification evidence | `docs/browser-runtime/STAGE2.1.1-DESKTOP-VERIFICATION.md`, `evidence/stage2.1.1/`, `STAGE2.1-TEST-REPORT.md`, `STAGE2.1-IMPLEMENTATION.md` |
| Current status | Stage 2.1.1 PASS; Stage 2.1 OWNER REVIEW; Stage 2 PARTIAL; Stage 3 BLOCKED |

Any patch change starts a new review version with a new SHA-256 and updated evidence; do not silently edit the frozen patch. Never push, open a PR, merge, or tag upstream from this task.

## 2. Ordered execution and exit conditions

| Step | Task | Exit condition |
|---:|---|---|
| 1 | Review all 12 patch files | Every hunk has a recorded security or correctness reason; no unrelated behavior changes; page/panel lifecycle, nonce binding/consumption, SSE cancellation, permission/scope revocation, artifact-secret separation and budget/test updates are understood |
| 2 | Review Desktop/Web trust boundaries | Owner records a finding for each item in section 3; no unexplained trust gap remains. Do not force Desktop and Web onto one transport merely for symmetry |
| 3 | Verify patch and source identity | `sha256sum` matches `f451ba70...`; base commit matches `9a0ebadd...`; `git apply --check` and `patch -p1 --dry-run` pass on a pristine exact-source tree; applied tree matches the tested source |
| 4 | Apply to authorized Host fork/branch | Owner provides the authorized fork/branch/path; patch applies cleanly; no unrelated files staged; final Host commit SHA recorded. No push without separate owner authorization |
| 5 | Rebuild Magpie from the integrated commit | Build succeeds from recorded Host commit; built binary SHA-256, version and build identity recorded; only the approved patch is present relative to the base |
| 6 | Re-run Desktop/Web security regression | Required checks in section 4 pass on the integrated build; known pristine-identical GUI failures remain documented, not hidden or edited away; root `npm test` is tracked separately |
| 7 | Owner signs off | Section 5 sign-off is complete; only then may Stage 2.1 move from OWNER REVIEW to PASS and Stage 3 Chat be unblocked |

Step 4 waits for an explicit owner-authorized Magpie fork/branch location; no such fork is assumed in this repository. If integration cannot be completed, keep status **OWNER REVIEW / PARTIAL** and do not mark the patch integrated.

### Execution record (2026-12-20)

- Step 2 analysis is recorded in `STAGE2.1.2-TRUST-BOUNDARY-REVIEW.md`. It is a read-only review of the frozen Host source and current Control Center; no code, patch or test was changed.
- Findings F-01 (Desktop service has no page capability/session/nonce), F-02 (opaque `Origin: null` plus wildcard CORS), F-03 (unauthenticated port adoption/no-op stop), F-04 (Host header not validated on Web service proxy), F-05 (capability/nonce retained in browser URLs) and F-06 (decoded path vs RawPath ambiguity) remain open. Step 2 exit is not signed off until the owner records a disposition for each.
- Step 4 is **NO-GO** while unresolved trust gaps remain. Steps 1, 3, 4, 5, 6 and 7 are still open.

## 3. Desktop/Web trust-boundary review checklist

### Desktop loopback path

- Confirm the Host service binds only to loopback addresses (IPv4 `127.0.0.1` and, where used, IPv6 `::1`); reject wildcard or non-loopback bindings.
- Confirm another local process cannot use the page service port as an unauthenticated page/session capability or bypass the page-session check; document the remaining local-process trust model rather than claiming Origin/`null` is authentication.
- Confirm page-level capability (unique per page/panel instance) is required to serve a page and to obtain a request nonce; old/expired/revoked capabilities fail closed.
- Confirm port occupation is detected before serving, duplicate instances refuse rather than silently sharing state, and stopping the plugin/app closes the loopback listener.
- Confirm after plugin disable/unload, page close, app quit, or Host restart an old page cannot re-establish a service connection or reuse an earlier capability.
- Confirm Host, Origin, Cookie and Capability checks are independent layers; passing one does not skip another. Keep Desktop's direct loopback transport as its own model.

### Web token-proxy path

- Confirm the browser reaches only `/_magpie/plugin/<session>/_magpie/service/...` and the Host nonce endpoint; direct loopback service access is not exposed to the page.
- Confirm nonce issue/consume is atomic, bound to session + method + canonical decoded path + expiry, one-use only (including concurrent requests), and stripped before forwarding.
- Confirm SSE accepts a fresh nonce at connection/reconnect, stays open only while the session is valid, and terminates on session revocation/expiry; per-frame nonces are not used.
- Confirm Origin `null` is treated as a sandbox-origin marker, not identity; cross-origin and missing/revoked capability requests fail closed.
- Confirm no raw page token or nonce is written to URLs retained in reports, errors, logs, or diagnostics; forbidden caller-supplied nonce headers/queries are rejected.

### Shared checks and evidence

- Manifest permission/scope changes, reload/navigation, duplicate pre-load document probes, two-page isolation and service-SSE behavior are covered by focused tests.
- The existing historical GUI failures (`TestProxyCheckSaysAProxyPassedBy`, `TestKiroCrewSessionAPI`, `TestSessionReadsRoutes`) match pristine 0.1.6863. Do not change expected results, skip/filter tests, or weaken assertions to make the patch pass.
- Record any unresolved concern as an explicit owner finding with severity and required follow-up; unresolved trust gaps block step 7.

## 4. Required integration verification

From the integrated Host commit, at minimum:

- Focused Go lifecycle/security tests (12), Go Race Detector subset (7), and Control Center package tests (72/72).
- Native Desktop isolated-profile smoke: real Control Center render/read-only DTOs, reload rotation, plugin disable/re-enable, quit and relaunch; capture screenshots and logs tied to the integrated binary SHA-256.
- Web token-proxy live matrix: page reload, old-token 404, TTL expiry, concurrent nonce replay, SSE revocation, fresh-nonce reconnect, close/unload and Host restart.
- Patch/apply verification and artifact identity: base commit, patch SHA-256, final Host commit SHA, binary SHA-256 and test-report linkage. A failed link means the integration is not complete.

Root repository `npm test` and historical GUI failures remain separate tracking items and must not be conflated with the focused Stage 2.1 security pass.

## 5. Integration record and sign-off

Fill only with real observations; leave blank until step 4/5/6 run:

| Field | Value |
|---|---|
| Owner reviewer | |
| Authorized fork / branch / commit before patch | |
| Final Host commit SHA after patch | |
| Host build command and binary SHA-256 | |
| Test report linked to build identity | |
| Review date | |
| Decision (`PASS` / `BLOCKED` / `follow-up required`) | |
| Exceptions or residual risks | |

Sign-off releases the Stage 2.1 security gate only when steps 1–7 are complete. Until then Stage 2.1 stays **OWNER REVIEW**, Stage 2 stays **PARTIAL**, and Stage 3 stays **BLOCKED**.

## 6. Independent Nest Control Center design workstream

The Nest (鹊巢) Control Center HTML/UI design line may proceed separately through HTML design, UI integration, bridge completion and visual QA without waiting for Host patch integration. It must share the Stage 1 contracts and Stage 2.1 security rules, must not duplicate a competing bridge/provider DTO/session manager, must not edit this Host patch or imply Stage 3 is unblocked, and must not touch HUD/Nest runtime source, dependencies or lockfiles as part of this security gate.
