// 零外部依赖 Ed25519 清单验签与事务型原子落盘引擎（借鉴 dsh-our-free-model/src/updater.js）：
//   1. stableStringify(value)：键名升序规范化 JSON，消除属性顺序差异；
//   2. verifyManifestSignature(manifest, pinnedPublicKeys)：纯内置 node:crypto Ed25519 SPKI 验签，
//      校验 ['version', 'base', 'publishedAt', 'notes', 'files', 'minSupported'] 并支持多公钥平滑轮换；
//   3. applyAtomicFilesTransaction：stage -> sha256 check -> backup -> <file>.mh-new + rename (EPERM retry)
//      -> readback verify -> rollback on failure。
import { createHash, createPublicKey, verify as cryptoVerify } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export const MANIFEST_SIGNED_FIELDS = Object.freeze([
  "version",
  "base",
  "publishedAt",
  "notes",
  "files",
  "minSupported",
]);

/**
 * 确定性键名升序 JSON 序列化（支持嵌套对象与数组，跳过 undefined 对象字段）。
 */
export function stableStringify(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map((item) => (item === undefined ? "null" : stableStringify(item))).join(",") + "]";
  }
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableStringify(value[k])).join(",") + "}";
}

export function sha256Buffer(buf) {
  return createHash("sha256").update(buf).digest("hex").toLowerCase();
}

export function sha256File(filePath) {
  return sha256Buffer(readFileSync(filePath));
}

export function buildManifestSigningPayload(manifest, fields = MANIFEST_SIGNED_FIELDS) {
  const picked = {};
  for (const f of fields) {
    if (manifest && Object.prototype.hasOwnProperty.call(manifest, f) && manifest[f] !== undefined) {
      picked[f] = manifest[f];
    }
  }
  return Buffer.from(stableStringify(picked), "utf8");
}

function toEd25519KeyObject(keyInput) {
  if (!keyInput) return null;
  if (typeof keyInput === "object" && keyInput.type === "public") return keyInput;
  const raw = String(keyInput).trim();
  if (!raw) return null;
  if (raw.includes("BEGIN PUBLIC KEY")) {
    return createPublicKey({ key: raw, format: "pem" });
  }
  const der = Buffer.from(raw, "base64");
  return createPublicKey({ key: der, format: "der", type: "spki" });
}

/**
 * 使用固定 Ed25519 SPKI 公钥（或密钥轮换数组）校验升级清单签名。
 */
export function verifyManifestSignature(manifest, pinnedPublicKeys, { fields = MANIFEST_SIGNED_FIELDS } = {}) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return { ok: false, reason: "invalid-manifest" };
  }
  const sigB64 = typeof manifest.signature === "string" ? manifest.signature.trim() : "";
  if (!sigB64) {
    return { ok: false, reason: "missing-signature" };
  }
  let sigBuf;
  try {
    sigBuf = Buffer.from(sigB64, "base64");
    if (sigBuf.length !== 64) {
      return { ok: false, reason: "invalid-signature-length" };
    }
  } catch {
    return { ok: false, reason: "invalid-signature-encoding" };
  }

  const keyList = Array.isArray(pinnedPublicKeys) ? pinnedPublicKeys : [pinnedPublicKeys];
  const validKeys = [];
  for (let i = 0; i < keyList.length; i++) {
    try {
      const k = toEd25519KeyObject(keyList[i]);
      if (k) validKeys.push({ index: i, key: k });
    } catch { /* ignore bad key candidate */ }
  }
  if (!validKeys.length) {
    return { ok: false, reason: "no-valid-public-key" };
  }

  const payload = buildManifestSigningPayload(manifest, fields);
  for (const cand of validKeys) {
    try {
      if (cryptoVerify(null, payload, cand.key, sigBuf)) {
        return { ok: true, keyIndex: cand.index, reason: null };
      }
    } catch { /* try next key */ }
  }
  return { ok: false, reason: "signature-mismatch" };
}

function sleepSync(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { /* short synchronous spin for Windows EPERM rename retry */ }
}

