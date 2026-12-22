import { expectRecord, expectString } from "./parse-utils.js";

/** GET /api/hello returns only { name, version }; no particular product name is required. */
export function parseHello(payload) {
  const root = expectRecord(payload, "hello");
  return Object.freeze({ name: expectString(root.name, "hello.name"), version: expectString(root.version, "hello.version") });
}
