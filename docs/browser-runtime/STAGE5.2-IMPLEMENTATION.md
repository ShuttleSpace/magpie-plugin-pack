# Stage 5.2 — CDP Connection Manager

Status: **IMPLEMENTED — pending Owner Review (2026-12-22)**
Scope: Workstream B item 9 (CDP Connection Manager) only. No capability detection, no session lifecycle, no process changes, no UI changes.

## Files

| File | Change | Purpose |
|---|---|---|
| `plugins/magpie-nest/manager/src/browser-runtime/cdp-connection-manager.js` | New | `createCdpConnectionManager`, `normalizeCdpEndpoint`, `isLoopbackCdpHost`, `CDP_CONNECTION_STATES`, `CDP_EVENT_NAMES`, `DEFAULT_CDP_RECONNECT_POLICY` |
| `plugins/magpie-nest/manager/src/browser-runtime/contracts/runtime-errors.js` | Updated | Adds `CDP_ENDPOINT_INVALID`, `CDP_ENDPOINT_NOT_LOOPBACK`, `CDP_CONNECT_FAILED`, `CDP_CONNECT_TIMEOUT`, `CDP_NOT_CONNECTED`, `CDP_REQUEST_INVALID`, `CDP_REQUEST_TIMEOUT`, `CDP_PROTOCOL_ERROR`, `CDP_DISCONNECTED` |
| `plugins/magpie-nest/manager/src/index.js` | Updated | Re-exports the CDP connection manager |
| `plugins/magpie-nest/manager/test/stage5.2-cdp-connection-manager.test.mjs` | New | 6 tests, including a real loopback WebSocket CDP server |

Zero new runtime dependencies. No Host source modified. No real browser launched.

## Endpoint policy (fail-closed)

`normalizeCdpEndpoint(endpoint)` accepts only:

- `ws:` or `wss:` URL with an explicit port in `1..65535`;
- hostname `localhost`, `127.0.0.0/8` or `::1` (`isLoopbackCdpHost`);
- no URL username/password, no fragment, length ≤ 2048.

`0.0.0.0`, `::`, LAN hosts and public hostnames are rejected with `CDP_ENDPOINT_NOT_LOOPBACK`. Invalid URLs and credentials are rejected with `CDP_ENDPOINT_INVALID`. Error messages never echo the endpoint: the path (`/devtools/browser/<uuid>`) and query values are debug credentials, and every error message passes through `redactSecrets` using the endpoint's segments.

## Connection lifecycle

```
connecting ──open──▶ open ──socket lost──▶ disconnected ──▶ reconnecting ──▶ (open | failed)
     │                                             
     └── failure ──▶ failed                        released (explicit, terminal)
```

- **Connect** (`connect(endpoint, { processId, handshake, reconnect })`): validates the endpoint, opens the WebSocket, then performs the `Browser.getVersion` handshake before reporting `open`. Connect timeout is `connectTimeoutMs` (default 10 s); handshake timeout is `requestTimeoutMs` (default 10 s). A failed handshake or connect resolves to `CDP_CONNECT_FAILED` / `CDP_CONNECT_TIMEOUT` and leaves the connection `failed`.
- **Requests** (`send(connectionId, method, params, { timeoutMs })`): CDP JSON-RPC `{ id, method, params }`; `method` must match `Domain.command`; `params` must be a JSON-serializable object. Timeout rejects with `CDP_REQUEST_TIMEOUT` (`retryable: true`, `indeterminate: true`). Server error responses reject with `CDP_PROTOCOL_ERROR` and redact secrets in the server message. Requests sent while not open reject with `CDP_DISCONNECTED`. Unknown connection IDs reject with `CDP_NOT_CONNECTED`.
- **Protocol events**: server notifications (`method` without `id`) are delivered to `onEvent(listener)` as `{ connectionId, method, params }`; malformed frames increment `protocolErrors` and never crash the manager.
- **Disconnect detection**: `close` (and `error` on an open socket) rejects all in-flight requests with `CDP_DISCONNECTED` (`indeterminate: true` — the command may have been executed), emits `disconnected`, then starts reconnect when enabled.
- **Bounded reconnect**: policy default `{ enabled: true, maxAttempts: 2, baseDelayMs: 150, maxDelayMs: 1000 }`, exponential without jitter (`baseDelayMs * 2^(attempt-1)` capped at `maxDelayMs`). Reconnect re-opens the WebSocket and re-runs the handshake only. In-flight commands are **never replayed**; after success it emits `reconnected` and resets the attempt cycle. Exhausting attempts or `enabled: false` ends in `failed` with `lastError.code` (`CDP_DISCONNECTED` or the reconnect failure code).
- **Release** (`release(connectionId)`): terminal. Cancels any reconnect timer, aborts an in-flight connect/handshake, rejects pending requests with `CDP_DISCONNECTED` (`indeterminate: true`), closes the socket, emits `released` once; idempotent. `shutdown()` releases every open connection. Connections are independent — releasing one never affects another.
- **Snapshots** (`get`, `list`): `{ connectionId, processId, state, reconnectAttempts, protocolErrors, lastError: { code } | null, createdAt, openedAt, closedAt }`. Endpoints, URLs, process tokens and debug credentials are absent. Events carry `{ event, connectionId, processId, state, attempt?, code?, at }` only.

Connection IDs use the `cdp_` prefix followed by 32 hex characters from `crypto.randomUUID()`.

## Security notes

- Loopback-only enforcement is inherent to `connect` and `normalizeCdpEndpoint`; there is no opt-out, so an unauthenticated CDP listener can never be reached on `0.0.0.0` or a remote host through this manager.
- Endpoint URL, debug path segments and query values are redacted from every error message; snapshots and events never include them.
- No CDP command is replayed across a reconnect; commands with unknown outcome remain `indeterminate: true`.
- Connect timeout is armed before the socket opens for both handshake and no-handshake modes.

## Not done in 5.2

Capability probing (5.3), browser session/context lifecycle (5.4), health/resource monitoring (5.5), Nest Manager UI integration (5.6), and real CDP connections to a launched browser engine (needs 5.3+ and a trusted engine artifact).
