# Nest Bridge & UI Test Report

Date: 2026-12-20
Package: `plugins/magpie-control-center`

## Commands and results

```text
$ cd plugins/magpie-control-center && npm test
...
ℹ tests 77
ℹ suites 0
ℹ pass 77
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

```text
$ cd plugins/magpie-control-center && node --check web/app.js && node --check src/ui/nest-bridge.js
# exit 0
```

## Coverage added

`test/stage2-nest-bridge.test.mjs`:

1. Bridge snapshot mapping: system reachability, providers, accounts (opaque `accountRef`), account detail, models, quotas and local activity freshness.
2. Failed refresh: previous snapshot remains visible, controller becomes stale, and bridge freshness is `stale` rather than `fresh`.
3. Settings/local activity/stage locks: approved preference updates, credential-redacted activity, clear, `STAGE_LOCKED` for Chat send and browser start, honest unavailable/unknown lists.
4. Static UI constraints: exact upstream Nest icon copied locally; no demo data/external URLs; no inline styles or event handlers; no direct network calls; all six views present.

## Headless render check

Using a local static mock of `/api/snapshot` and `window.magpie.bridge` with the existing synthetic fixtures, headless Chrome rendered the redesigned page with no uncaught JavaScript errors:

- Overview rendered hero, **Fixture Provider**, **3 个账号**, **Primary** quota row, and `MAGPIE BRIDGE · 已连接`.
- Fallback when the bridge is missing rendered **Host Bridge 不可用** with no uncaught JavaScript errors.

## Not run / limits

- No real Magpie Host, Desktop app, or live provider/account data was used for these tests; bridge data comes from the existing synthetic fixtures.
- Real Desktop/Web visual QA against a running Magpie Host was **NOT RUN**; only package tests and the local headless mock render above were executed.
- Root `npm test` ran Control Center 77/77 pass; two unrelated pre-existing `magpie-hud` tests failed and HUD/Nest were not modified.
- Stage 3 Chat send/streaming and Stage 4-5 browser install/launch/removal remain disabled and untested by design.
