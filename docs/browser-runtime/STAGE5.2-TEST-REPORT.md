# Stage 5.2 — CDP Connection Manager — Test Report

Date: 2026-12-22
Status: **6/6 new tests PASS; 482/482 Nest tests PASS; 27/27 Provider smoke READY.**

## Commands and results

```
cd plugins/magpie-nest && node --test manager/test/stage5.2-cdp-connection-manager.test.mjs
ℹ tests 6
ℹ pass 6
ℹ fail 0
ℹ duration_ms 322.346208
```

```
cd plugins/magpie-nest && npm test
ℹ tests 482
ℹ pass 482
ℹ fail 0
ℹ duration_ms 1203.448417
```

```
npm run smoke:nest
27/27 channels READY (exit 0)
```

Test transport: Node 24.22.0 built-in `WebSocket` client against an in-process `node:http` upgrade server on `127.0.0.1` implementing the RFC 6455 handshake and text/close/ping frames. No external dependency, no real browser.

## Test coverage (`manager/test/stage5.2-cdp-connection-manager.test.mjs`)

| # | Test | Verifies |
|---|---|---|
| 1 | CDP endpoint validation | `localhost`, `127.0.0.1`, `127.0.0.2`, `[::1]` accepted; `0.0.0.0`, `::`, `[::]`, LAN/public/unterminated hosts rejected `CDP_ENDPOINT_NOT_LOOPBACK`; `http:`, missing port, fragment, non-URL, non-string rejected `CDP_ENDPOINT_INVALID`; URL credentials rejected without echoing password/host; state and event name tables |
| 2 | real loopback connection, requests, redaction, release | handshake `Browser.getVersion` completes before `open`; `Mock.echo` returns result; server error message with debug UUID/query token is redacted; request timeout → `CDP_REQUEST_TIMEOUT` (`retryable`, `indeterminate`); invalid method/params/circular params → `CDP_REQUEST_INVALID`; unknown ID → `CDP_NOT_CONNECTED`; protocol notification delivered; snapshot/events contain no endpoint, debug UUID, query token or port; release is idempotent and later sends → `CDP_DISCONNECTED` |
| 3 | disconnect + reconnect, no replay | server drops the socket on `Page.enable`; pending request rejects `CDP_DISCONNECTED` (`indeterminate: true`); state returns to `open` after one reconnect with events `connecting, open, disconnected, reconnecting, reconnected`; connection 1 saw `Browser.getVersion, Page.enable`, connection 2 saw only `Browser.getVersion` (command not replayed); new request succeeds |
| 4 | bounded reconnect / disabled reconnect | `maxAttempts: 1` with failing reconnects ends `failed` (`lastError.code: CDP_CONNECT_FAILED`, one `reconnecting`, `failed` event, no `reconnected`); `enabled: false` ends `failed` (`CDP_DISCONNECTED`) with no reconnect attempt and only one server connection |
| 5 | concurrent connection isolation + shutdown | two connections to one server; releasing A rejects only A's pending request, B's pending request resolves and B stays `open`; one `released` per connection; `shutdown()` releases B and `openCount()` becomes 0; no reconnect after release |
| 6 | handshake failure and timeouts | server error on `Browser.getVersion` → `CDP_CONNECT_FAILED`, state `failed`, error/snapshot/events do not leak debug UUID or port; silent handshake → `CDP_CONNECT_FAILED` at request timeout; injected socket that never opens → `CDP_CONNECT_TIMEOUT`, socket closed, state `failed` |

## Not verified in Stage 5.2

- Real browser-engine CDP WebSocket handshake/commands (Lightpanda/Obscura/Chrome) — NOT RUN; needs a trusted engine artifact and Stage 5.3/5.4.
- Host `bash`/Desktop/Web UI integration — NOT RUN (no UI/route changes).
- Windows/Linux — NOT RUN; Node built-in WebSocket was exercised on darwin arm64 only.
- Real `wss:` TLS loopback endpoint — NOT RUN (only URL validation covered).
