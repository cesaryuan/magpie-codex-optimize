import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DATED_SUFFIX_RE = /-(?:\d{4}-\d{2}-\d{2}|\d{8})$/;

export const DEFAULT_CODEX_COMMAND = "codex";
export const DEFAULT_CODEX_ARGS = Object.freeze(["debug", "models", "--bundled"]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function expandHome(filePath) {
  if (typeof filePath !== "string") return "";
  const trimmed = filePath.trim();
  if (!trimmed) return "";
  if (trimmed === "~") return os.homedir();
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(os.homedir(), trimmed.slice(2));
  }
  return trimmed;
}

export function getDefaultBundledCachePath() {
  return path.join(os.homedir(), ".cache", "magpie-codex-optimize", "bundled-models.json");
}

export function resolveBundledCachePath(rawPath) {
  if (rawPath === false || rawPath === null) return "";
  if (typeof rawPath === "string") {
    const trimmed = rawPath.trim();
    if (!trimmed) return getDefaultBundledCachePath();
    if (trimmed.toLowerCase() === "off" || trimmed.toLowerCase() === "none") return "";
    return path.resolve(expandHome(trimmed));
  }
  return getDefaultBundledCachePath();
}

/** Return the model name after the provider and group path. */
export function extractModelTail(slug) {
  if (typeof slug !== "string") return "";
  const trimmed = slug.trim();
  if (!trimmed) return "";
  const slashIdx = trimmed.lastIndexOf("/");
  return slashIdx >= 0 ? trimmed.slice(slashIdx + 1).trim() : trimmed;
}

/** Strip a routing prefix before a GPT token, as in ultrafast-gpt-6.2-sol. */
export function stripGptAliasPrefix(tail) {
  const start = tail.search(/(?:^|(?<=[-_.]))gpt(?=[-_.\s]|\d|$)/i);
  return start > 0 ? tail.slice(start) : tail;
}

/** Normalize paths and date suffixes for native catalog lookup. */
export function normalizeModelSlug(slug) {
  return extractModelTail(slug).toLowerCase().replace(DATED_SUFFIX_RE, "");
}

function parseCatalogOutput(stdout) {
  const text = typeof stdout === "string" ? stdout.trim() : "";
  if (!text) {
    throw new Error("codex debug models returned empty stdout");
  }
  const jsonStart = text.indexOf("{");
  const jsonText = jsonStart > 0 ? text.slice(jsonStart) : text;
  const parsed = JSON.parse(jsonText);
  if (!isPlainObject(parsed) || !Array.isArray(parsed.models)) {
    throw new Error("codex debug models output does not contain a models array");
  }
  return parsed.models.filter((entry) => isPlainObject(entry) && typeof entry.slug === "string" && entry.slug.trim());
}

function runCodexCommand(command, args, timeoutMs) {
  const execOpts = {
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  };

  try {
    return execFileSync(command, args, execOpts);
  } catch (err) {
    if (process.platform === "win32" && (err?.code === "ENOENT" || err?.code === "EINVAL")) {
      const lower = command.toLowerCase();
      if (!lower.endsWith(".exe") && !lower.endsWith(".cmd") && !lower.endsWith(".bat")) {
        try {
          return execFileSync(`${command}.exe`, args, execOpts);
        } catch {
          // Fall through to cmd.exe wrapper for .cmd/.bat shims.
        }
      }
      return execFileSync("cmd.exe", ["/d", "/s", "/c", command, ...args], execOpts);
    }
    throw err;
  }
}

export function indexBundledModels(models) {
  const bySlug = new Map();
  if (!Array.isArray(models)) return bySlug;
  for (const entry of models) {
    if (!isPlainObject(entry) || typeof entry.slug !== "string") continue;
    const key = entry.slug.trim().toLowerCase();
    if (!key) continue;
    bySlug.set(key, entry);
  }
  return bySlug;
}