function renameWithRetry(src, dest, { attempts = 5, baseDelayMs = 25, renameFn = renameSync } = {}) {
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    try {
      renameFn(src, dest);
      return;
    } catch (err) {
      lastErr = err;
      const code = err?.code || "";
      if ((code === "EPERM" || code === "EBUSY" || code === "EACCES") && i + 1 < attempts) {
        sleepSync(baseDelayMs * (i + 1));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

/**
 * 事务型多文件原子落盘与失败自动回滚：
 *   files: Array<{ relPath: string, content: Buffer|string, sha256: string }>
 */
export function applyAtomicFilesTransaction({
  files = [],
  targetDir,
  backupDir = null,
  renameFn = renameSync,
  afterWriteHook = null,
} = {}) {
  if (!targetDir || !Array.isArray(files) || files.length === 0) {
    return { ok: false, rolledBack: false, error: "empty-transaction" };
  }
  const root = resolve(targetDir);
  mkdirSync(root, { recursive: true });
  const bakRoot = backupDir ? resolve(backupDir) : join(root, `.mh-backup-${Date.now()}`);

  const staged = [];
  const backups = [];
  const committed = [];

  try {
    // 1. Stage & SHA-256 校验（全部先校验，绝不在哈希不匹配时碰目标文件）
    for (const item of files) {
      const rel = String(item?.relPath || "").replace(/^[/\\]+/, "");
      const dest = resolve(root, rel);
      if (!dest.startsWith(root)) {
        throw new Error(`path-traversal:${rel}`);
      }
      const buf = Buffer.isBuffer(item.content) ? item.content : Buffer.from(String(item.content ?? ""), "utf8");
      const actualHash = sha256Buffer(buf);
      const expectedHash = String(item.sha256 || "").trim().toLowerCase();
      if (!expectedHash || actualHash !== expectedHash) {
        throw new Error(`sha256-mismatch:${rel}`);
      }
      const tmpPath = `${dest}.mh-new`;
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(tmpPath, buf);
      staged.push({ rel, dest, tmpPath, expectedHash, existedBefore: existsSync(dest) });
    }

    // 2. Backup 现有文件
    mkdirSync(bakRoot, { recursive: true });
    for (const s of staged) {
      if (s.existedBefore) {
        const bakPath = join(bakRoot, s.rel);
        mkdirSync(dirname(bakPath), { recursive: true });
        copyFileSync(s.dest, bakPath);
        backups.push({ dest: s.dest, bakPath, existedBefore: true });
      } else {
        backups.push({ dest: s.dest, bakPath: null, existedBefore: false });
      }
    }

    // 3. Atomic rename (<file>.mh-new -> <file>) with EPERM retry
    for (const s of staged) {
      renameWithRetry(s.tmpPath, s.dest, { renameFn });
      committed.push(s);
    }

    if (typeof afterWriteHook === "function") {
      afterWriteHook(committed);
    }

    // 4. Readback SHA-256 校验
    for (const s of staged) {
      const verifyHash = sha256File(s.dest);
      if (verifyHash !== s.expectedHash) {
        throw new Error(`readback-mismatch:${s.rel}`);
      }
    }

    // 成功清理备份目录
    rmSync(bakRoot, { recursive: true, force: true });
    return {
      ok: true,
      rolledBack: false,
      files: staged.map((s) => ({ relPath: s.rel, sha256: s.expectedHash })),
    };
  } catch (err) {
    // 清理未重命名的 .mh-new 临时文件
    for (const s of staged) {
      try { if (existsSync(s.tmpPath)) rmSync(s.tmpPath, { force: true }); } catch { /* ignore */ }
    }
    // 100% 自动回滚已修改的目标文件
    let rolledBack = false;
    for (const b of backups) {
      try {
        if (b.existedBefore && b.bakPath && existsSync(b.bakPath)) {
          copyFileSync(b.bakPath, b.dest);
          rolledBack = true;
        } else if (!b.existedBefore && existsSync(b.dest)) {
          rmSync(b.dest, { force: true });
          rolledBack = true;
        }
      } catch { /* best effort rollback */ }
    }
    try { rmSync(bakRoot, { recursive: true, force: true }); } catch { /* ignore */ }
    return {
      ok: false,
      rolledBack,
      error: String(err?.message ?? err),
    };
  }
}
