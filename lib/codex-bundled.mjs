import { execFileSync } from "node:child_process";
import crypto from "node:crypto";

const DATED_SUFFIX_RE = /-(?:\d{4}-\d{2}-\d{2}|\d{8})$/;

export const DEFAULT_CODEX_COMMAND = "codex";
export const DEFAULT_CODEX_ARGS = Object.freeze(["debug", "models", "--bundled"]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function normalizeModelSlug(slug) {
  if (typeof slug !== "string") return "";
  const trimmed = slug.trim().toLowerCase();
  if (!trimmed) return "";
  const slashIdx = trimmed.lastIndexOf("/");
  const tail = slashIdx >= 0 ? trimmed.slice(slashIdx + 1).trim() : trimmed;
  return tail.replace(DATED_SUFFIX_RE, "");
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

export function findBundledModel(slug, bundledBySlug) {
  if (!(bundledBySlug instanceof Map) || bundledBySlug.size === 0) {
    return null;
  }
  const normalized = normalizeModelSlug(slug);
  if (!normalized) return null;

  const exact = bundledBySlug.get(normalized);
  if (exact) return exact;

  // Match Codex's find_model_by_longest_prefix on token boundaries (-, ., _).
  let bestKey = "";
  let bestModel = null;
  for (const [candidateSlug, model] of bundledBySlug.entries()) {
    if (candidateSlug.length <= bestKey.length) continue;
    if (!normalized.startsWith(candidateSlug)) continue;
    const nextChar = normalized[candidateSlug.length];
    if (nextChar === undefined || nextChar === "-" || nextChar === "." || nextChar === "_") {
      bestKey = candidateSlug;
      bestModel = model;
    }
  }
  return bestModel;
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
    const cacheKey = JSON.stringify({ command, args });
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
      const bySlug = loaded.bySlug instanceof Map ? loaded.bySlug : indexBundledModels(loaded.models ?? loaded);
      const fingerprint = loaded.fingerprint
        ?? crypto.createHash("sha256").update(JSON.stringify([...bySlug.keys()])).digest("hex").slice(0, 16);
      const result = {
        ok: true,
        bySlug,
        count: bySlug.size,
        fingerprint,
        loadedAt: loaded.loadedAt ?? now,
        error: null,
      };
      cache = { cacheKey, loadedAt: now, result };
      return result;
    } catch (err) {
      logger?.(
        `[magpie-codex-optimize] failed to load bundled models via "${command} ${args.join(" ")}": ${err?.message ?? err}`,
      );
      if (cache && cache.cacheKey === cacheKey && cache.result.ok) {
        return cache.result;
      }
      const failed = {
        ok: false,
        bySlug: new Map(),
        count: 0,
        fingerprint: "unavailable",
        loadedAt: now,
        error: err,
      };
      // Brief backoff on failures so requests don't re-spawn failing codex continuously.
      cache = { cacheKey, loadedAt: now - Math.max(0, ttlMs - 15_000), result: failed };
      return failed;
    }
  }

  function clear() {
    cache = null;
  }

  return { get, clear };
}