/** Match a normalized slug exactly or by its longest prefix on a token boundary. */
function findBundledSlugMatch(slug, bundledBySlug) {
  const exact = bundledBySlug.get(slug);
  if (exact) return exact;

  // Match Codex's find_model_by_longest_prefix on token boundaries (-, ., _).
  let bestKey = "";
  let bestModel = null;
  for (const [candidateSlug, model] of bundledBySlug.entries()) {
    if (candidateSlug.length <= bestKey.length) continue;
    if (!slug.startsWith(candidateSlug)) continue;
    const nextChar = slug[candidateSlug.length];
    if (nextChar === undefined || nextChar === "-" || nextChar === "." || nextChar === "_") {
      bestKey = candidateSlug;
      bestModel = model;
    }
  }
  return bestModel;
}

/** Prefer a direct native match before resolving a prefixed GPT alias. */
export function findBundledModel(slug, bundledBySlug) {
  if (!(bundledBySlug instanceof Map) || bundledBySlug.size === 0) {
    return null;
  }
  const normalized = normalizeModelSlug(slug);
  if (!normalized) return null;

  const direct = findBundledSlugMatch(normalized, bundledBySlug);
  if (direct) return direct;

  const gptName = stripGptAliasPrefix(normalized);
  return gptName !== normalized ? findBundledSlugMatch(gptName, bundledBySlug) : null;
}

function computeModelsFingerprint(models) {
  return crypto.createHash("sha256").update(JSON.stringify(models)).digest("hex").slice(0, 16);
}

export function loadCodexBundledModels({
  command = DEFAULT_CODEX_COMMAND,
  args = DEFAULT_CODEX_ARGS,
  timeoutMs = 5000,
} = {}) {
  const stdout = runCodexCommand(command, args, timeoutMs);
  const models = parseCatalogOutput(stdout);
  const fingerprint = crypto.createHash("sha256").update(stdout).digest("hex").slice(0, 16);
  return {
    models,
    bySlug: indexBundledModels(models),
    fingerprint,
    loadedAt: Date.now(),
  };
}

function atomicWriteTextSync(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const base = path.basename(filePath);
  const token = crypto.randomBytes(4).toString("hex");
  const tmpPath = path.join(dir, `.${base}.${process.pid}.${token}.tmp`);

  try {
    fs.writeFileSync(tmpPath, content, "utf8");
    try {
      fs.renameSync(tmpPath, filePath);
    } catch (renameErr) {
      const code = renameErr?.code;
      if (code === "EPERM" || code === "EBUSY" || code === "EXDEV" || code === "EACCES") {
        fs.writeFileSync(filePath, content, "utf8");
      } else {
        throw renameErr;
      }
    }
  } finally {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // Ignore temp cleanup errors.
    }
  }
}

export function readBundledSnapshot(snapshotPath) {
  if (!snapshotPath) return null;
  try {
    const raw = fs.readFileSync(snapshotPath, "utf8");
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed) || !Array.isArray(parsed.models)) return null;
    const models = parsed.models.filter(
      (entry) => isPlainObject(entry) && typeof entry.slug === "string" && entry.slug.trim(),
    );
    if (models.length === 0) return null;
    const bySlug = indexBundledModels(models);
    const fingerprint = typeof parsed.fingerprint === "string" && parsed.fingerprint.trim()
      ? parsed.fingerprint.trim()
      : computeModelsFingerprint(models);
    return {
      models,
      bySlug,
      count: bySlug.size,
      fingerprint,
      savedAt: typeof parsed.savedAt === "number" ? parsed.savedAt : 0,
    };
  } catch {
    return null;
  }
}

export function writeBundledSnapshot(snapshotPath, snapshot, logger = null) {
  if (!snapshotPath || !Array.isArray(snapshot.models) || snapshot.models.length === 0) {
    return false;
  }
  try {
    const existing = readBundledSnapshot(snapshotPath);
    if (existing && existing.fingerprint === snapshot.fingerprint) {
      return false;
    }
    const payload = {
      version: 1,
      savedAt: snapshot.loadedAt ?? Date.now(),
      command: snapshot.command ?? DEFAULT_CODEX_COMMAND,
      args: snapshot.args ?? [...DEFAULT_CODEX_ARGS],
      fingerprint: snapshot.fingerprint,
      models: snapshot.models,
    };
    atomicWriteTextSync(snapshotPath, JSON.stringify(payload, null, 2) + "\n");
    return true;
  } catch (err) {
    logger?.(
      `[magpie-codex-optimize] failed to write bundled snapshot ${snapshotPath}: ${err?.message ?? err}`,
    );
    return false;
  }
}

