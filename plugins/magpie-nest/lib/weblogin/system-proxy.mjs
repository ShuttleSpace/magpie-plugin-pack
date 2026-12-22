// macOS system proxy discovery for fetch() in the plugin host.
//
// Why: Magpie started with "proxy: direct" starts the plugin host without
// HTTPS_PROXY, so Bun's fetch tries chatgpt.com directly and times out even
// though the user's browser reaches it through the macOS system proxy.

import { spawnSync } from "node:child_process";

export function parseScutilProxy(text) {
  const values = {};
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const match = line.match(/^\s*(\w+)\s*:\s*(\S.*?)\s*$/);
    if (match) values[match[1]] = match[2];
  }
  for (const scheme of ["HTTPS", "HTTP", "SOCKS"]) {
    if (values[scheme + "Enable"] !== "1") continue;
    const host = values[scheme + "Proxy"];
    const port = values[scheme + "Port"];
    if (!host || !port) continue;
    return `${scheme === "SOCKS" ? "socks5" : "http"}://${host}:${port}`;
  }
  return "";
}

export function systemProxy({
  platform = process.platform,
  env = process.env,
  run = (command, args) => spawnSync(command, args, { encoding: "utf8" }),
} = {}) {
  if (platform !== "darwin" || env.MAGPIE_NEST_NO_SYSTEM_PROXY === "1") return "";
  const result = run("scutil", ["--proxy"]);
  if (!result || result.error || result.status !== 0) return "";
  return parseScutilProxy(result.stdout);
}
