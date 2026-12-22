import fs from "node:fs";
import path from "node:path";

/**
 * Read-only detection of a system Chrome/Chromium installation. Nothing here
 * modifies the host, spawns binaries or downloads anything.
 */

const CHROME_BINARY_NAMES = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"];

export function systemChromeCandidates({ platform = process.platform, env = process.env } = {}) {
  const candidates = [];
  if (platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    );
  } else if (platform === "win32") {
    const programFiles = [env.ProgramFiles, env["ProgramFiles(x86)"], env.ProgramW6432].filter(Boolean);
    if (programFiles.length === 0) programFiles.push("C:\\Program Files", "C:\\Program Files (x86)");
    for (const base of programFiles) {
      candidates.push(
        path.join(base, "Google", "Chrome", "Application", "chrome.exe"),
        path.join(base, "Microsoft", "Edge", "Application", "msedge.exe"),
      );
    }
    if (env.LOCALAPPDATA) {
      candidates.push(path.join(env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe"));
    }
  } else {
    candidates.push(
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/usr/bin/microsoft-edge",
      "/snap/bin/chromium",
    );
    const searchPath = typeof env.PATH === "string" ? env.PATH : "";
    for (const directory of searchPath.split(path.delimiter)) {
      if (!directory) continue;
      for (const name of CHROME_BINARY_NAMES) candidates.push(path.join(directory, name));
    }
  }
  return [...new Set(candidates)];
}

function readMacChromeVersion(executablePath) {
  try {
    const plist = path.resolve(path.dirname(executablePath), "..", "Info.plist");
    const content = fs.readFileSync(plist, "utf8");
    const match = content.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/);
    if (match) return match[1].trim();
  } catch {
    // version stays unknown when the bundle metadata is unreadable
  }
  return null;
}

function isRegularFile(candidate) {
  try {
    return fs.lstatSync(candidate).isFile();
  } catch {
    return false;
  }
}

/**
 * @param {{platform?: string, env?: object}} [options]
 */
export function detectSystemChrome({ platform = process.platform, env = process.env } = {}) {
  const override = typeof env.MAGPIE_NEST_SYSTEM_CHROME === "string" ? env.MAGPIE_NEST_SYSTEM_CHROME.trim() : "";
  let executablePath = null;
  let source = null;
  if (override && path.isAbsolute(override) && isRegularFile(override)) {
    executablePath = override;
    source = "override";
  } else if (!override) {
    for (const candidate of systemChromeCandidates({ platform, env })) {
      if (isRegularFile(candidate)) {
        executablePath = candidate;
        source = "detected";
        break;
      }
    }
  }
  if (!executablePath) {
    return {
      engineId: "system-chrome",
      ownership: "system-detected-read-only",
      found: false,
      executablePath: null,
      version: null,
      source: null,
      platform,
    };
  }
  const version = platform === "darwin" ? readMacChromeVersion(executablePath) : null;
  return {
    engineId: "system-chrome",
    ownership: "system-detected-read-only",
    found: true,
    executablePath,
    version,
    source,
    platform,
  };
}
