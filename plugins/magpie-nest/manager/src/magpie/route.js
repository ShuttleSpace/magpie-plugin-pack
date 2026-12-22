import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { expectRecord, expectString } from "./parse-utils.js";

const SECRET_KEY_RE = /(pin|token|cookie|authorization|password|secret|api[-_]?key)/i;

/** Strip secret-keyed properties from an upstream route value before display. */
function sanitizeRouteValue(value) {
  if (Array.isArray(value)) return value.map(sanitizeRouteValue);
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [key, child] of Object.entries(value)) {
    if (SECRET_KEY_RE.test(key)) continue;
    out[key] = sanitizeRouteValue(child);
  }
  return out;
}

/**
 * Public chat route response: { session, seq, route }. The route may be null
 * (unrouted) or non-null after server-side selection. No pin or header value is
 * ever added, and secret-keyed fields from upstream are removed defensively.
 */
export function parseRoute(payload) {
  const root = expectRecord(payload, "route");
  const session = expectString(root.session, "route.session");
  if (!Number.isSafeInteger(root.seq) || root.seq < 0) {
    throw new ContractError(ERROR_CODES.ROSTER_MALFORMED, "route.seq must be a non-negative integer");
  }
  if (!("route" in root)) {
    throw new ContractError(ERROR_CODES.ROSTER_MALFORMED, "route.route is required (possibly null)");
  }
  return Object.freeze({
    session,
    seq: root.seq,
    route: root.route === null ? null : sanitizeRouteValue(root.route),
  });
}
