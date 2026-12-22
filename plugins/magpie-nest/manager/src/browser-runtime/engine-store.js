import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash, randomUUID } from "node:crypto";
import { ContractError, ERROR_CODES } from "./contracts/runtime-errors.js";
import {
  ENGINE_IDS,
  assertSafeRelativePath,
  assertSha256Hex,
  normalizeEngineArtifact,
} from "./contracts/engine-artifact.js";
import { normalizeEngineManifest } from "./contracts/engine-manifest.js";
import { createEnginePolicy, getEngineDefinition } from "./engine-catalog.js";
import { extractZipArchive } from "./zip-archive.js";
import { detectSystemChrome as defaultDetectSystemChrome } from "./system-detect.js";

const STATE_SCHEMA_VERSION = 1;
const STATE_FILE = "state.json";
const MANIFEST_FILE = ".nest-manifest.json";
const SYMLINKS_FILE = ".nest-symlinks.json";
const RESERVED_PAYLOAD_PATHS = new Set([MANIFEST_FILE, SYMLINKS_FILE]);
const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,63}$/;

/** Resolve the default per-user runtime store root. */
export function resolveEngineStoreRoot({ env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  if (typeof env.MAGPIE_NEST_RUNTIME_DIR === "string" && env.MAGPIE_NEST_RUNTIME_DIR.trim()) {
    return path.resolve(env.MAGPIE_NEST_RUNTIME_DIR.trim());
  }
  if (platform === "win32") {
    return path.join(env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "magpie-nest", "browser-runtime");
  }
  if (platform === "darwin") {
    return path.join(home, "Library", "Application Support", "magpie-nest", "browser-runtime");
  }
  return path.join(env.XDG_DATA_HOME || path.join(home, ".local", "share"), "magpie-nest", "browser-runtime");
}

function sha256Buffer(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

async function sha256File(filePath) {
  return await new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

function readJsonFile(filePath) {
  let text;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") return null;
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, "engine store metadata is not valid JSON");
  }
}

function writeJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.tmp-${randomUUID()}`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temporary, filePath);
}

function assertSafeVersion(version) {
  if (typeof version !== "string" || !VERSION_PATTERN.test(version) || version.includes("..")) {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "engine version is not a safe version string");
  }
  return version;
}

function assertSafeSymlinkTarget(entryPath, target) {
  const normalized = typeof target === "string" ? target.replaceAll("\\", "/") : "";
  if (!normalized || normalized.length > 1024 || target.includes("\u0000")) {
    throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine symlink ${entryPath} has an invalid target`);
  }
  if (normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
    throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine symlink ${entryPath} must be relative`);
  }
  const directory = path.posix.dirname(entryPath);
  const resolved = path.posix.normalize(path.posix.join(directory === "." ? "" : directory, normalized));
  if (!resolved || resolved === ".." || resolved.startsWith("../")) {
    throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine symlink ${entryPath} escapes the install directory`);
  }
}

function collectFiles(rootDir, { rejectSymlinks = true, ignoreTopLevel = [] } = {}) {
  const files = [];
  const symlinks = [];
  const ignored = new Set(ignoreTopLevel);
  const walk = (relativeDir) => {
    const absoluteDir = relativeDir ? path.join(rootDir, ...relativeDir.split("/")) : rootDir;
    const entries = fs.readdirSync(absoluteDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (!relativeDir && ignored.has(entry.name)) continue;
      const relative = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
      const absolute = path.join(absoluteDir, entry.name);
      const stats = fs.lstatSync(absolute);
      if (stats.isSymbolicLink()) {
        if (rejectSymlinks) {
          throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine content may not contain symbolic links: ${relative}`);
        }
        symlinks.push({ path: assertSafeRelativePath(relative, "symlink"), target: fs.readlinkSync(absolute) });
      } else if (stats.isDirectory()) {
        walk(relative);
      } else if (stats.isFile()) {
        files.push({ path: assertSafeRelativePath(relative, "file"), absolute, sizeBytes: stats.size, mode: stats.mode & 0o777 });
      } else {
        throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine content contains an unsupported file type: ${relative}`);
      }
    }
  };
  walk("");
  return { files, symlinks };
}

