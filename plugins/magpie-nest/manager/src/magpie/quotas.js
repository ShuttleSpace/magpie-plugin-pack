import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { expectListEnvelope, expectRecord, expectString, isRecord, optionalString, toIsoTimestamp } from "./parse-utils.js";

/**
 * Parse quota rows. Quota validity is governed only by readAt; lastServedAt is
 * retained as a separate display field and never substituted for readAt.
 * A row error and independently valid windows may coexist.
 */
export function parseQuotas(payload) {
  const rows = expectListEnvelope(payload, "list", "quotas");
  const quotas = rows.map((row, index) => {
    const label = `quotas.data[${index}]`;
    const rec = expectRecord(row, label);
    const readAt = toIsoTimestamp(rec.readAt);
    const lastServedAt = toIsoTimestamp(rec.lastServedAt);
    const error = optionalString(rec.error);
    const hasRawReadAt = rec.readAt !== undefined && rec.readAt !== null && rec.readAt !== "";
    const windows = Array.isArray(rec.windows)
      ? rec.windows.map((window, wIndex) => {
          const w = expectRecord(window, `${label}.windows[${wIndex}]`);
          return Object.freeze({
            name: optionalString(w.name),
            unit: optionalString(w.unit),
            display: optionalString(w.display),
            free: typeof w.free === "boolean" ? w.free : null,
            limit: typeof w.limit === "number" ? w.limit : null,
            used: typeof w.used === "number" ? w.used : null,
            remaining: typeof w.remaining === "number" ? w.remaining : null,
            resetsAt: toIsoTimestamp(w.resetsAt),
            runsOut: typeof w.runsOut === "boolean" ? w.runsOut : null,
            runsOutAt: toIsoTimestamp(w.runsOutAt),
            outlasts: typeof w.outlasts === "number" ? w.outlasts : null,
          });
        })
      : [];
    let status;
    if (error) status = "error";
    else if (readAt) status = "fresh-or-cached";
    else if (hasRawReadAt) status = "invalid-read-at";
    else status = "unknown";
    return Object.freeze({
      provider: optionalString(rec.provider),
      name: optionalString(rec.name),
      alias: optionalString(rec.alias),
      kind: optionalString(rec.kind),
      plan: typeof rec.plan === "string" || isRecord(rec.plan) ? rec.plan : null,
      user: optionalString(rec.user),
      readAt,
      lastServedAt,
      error,
      status,
      windows: Object.freeze(windows),
      // Preserve scalar usage fields such as balance/until/last without guessing semantics.
      balance: rec.balance ?? null,
      until: toIsoTimestamp(rec.until),
      last: typeof rec.last === "string" ? rec.last : null,
    });
  });
  return Object.freeze({ object: "list", quotas: Object.freeze(quotas) });
}

export function assertQuotaReadFreshness(row, nowMs) {
  if (!isRecord(row) || typeof row.readAt !== "string") {
    return { known: false, fresh: null, ageMs: null };
  }
  const readAtMs = Date.parse(row.readAt);
  if (!Number.isFinite(readAtMs)) return { known: false, fresh: null, ageMs: null };
  const ageMs = Math.max(0, nowMs - readAtMs);
  return { known: true, fresh: true, ageMs };
}

/** Public JSON projection deliberately omits upstream pin values. */
export function toPublicQuotas(parsed) {
  return parsed.quotas.map((row) => ({
    provider: row.provider,
    name: row.name,
    alias: row.alias,
    kind: row.kind,
    plan: row.plan,
    user: row.user,
    readAt: row.readAt,
    lastServedAt: row.lastServedAt,
    error: row.error,
    status: row.status,
    windows: row.windows.map((window) => ({ ...window })),
    balance: row.balance,
    until: row.until,
    last: row.last,
  }));
}

/** Parse scoped quota path handle (never interpreted as a full quota row). */
export function parseQuotaScopeId(value) {
  return expectString(value, "quota scope id");
}