export function createBundledCatalogProvider({
  logger = null,
  loader = loadCodexBundledModels,
} = {}) {
  let cache = null;

  function get(config, { force = false } = {}) {
    const command = config.codexCommand || DEFAULT_CODEX_COMMAND;
    const args = Array.isArray(config.codexArgs) && config.codexArgs.length > 0
      ? config.codexArgs
      : DEFAULT_CODEX_ARGS;
    const ttlMs = config.bundledCacheTtlMs ?? 300_000;
    const timeoutMs = config.codexTimeoutMs ?? 5000;
    const snapshotPath = resolveBundledCachePath(config.bundledCachePath);
    const cacheKey = JSON.stringify({ command, args, snapshotPath });
    const now = Date.now();

    if (
      !force
      && cache
      && cache.cacheKey === cacheKey
      && (ttlMs <= 0 || now - cache.loadedAt < ttlMs)
    ) {
      return cache.result;
    }

    try {
      const loaded = loader({ command, args, timeoutMs });
      const models = Array.isArray(loaded.models)
        ? loaded.models
        : (loaded.bySlug instanceof Map ? [...loaded.bySlug.values()] : []);
      const bySlug = loaded.bySlug instanceof Map ? loaded.bySlug : indexBundledModels(models);
      const fingerprint = loaded.fingerprint ?? computeModelsFingerprint(models);
      const loadedAt = loaded.loadedAt ?? now;

      if (snapshotPath && models.length > 0) {
        writeBundledSnapshot(
          snapshotPath,
          { models, fingerprint, loadedAt, command, args },
          logger,
        );
      }

      const result = {
        ok: true,
        source: "live",
        fromDiskCache: false,
        snapshotPath,
        bySlug,
        count: bySlug.size,
        fingerprint,
        loadedAt,
        error: null,
      };
      cache = { cacheKey, loadedAt: now, result };
      return result;
    } catch (err) {
      logger?.(
        `[magpie-codex-optimize] failed to load bundled models via "${command} ${args.join(" ")}": ${err?.message ?? err}`,
      );

      // 1. Prefer existing in-memory good snapshot if available.
      if (cache && cache.cacheKey === cacheKey && cache.result.ok) {
        const memFallback = { ...cache.result, error: err };
        cache = { cacheKey, loadedAt: now - Math.max(0, ttlMs - 15_000), result: memFallback };
        return memFallback;
      }

      // 2. Fall back to persisted disk snapshot from last successful codex run.
      const disk = readBundledSnapshot(snapshotPath);
      if (disk) {
        logger?.(
          `[magpie-codex-optimize] using disk snapshot (${disk.count} models) from ${snapshotPath}`,
        );
        const diskResult = {
          ok: true,
          source: "disk-cache",
          fromDiskCache: true,
          snapshotPath,
          bySlug: disk.bySlug,
          count: disk.count,
          fingerprint: disk.fingerprint,
          loadedAt: disk.savedAt || now,
          error: err,
        };
        cache = { cacheKey, loadedAt: now - Math.max(0, ttlMs - 15_000), result: diskResult };
        return diskResult;
      }

      // 3. No live output and no disk snapshot: stay unavailable (fail-safe).
      const failed = {
        ok: false,
        source: "unavailable",
        fromDiskCache: false,
        snapshotPath,
        bySlug: new Map(),
        count: 0,
        fingerprint: "unavailable",
        loadedAt: now,
        error: err,
      };
      cache = { cacheKey, loadedAt: now - Math.max(0, ttlMs - 15_000), result: failed };
      return failed;
    }
  }

  function clear() {
    cache = null;
  }

  return { get, clear };
}