/**
 * Create a runtime-store backed engine manager.
 * @param {{
 *   config: object,
 *   rootDir?: string,
 *   platform?: string,
 *   arch?: string,
 *   env?: object,
 *   now?: () => Date,
 *   fetchImpl?: Function,
 *   detectSystemChrome?: Function,
 *   maxArtifactBytes?: number,
 *   maxArchiveFiles?: number,
 * }} options
 */
export function createEngineStore({
  config,
  rootDir = resolveEngineStoreRoot(),
  platform = process.platform,
  arch = process.arch,
  env = process.env,
  now = () => new Date(),
  fetchImpl = globalThis.fetch,
  detectSystemChrome = defaultDetectSystemChrome,
  maxArtifactBytes = 2 * 1024 * 1024 * 1024,
  maxArchiveFiles = 20000,
} = {}) {
  const policy = createEnginePolicy(config);
  const root = path.resolve(rootDir);
  const stagingRoot = path.join(root, ".staging");
  const installing = new Set();

  const enginesDir = () => path.join(root, "engines");
  const engineDir = (engineId) => path.join(enginesDir(), engineId);
  const versionsDir = (engineId) => path.join(engineDir(engineId), "versions");
  const versionDir = (engineId, version) => path.join(versionsDir(engineId), version);
  const statePath = (engineId) => path.join(engineDir(engineId), STATE_FILE);

  function readState(engineId) {
    const raw = readJsonFile(statePath(engineId));
    if (raw === null) return null;
    if (!raw || raw.schemaVersion !== STATE_SCHEMA_VERSION || raw.engineId !== engineId) {
      throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, "engine store state is invalid");
    }
    const activeVersion = raw.activeVersion === null || raw.activeVersion === undefined ? null : assertSafeVersion(raw.activeVersion);
    const previousVersion = raw.previousVersion === null || raw.previousVersion === undefined ? null : assertSafeVersion(raw.previousVersion);
    return { schemaVersion: STATE_SCHEMA_VERSION, engineId, activeVersion, previousVersion, updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null };
  }

  function writeState(engineId, { activeVersion, previousVersion }) {
    const next = {
      schemaVersion: STATE_SCHEMA_VERSION,
      engineId,
      activeVersion,
      previousVersion,
      updatedAt: now().toISOString(),
    };
    writeJsonAtomic(statePath(engineId), next);
    return next;
  }

  function nextStagingDirectory() {
    const directory = path.join(stagingRoot, randomUUID());
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    return directory;
  }

  function cleanupDirectory(directory) {
    try {
      fs.rmSync(directory, { recursive: true, force: true });
    } catch {
      // best effort cleanup; the staging directory is not user data
    }
  }

  function assertInstallable(engineId, version, mode) {
    const definition = getEngineDefinition(engineId);
    const entry = policy.engines[engineId];
    if (!entry.enabled) {
      throw new ContractError(ERROR_CODES.ENGINE_DISABLED, `${engineId} is disabled by configuration`);
    }
    if (definition.management !== "managed" || entry.detectOnly) {
      throw new ContractError(ERROR_CODES.ENGINE_UNSUPPORTED, `${engineId} is detected from the system and cannot be installed`);
    }
    if (!definition.acquisition.includes(mode)) {
      throw new ContractError(ERROR_CODES.ENGINE_UNSUPPORTED, `${engineId} does not support ${mode} installation`);
    }
    if (mode === "download" && policy.acquisitionMode === "disabled") {
      throw new ContractError(ERROR_CODES.ENGINE_UNSUPPORTED, "engine downloads are disabled by configuration");
    }
    assertSafeVersion(version);
    if (entry.pinnedVersion && entry.pinnedVersion !== version) {
      throw new ContractError(ERROR_CODES.INVALID_REQUEST, "engine version does not match the pinned version");
    }
  }

  function assertArtifactMatchesStore(engineId, artifact) {
    if (artifact.engineId !== engineId) {
      throw new ContractError(ERROR_CODES.INVALID_REQUEST, "artifact engineId does not match the requested engine");
    }
    if (artifact.platform !== platform || artifact.arch !== arch) {
      throw new ContractError(ERROR_CODES.ENGINE_UNSUPPORTED, "artifact platform or architecture does not match this host");
    }
  }

  function assertLicenseDeclared(artifact) {
    if (!artifact.license || artifact.license.id === "unknown") {
      throw new ContractError(ERROR_CODES.ENGINE_LICENSE_UNKNOWN, "engine artifact has no declared license");
    }
  }

  function assertNotInstalled(engineId, version) {
    const state = readState(engineId);
    if (state && state.activeVersion === version) {
      throw new ContractError(ERROR_CODES.ENGINE_ALREADY_INSTALLED, `${engineId} ${version} is already installed`);
    }
    return state;
  }

  function pruneVersions(engineId, activeVersion, previousVersion) {
    const kept = new Set([activeVersion]);
    if (previousVersion && policy.keepPreviousVersions > 0) kept.add(previousVersion);
    const directory = versionsDir(engineId);
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory() || kept.has(entry.name)) continue;
      fs.rmSync(path.join(directory, entry.name), { recursive: true, force: true });
    }
  }

  function setManifestActive(engineId, version, active) {
    const file = path.join(versionDir(engineId, version), MANIFEST_FILE);
    const raw = readJsonFile(file);
    if (!raw) return;
    try {
      const manifest = normalizeEngineManifest({ ...raw, active });
      writeJsonAtomic(file, manifest);
    } catch {
      // an older or invalid manifest stays untouched; verification reports it
    }
  }

  function finalizeInstall(engineId, version, stagingDirectory, manifest) {
    const oldState = readState(engineId);
    const targetDirectory = versionDir(engineId, version);
    fs.mkdirSync(versionsDir(engineId), { recursive: true, mode: 0o700 });
    if (fs.existsSync(targetDirectory)) fs.rmSync(targetDirectory, { recursive: true, force: true });
    writeJsonAtomic(path.join(stagingDirectory, MANIFEST_FILE), manifest);
    fs.renameSync(stagingDirectory, targetDirectory);
    const previousVersion = oldState && oldState.activeVersion && oldState.activeVersion !== version ? oldState.activeVersion : oldState?.previousVersion ?? null;
    const state = writeState(engineId, { activeVersion: version, previousVersion });
    if (previousVersion && previousVersion !== version) setManifestActive(engineId, previousVersion, false);
    if (policy.keepPreviousVersions === 0 && state.previousVersion) {
      writeState(engineId, { activeVersion: version, previousVersion: null });
    }
    pruneVersions(engineId, version, policy.keepPreviousVersions === 0 ? null : previousVersion);
    return manifest;
  }

  async function withInstallLock(engineId, task) {
    if (installing.has(engineId)) {
      throw new ContractError(ERROR_CODES.INVALID_REQUEST, `${engineId} installation is already in progress`);
    }
    installing.add(engineId);
    try {
      return await task();
    } finally {
      installing.delete(engineId);
    }
  }

  function mapInstallError(error) {
    if (error instanceof ContractError) return error;
    const code = error && typeof error.code === "string" ? ` (${error.code})` : "";
    return new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine installation failed${code}`, { cause: error });
  }

  function assertPayloadPathsAllowed(paths) {
    for (const filePath of paths) {
      if (RESERVED_PAYLOAD_PATHS.has(filePath)) {
        throw new ContractError(ERROR_CODES.INVALID_REQUEST, `engine artifact may not contain reserved file ${filePath}`);
      }
    }
  }

  function normalizeDescriptorFiles(rawFiles) {
    if (!Array.isArray(rawFiles) || rawFiles.length === 0) {
      throw new ContractError(ERROR_CODES.INVALID_REQUEST, "engine artifact must declare its files");
    }
    const seen = new Set();
    return rawFiles
      .map((entry) => {
        if (!entry || typeof entry !== "object") {
          throw new ContractError(ERROR_CODES.INVALID_REQUEST, "engine artifact file entry is invalid");
        }
        const filePath = assertSafeRelativePath(entry.path, "artifact file path");
        const sha256 = assertSha256Hex(entry.sha256, "artifact file sha256");
        if (!Number.isInteger(entry.sizeBytes) || entry.sizeBytes < 0) {
          throw new ContractError(ERROR_CODES.INVALID_REQUEST, "engine artifact file sizeBytes must be a non-negative integer");
        }
        const key = filePath.toLowerCase();
        if (seen.has(key)) {
          throw new ContractError(ERROR_CODES.INVALID_REQUEST, `engine artifact declares duplicate file ${filePath}`);
        }
        seen.add(key);
        return { path: filePath, sha256, sizeBytes: entry.sizeBytes };
      })
      .sort((a, b) => a.path.localeCompare(b.path));
  }

  async function verifyPayloadAgainstDeclared(rootDirectory, declaredFiles) {
    const actual = collectFiles(rootDirectory, { rejectSymlinks: true });
    const actualByPath = new Map(actual.files.map((file) => [file.path, file]));
    const declaredByPath = new Map(declaredFiles.map((file) => [file.path, file]));
    for (const declared of declaredFiles) {
      const file = actualByPath.get(declared.path);
      if (!file) {
        throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `declared engine file is missing: ${declared.path}`);
      }
      if (file.sizeBytes !== declared.sizeBytes) {
        throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine file size mismatch: ${declared.path}`);
      }
      const sha256 = await sha256File(file.absolute);
      if (sha256 !== declared.sha256) {
        throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine file checksum mismatch: ${declared.path}`);
      }
    }
    for (const file of actual.files) {
      if (!declaredByPath.has(file.path)) {
        throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine file is not declared in the manifest: ${file.path}`);
      }
    }
    return actual.files;
  }

  function copyFilesToStaging(files, stagingDirectory) {
    for (const file of files) {
      const target = path.join(stagingDirectory, ...file.path.split("/"));
      fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o755 });
      fs.copyFileSync(file.absolute, target);
      fs.chmodSync(target, (file.mode & 0o777) | 0o600);
    }
  }

  async function downloadArtifact(artifact) {
    if (artifact.checksum.source !== "publisher") {
      throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, "download installation requires a publisher checksum");
    }
    if (typeof fetchImpl !== "function") {
      throw new ContractError(ERROR_CODES.ENGINE_DOWNLOAD_FAILED, "no download transport is configured");
    }
    let response;
    try {
      response = await fetchImpl(artifact.url, { redirect: "follow" });
    } catch (error) {
      throw new ContractError(ERROR_CODES.ENGINE_DOWNLOAD_FAILED, "engine artifact download failed", { cause: error });
    }
    if (!response || !response.ok) {
      throw new ContractError(ERROR_CODES.ENGINE_DOWNLOAD_FAILED, `engine artifact download failed with status ${response && response.status ? response.status : "unknown"}`);
    }
    const declaredLength = Number(response.headers && typeof response.headers.get === "function" ? response.headers.get("content-length") : NaN);
    if (Number.isFinite(declaredLength) && declaredLength > maxArtifactBytes) {
      throw new ContractError(ERROR_CODES.ENGINE_DOWNLOAD_FAILED, "engine artifact exceeds the download size limit");
    }
    let bytes;
    try {
      bytes = Buffer.from(await response.arrayBuffer());
    } catch (error) {
      throw new ContractError(ERROR_CODES.ENGINE_DOWNLOAD_FAILED, "engine artifact download was interrupted", { cause: error });
    }
    if (bytes.length > maxArtifactBytes) {
      throw new ContractError(ERROR_CODES.ENGINE_DOWNLOAD_FAILED, "engine artifact exceeds the download size limit");
    }
    if (artifact.sizeBytes !== null && bytes.length !== artifact.sizeBytes) {
      throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, "engine artifact size does not match the manifest");
    }
    if (sha256Buffer(bytes) !== artifact.checksum.value) {
      throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, "engine artifact checksum mismatch");
    }
    return bytes;
  }

  async function installBundle({ engineId, bundleDirectory } = {}) {
    return withInstallLock(engineId, async () => {
      if (typeof bundleDirectory !== "string" || !bundleDirectory) {
        throw new ContractError(ERROR_CODES.INVALID_REQUEST, "bundleDirectory is required for bundle installation");
      }
      const stagingDirectory = nextStagingDirectory();
      try {
        const rawManifest = readJsonFile(path.join(bundleDirectory, "engine-manifest.json"));
        if (!rawManifest) {
          throw new ContractError(ERROR_CODES.INVALID_REQUEST, "bundle is missing engine-manifest.json");
        }
        const artifact = normalizeEngineArtifact(rawManifest);
        assertInstallable(engineId, artifact.version, "bundle");
        assertArtifactMatchesStore(engineId, artifact);
        assertLicenseDeclared(artifact);
        assertNotInstalled(engineId, artifact.version);
        const declaredFiles = normalizeDescriptorFiles(rawManifest.files);
        const executablePath = assertSafeRelativePath(rawManifest.executablePath, "executablePath");
        if (!declaredFiles.some((file) => file.path === executablePath)) {
          throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, "declared executablePath is not listed in the bundle files");
        }
        const payloadDirectory = path.join(bundleDirectory, "payload");
        if (!fs.existsSync(payloadDirectory) || !fs.statSync(payloadDirectory).isDirectory()) {
          throw new ContractError(ERROR_CODES.INVALID_REQUEST, "bundle payload directory is missing");
        }
        const verifiedFiles = await verifyPayloadAgainstDeclared(payloadDirectory, declaredFiles);
        assertPayloadPathsAllowed(verifiedFiles.map((file) => file.path));
        copyFilesToStaging(verifiedFiles, stagingDirectory);
        const manifest = normalizeEngineManifest({
          schemaVersion: 1,
          engineId,
          ownership: "managed-runtime-store",
          version: artifact.version,
          platform: artifact.platform,
          arch: artifact.arch,
          sourceUrl: artifact.url,
          checksum: artifact.checksum.value,
          checksumSource: artifact.checksum.source,
          installedAt: now().toISOString(),
          executablePath,
          active: true,
          license: artifact.license,
          files: declaredFiles,
        });
        return finalizeInstall(engineId, artifact.version, stagingDirectory, manifest);
      } catch (error) {
        throw mapInstallError(error);
      } finally {
        cleanupDirectory(stagingDirectory);
      }
    });
  }

  async function installDownload({ engineId, descriptor } = {}) {
    return withInstallLock(engineId, async () => {
      const stagingDirectory = nextStagingDirectory();
      try {
        const artifact = normalizeEngineArtifact(descriptor);
        const definition = getEngineDefinition(engineId);
        assertInstallable(engineId, artifact.version, "download");
        assertArtifactMatchesStore(engineId, artifact);
        assertLicenseDeclared(artifact);
        assertNotInstalled(engineId, artifact.version);
        const executablePath = assertSafeRelativePath(descriptor.executablePath, "executablePath");
        const declaredFiles = Array.isArray(descriptor.files) ? normalizeDescriptorFiles(descriptor.files) : null;
        const bytes = await downloadArtifact(artifact);
        let files;
        let symlinks = [];
        if (definition.downloadArchive === "zip") {
          const extracted = extractZipArchive({
            zipBuffer: bytes,
            destinationDir: stagingDirectory,
            maxFiles: maxArchiveFiles,
            maxBytes: maxArtifactBytes,
          });
          if (declaredFiles) {
            for (const declared of declaredFiles) {
              const actual = extracted.files.find((file) => file.path === declared.path);
              if (!actual || actual.sha256 !== declared.sha256 || actual.sizeBytes !== declared.sizeBytes) {
                throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `archive file does not match the manifest: ${declared.path}`);
              }
            }
            if (extracted.files.length !== declaredFiles.length) {
              throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, "archive contains files that are not declared in the manifest");
            }
          }
          for (const link of extracted.symlinks) assertSafeSymlinkTarget(link.path, link.target);
          files = extracted.files
            .map((file) => ({ path: file.path, sha256: file.sha256, sizeBytes: file.sizeBytes }))
            .sort((a, b) => a.path.localeCompare(b.path));
          symlinks = extracted.symlinks;
        } else {
          const target = path.join(stagingDirectory, ...executablePath.split("/"));
          fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o755 });
          fs.writeFileSync(target, bytes, { flag: "wx", mode: 0o755 });
          files = [{ path: executablePath, sha256: sha256Buffer(bytes), sizeBytes: bytes.length }];
        }
        if (!files.some((file) => file.path === executablePath)) {
          throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, "declared executablePath is missing from the artifact contents");
        }
        assertPayloadPathsAllowed(files.map((file) => file.path));
        assertPayloadPathsAllowed(symlinks.map((link) => link.path));
        if (symlinks.length > 0) writeJsonAtomic(path.join(stagingDirectory, SYMLINKS_FILE), { symlinks });
        if (definition.downloadArchive !== "zip") {
          const target = path.join(stagingDirectory, ...executablePath.split("/"));
          fs.chmodSync(target, 0o755);
        }
        const manifest = normalizeEngineManifest({
          schemaVersion: 1,
          engineId,
          ownership: "managed-runtime-store",
          version: artifact.version,
          platform: artifact.platform,
          arch: artifact.arch,
          sourceUrl: artifact.url,
          checksum: artifact.checksum.value,
          checksumSource: artifact.checksum.source,
          installedAt: now().toISOString(),
          executablePath,
          active: true,
          license: artifact.license,
          files,
        });
        return finalizeInstall(engineId, artifact.version, stagingDirectory, manifest);
      } catch (error) {
        throw mapInstallError(error);
      } finally {
        cleanupDirectory(stagingDirectory);
      }
    });
  }

  async function assertVersionDirectoryValid(engineId, version) {
    const directory = versionDir(engineId, version);
    const rawManifest = readJsonFile(path.join(directory, MANIFEST_FILE));
    if (!rawManifest) {
      throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine version ${version} has no manifest`);
    }
    let manifest;
    try {
      manifest = normalizeEngineManifest(rawManifest);
    } catch (error) {
      throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, "engine manifest is invalid", { cause: error });
    }
    if (manifest.schemaVersion !== 1) {
      throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, "engine manifest schemaVersion is unsupported");
    }
    if (manifest.engineId !== engineId || manifest.version !== version) {
      throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, "engine manifest does not match its store location");
    }
    const declared = new Set(manifest.files.map((file) => file.path));
    if (!declared.has(manifest.executablePath)) {
      throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, "engine executablePath is not listed in the manifest files");
    }
    for (const file of manifest.files) {
      const target = path.join(directory, ...file.path.split("/"));
      let stats;
      try {
        stats = fs.lstatSync(target);
      } catch {
        throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine file is missing: ${file.path}`);
      }
      if (!stats.isFile()) {
        throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine file is not a regular file: ${file.path}`);
      }
      if (stats.size !== file.sizeBytes) {
        throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine file size mismatch: ${file.path}`);
      }
      if ((await sha256File(target)) !== file.sha256) {
        throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine file checksum mismatch: ${file.path}`);
      }
    }
    const present = collectFiles(directory, { rejectSymlinks: false, ignoreTopLevel: [MANIFEST_FILE, SYMLINKS_FILE] });
    for (const file of present.files) {
      if (!declared.has(file.path)) {
        throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine contains an undeclared file: ${file.path}`);
      }
    }
    const rawLinks = readJsonFile(path.join(directory, SYMLINKS_FILE));
    const declaredLinks = Array.isArray(rawLinks && rawLinks.symlinks) ? rawLinks.symlinks : [];
    for (const link of present.symlinks) {
      const record = declaredLinks.find((entry) => entry && entry.path === link.path);
      if (!record) {
        throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine contains an undeclared symlink: ${link.path}`);
      }
      assertSafeRelativePath(link.path, "symlink path");
      assertSafeSymlinkTarget(link.path, link.target);
      if (record.target !== link.target) {
        throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine symlink target mismatch: ${link.path}`);
      }
    }
    for (const record of declaredLinks) {
      if (!record || typeof record !== "object") {
        throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, "engine symlink record is invalid");
      }
      const targetPath = path.join(directory, ...assertSafeRelativePath(record.path, "symlink path").split("/"));
      let stats;
      try {
        stats = fs.lstatSync(targetPath);
      } catch {
        throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine symlink is missing: ${record.path}`);
      }
      if (!stats.isSymbolicLink()) {
        throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, `engine path is not a symlink: ${record.path}`);
      }
    }
    return { manifest, directory, filesVerified: manifest.files.length, symlinksVerified: declaredLinks.length };
  }

  async function verifyEngine({ engineId, version } = {}) {
    const definition = getEngineDefinition(engineId);
    if (definition.management !== "managed") {
      throw new ContractError(ERROR_CODES.ENGINE_UNSUPPORTED, `${engineId} is detected from the system and cannot be verified in the runtime store`);
    }
    const state = readState(engineId);
    const targetVersion = version === undefined ? state?.activeVersion : assertSafeVersion(version);
    if (!targetVersion) {
      throw new ContractError(ERROR_CODES.ENGINE_NOT_INSTALLED, `${engineId} is not installed`);
    }
    try {
      const result = await assertVersionDirectoryValid(engineId, targetVersion);
      return { ok: true, engineId, version: targetVersion, filesVerified: result.filesVerified, symlinksVerified: result.symlinksVerified };
    } catch (error) {
      if (error instanceof ContractError && error.code === ERROR_CODES.ENGINE_VERIFICATION_FAILED) {
        return { ok: false, engineId, version: targetVersion, reason: error.message };
      }
      throw error;
    }
  }

  async function rollbackEngine({ engineId } = {}) {
    const definition = getEngineDefinition(engineId);
    if (definition.management !== "managed") {
      throw new ContractError(ERROR_CODES.ENGINE_UNSUPPORTED, `${engineId} is detected from the system and cannot be rolled back`);
    }
    const state = readState(engineId);
    if (!state || !state.previousVersion) {
      throw new ContractError(ERROR_CODES.ENGINE_NO_ROLLBACK, `${engineId} has no previous version to roll back to`);
    }
    const targetVersion = state.previousVersion;
    const previous = await assertVersionDirectoryValid(engineId, targetVersion);
    const oldActive = state.activeVersion;
    const manifest = normalizeEngineManifest({ ...previous.manifest, active: true });
    writeJsonAtomic(path.join(versionDir(engineId, targetVersion), MANIFEST_FILE), manifest);
    if (oldActive && oldActive !== targetVersion) setManifestActive(engineId, oldActive, false);
    const keepOld = policy.keepPreviousVersions > 0 && oldActive && oldActive !== targetVersion ? oldActive : null;
    writeState(engineId, { activeVersion: targetVersion, previousVersion: keepOld });
    return manifest;
  }

  function uninstallEngine({ engineId } = {}) {
    const definition = getEngineDefinition(engineId);
    if (definition.management !== "managed") {
      throw new ContractError(ERROR_CODES.ENGINE_UNSUPPORTED, `${engineId} is detected from the system and cannot be uninstalled`);
    }
    if (installing.has(engineId)) {
      throw new ContractError(ERROR_CODES.INVALID_REQUEST, `${engineId} operation is in progress`);
    }
    const state = readState(engineId);
    if (!state) {
      throw new ContractError(ERROR_CODES.ENGINE_NOT_INSTALLED, `${engineId} is not installed`);
    }
    fs.rmSync(engineDir(engineId), { recursive: true, force: true });
    return { engineId, removed: true };
  }

  function getActiveEngine({ engineId } = {}) {
    const definition = getEngineDefinition(engineId);
    if (definition.management !== "managed") {
      throw new ContractError(ERROR_CODES.ENGINE_UNSUPPORTED, `${engineId} is detected from the system and cannot be resolved from the runtime store`);
    }
    const state = readState(engineId);
    if (!state || !state.activeVersion) {
      throw new ContractError(ERROR_CODES.ENGINE_NOT_INSTALLED, `${engineId} is not installed`);
    }
    const directory = versionDir(engineId, state.activeVersion);
    const rawManifest = readJsonFile(path.join(directory, MANIFEST_FILE));
    if (!rawManifest) {
      throw new ContractError(ERROR_CODES.ENGINE_NOT_INSTALLED, `${engineId} active version is missing from the store`);
    }
    let manifest;
    try {
      manifest = normalizeEngineManifest(rawManifest);
    } catch (error) {
      throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, "engine manifest is invalid", { cause: error });
    }
    const executablePath = path.resolve(directory, ...manifest.executablePath.split("/"));
    if (!executablePath.startsWith(`${path.resolve(directory)}${path.sep}`)) {
      throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, "engine executablePath escapes the version directory");
    }
    return { manifest, versionDirectory: directory, executablePath };
  }

  function listEngines() {
    return ENGINE_IDS.map((engineId) => {
      const definition = getEngineDefinition(engineId);
      const policyEntry = policy.engines[engineId];
      if (definition.management === "system") {
        const detected = detectSystemChrome({ platform, env });
        return {
          engineId,
          displayName: definition.displayName,
          family: definition.family,
          management: "system",
          ownership: "system-detected-read-only",
          enabled: policyEntry.enabled,
          status: detected.found ? "detected" : "missing",
          version: detected.version ?? null,
          executablePath: detected.executablePath ?? null,
          activeVersion: null,
          previousVersion: null,
          pinnedVersion: null,
        };
      }
      let state = null;
      let failure = null;
      try {
        state = readState(engineId);
      } catch (error) {
        failure = error instanceof ContractError ? error.message : "engine store state could not be read";
      }
      const activeVersion = state?.activeVersion ?? null;
      const installed = Boolean(activeVersion) && fs.existsSync(path.join(versionDir(engineId, activeVersion), MANIFEST_FILE));
      return {
        engineId,
        displayName: definition.displayName,
        family: definition.family,
        management: "managed",
        ownership: "managed-runtime-store",
        enabled: policyEntry.enabled,
        status: failure ? "failed" : installed ? "installed" : "missing",
        version: installed ? activeVersion : null,
        executablePath: null,
        activeVersion: installed ? activeVersion : null,
        previousVersion: state?.previousVersion ?? null,
        pinnedVersion: policyEntry.pinnedVersion,
        reason: failure ?? undefined,
      };
    });
  }

  /**
   * Pick the engine that should be used without touching the network: a detected
   * system engine first, then an installed managed engine, and only then the one
   * configured default engine as the single download candidate. Other engines
   * are never pre-downloaded.
   */
  function preferredEngine() {
    const listed = listEngines();
    const byId = new Map(listed.map((engine) => [engine.engineId, engine]));
    const system = byId.get("system-chrome");
    if (system && system.enabled && system.status === "detected") {
      return { engineId: "system-chrome", source: "system", requiresDownload: false };
    }
    const configuredDefault = config?.browserRuntime?.defaultEngine;
    const ordered = [configuredDefault, ...ENGINE_IDS.filter((engineId) => engineId !== configuredDefault)];
    for (const engineId of ordered) {
      const engine = byId.get(engineId);
      if (engine && engine.enabled && engine.status === "installed") {
        return { engineId, source: "installed", requiresDownload: false };
      }
    }
    for (const engineId of ordered) {
      const engine = byId.get(engineId);
      if (engine && engine.enabled && engine.management === "managed") {
        return { engineId, source: "download-required", requiresDownload: true };
      }
    }
    return null;
  }

  return {
    rootDir: root,
    policy,
    installBundle,
    installDownload,
    verifyEngine,
    rollbackEngine,
    uninstallEngine,
    getActiveEngine,
    listEngines,
    preferredEngine,
  };
}
