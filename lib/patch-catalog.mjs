import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEFAULT_PATCH = Object.freeze({
  use_responses_lite: true,
  tool_mode: "code_mode_only",
});

export const DEFAULT_INCLUDE_PATTERNS = Object.freeze([
  "^gpt(?:[-_.\\s]|\\d|$)",
]);

export const DEFAULT_OPTIONS = Object.freeze({
  catalogPath: "",
  catalogPaths: [],
  includePatterns: [...DEFAULT_INCLUDE_PATTERNS],
  excludePatterns: [],
  matchDisplayName: true,
  patch: { ...DEFAULT_PATCH },
  watch: true,
  debounceMs: 150,
  pollIntervalMs: 0,
  debug: false,
});

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function expandHome(filePath) {
  if (typeof filePath !== "string") return "";
  const trimmed = filePath.trim();
  if (!trimmed) return "";
  if (trimmed === "~") return os.homedir();
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(os.homedir(), trimmed.slice(2));
  }
  return trimmed;
}

export function getDefaultCatalogPath(env = process.env) {
  const codexHome = typeof env?.CODEX_HOME === "string" ? env.CODEX_HOME.trim() : "";
  const baseDir = codexHome ? expandHome(codexHome) : path.join(os.homedir(), ".codex");
  return path.join(baseDir, "magpie-models.json");
}

export function normalizePathKey(filePath) {
  const resolved = path.resolve(filePath);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function toStringArray(value) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? [trimmed] : [];
  }
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function compilePatterns(patterns, label, logger) {
  const compiled = [];
  for (const pattern of patterns) {
    try {
      compiled.push(new RegExp(pattern, "i"));
    } catch (err) {
      logger?.(`[magpie-codex-optimize] ignoring invalid ${label} regex ${JSON.stringify(pattern)}: ${err?.message ?? err}`);
    }
  }
  return compiled;
}

export function normalizeOptions(rawOptions = {}, fallbackDefaults = DEFAULT_OPTIONS, logger = null) {
  const base = isPlainObject(fallbackDefaults) ? fallbackDefaults : DEFAULT_OPTIONS;
  const raw = isPlainObject(rawOptions) ? rawOptions : {};

  const pick = (camel, snake, def) => {
    if (raw[camel] !== undefined) return raw[camel];
    if (snake && raw[snake] !== undefined) return raw[snake];
    if (base[camel] !== undefined) return base[camel];
    if (snake && base[snake] !== undefined) return base[snake];
    return def;
  };

  const catalogPathRaw = pick("catalogPath", "catalog_path", DEFAULT_OPTIONS.catalogPath);
  const catalogPathsRaw = pick("catalogPaths", "catalog_paths", DEFAULT_OPTIONS.catalogPaths);

  const includeSource = pick("includePatterns", "include_patterns", DEFAULT_OPTIONS.includePatterns);
  const excludeSource = pick("excludePatterns", "exclude_patterns", DEFAULT_OPTIONS.excludePatterns);

  const includePatternStrings = toStringArray(includeSource);
  const effectiveIncludeStrings = includePatternStrings.length > 0
    ? includePatternStrings
    : [...DEFAULT_INCLUDE_PATTERNS];
  const excludePatternStrings = toStringArray(excludeSource);

  const rawPatch = pick("patch", null, DEFAULT_OPTIONS.patch);
  const patch = isPlainObject(rawPatch) && Object.keys(rawPatch).length > 0
    ? structuredClone(rawPatch)
    : { ...DEFAULT_PATCH };

  const matchDisplayName = Boolean(pick("matchDisplayName", "match_display_name", DEFAULT_OPTIONS.matchDisplayName));
  const watch = Boolean(pick("watch", null, DEFAULT_OPTIONS.watch));
  const debug = Boolean(pick("debug", null, DEFAULT_OPTIONS.debug));

  const debounceRaw = Number(pick("debounceMs", "debounce_ms", DEFAULT_OPTIONS.debounceMs));
  const debounceMs = Number.isFinite(debounceRaw) && debounceRaw >= 0 ? Math.min(debounceRaw, 10_000) : DEFAULT_OPTIONS.debounceMs;

  const pollRaw = Number(pick("pollIntervalMs", "poll_interval_ms", DEFAULT_OPTIONS.pollIntervalMs));
  const pollIntervalMs = Number.isFinite(pollRaw) && pollRaw >= 1000 ? pollRaw : 0;

  const catalogPaths = resolveCatalogPaths({
    catalogPath: typeof catalogPathRaw === "string" ? catalogPathRaw : "",
    catalogPaths: toStringArray(catalogPathsRaw),
  });

  const includeRegexes = compilePatterns(effectiveIncludeStrings, "includePatterns", logger);
  const excludeRegexes = compilePatterns(excludePatternStrings, "excludePatterns", logger);

  const configKey = JSON.stringify({
    catalogPaths,
    includePatternStrings: effectiveIncludeStrings,
    excludePatternStrings,
    matchDisplayName,
    patch,
  });

  return {
    catalogPaths,
    includePatternStrings: effectiveIncludeStrings,
    excludePatternStrings,
    includeRegexes: includeRegexes.length > 0 ? includeRegexes : compilePatterns(DEFAULT_INCLUDE_PATTERNS, "includePatterns", logger),
    excludeRegexes,
    matchDisplayName,
    patch,
    watch,
    debounceMs,
    pollIntervalMs,
    debug,
    configKey,
  };
}

export function resolveCatalogPaths(options = {}, env = process.env) {
  const rawList = [];
  if (Array.isArray(options.catalogPaths)) {
    for (const item of options.catalogPaths) {
      if (typeof item === "string" && item.trim()) rawList.push(item.trim());
    }
  }
  if (typeof options.catalogPath === "string" && options.catalogPath.trim()) {
    rawList.push(options.catalogPath.trim());
  }
  if (rawList.length === 0) {
    rawList.push(getDefaultCatalogPath(env));
  }

  const seen = new Set();
  const resolved = [];
  for (const rawPath of rawList) {
    const abs = path.resolve(expandHome(rawPath));
    const key = normalizePathKey(abs);
    if (seen.has(key)) continue;
    seen.add(key);
    resolved.push(abs);
  }
  return resolved;
}

export function extractModelTail(slug) {
  if (typeof slug !== "string") return "";
  const trimmed = slug.trim();
  if (!trimmed) return "";
  const slashIdx = trimmed.lastIndexOf("/");
  return slashIdx >= 0 ? trimmed.slice(slashIdx + 1).trim() : trimmed;
}

export function isGptModel(entry, config) {
  if (!isPlainObject(entry)) return false;

  const slug = typeof entry.slug === "string" ? entry.slug.trim() : "";
  const tail = extractModelTail(slug);
  const displayName = typeof entry.display_name === "string" ? entry.display_name.trim() : "";

  const candidates = [];
  if (tail) candidates.push(tail);
  if (slug && slug !== tail) candidates.push(slug);
  if (config.matchDisplayName && displayName) candidates.push(displayName);

  if (candidates.length === 0) return false;

  for (const exclude of config.excludeRegexes) {
    if (candidates.some((value) => exclude.test(value))) {
      return false;
    }
  }

  return config.includeRegexes.some((include) =>
    candidates.some((value) => include.test(value)),
  );
}

export function deepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (!deepEqual(a[key], b[key])) return false;
  }
  return true;
}

export function detectIndent(rawText) {
  const match = rawText.match(/\r?\n([ \t]+)"/);
  return match ? match[1] : " ";
}

export function patchCatalogObject(catalog, config) {
  if (!isPlainObject(catalog) || !Array.isArray(catalog.models)) {
    return {
      valid: false,
      changed: false,
      totalModels: 0,
      matchedCount: 0,
      updatedCount: 0,
      updatedSlugs: [],
    };
  }

  let matchedCount = 0;
  const updatedSlugs = [];
  const patchEntries = Object.entries(config.patch);

  for (const entry of catalog.models) {
    if (!isGptModel(entry, config)) continue;
    matchedCount += 1;

    let entryChanged = false;
    for (const [key, value] of patchEntries) {
      if (!Object.prototype.hasOwnProperty.call(entry, key) || !deepEqual(entry[key], value)) {
        entry[key] = structuredClone(value);
        entryChanged = true;
      }
    }

    if (entryChanged) {
      const label = typeof entry.slug === "string" && entry.slug.trim()
        ? entry.slug.trim()
        : (typeof entry.display_name === "string" && entry.display_name.trim() ? entry.display_name.trim() : "<unnamed>");
      updatedSlugs.push(label);
    }
  }

  return {
    valid: true,
    changed: updatedSlugs.length > 0,
    totalModels: catalog.models.length,
    matchedCount,
    updatedCount: updatedSlugs.length,
    updatedSlugs,
  };
}

export function atomicWriteFileSync(filePath, content) {
  const dir = path.dirname(filePath);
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

export function patchCatalogFile(filePath, config, stateCache = null, options = {}) {
  const dryRun = Boolean(options.dryRun);
  const force = Boolean(options.force);
  const cacheKey = normalizePathKey(filePath);

  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (err) {
    if (err?.code === "ENOENT") {
      stateCache?.delete(cacheKey);
      return { status: "missing", filePath, changed: false, updatedSlugs: [] };
    }
    return { status: "error", filePath, changed: false, updatedSlugs: [], error: err };
  }

  if (!stat.isFile()) {
    return { status: "error", filePath, changed: false, updatedSlugs: [], error: new Error("Target path is not a file") };
  }

  const cached = !force ? stateCache?.get(cacheKey) : null;
  if (
    cached
    && cached.mtimeMs === stat.mtimeMs
    && cached.size === stat.size
    && cached.configKey === config.configKey
  ) {
    return { status: "cached", filePath, changed: false, updatedSlugs: [] };
  }

  let rawText;
  try {
    rawText = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    return { status: "error", filePath, changed: false, updatedSlugs: [], error: err };
  }

  const hadBom = rawText.charCodeAt(0) === 0xFEFF;
  const jsonText = hadBom ? rawText.slice(1) : rawText;

  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    return { status: "error", filePath, changed: false, updatedSlugs: [], error: err };
  }

  const result = patchCatalogObject(parsed, config);
  if (!result.valid) {
    return {
      status: "invalid",
      filePath,
      changed: false,
      updatedSlugs: [],
      error: new Error("Catalog JSON does not contain a top-level models array"),
    };
  }

  if (!result.changed) {
    stateCache?.set(cacheKey, {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      configKey: config.configKey,
    });
    return { status: "unchanged", filePath, ...result };
  }

  if (dryRun) {
    return { status: "would-patch", filePath, ...result };
  }

  const indent = detectIndent(jsonText);
  const eol = jsonText.includes("\r\n") ? "\r\n" : "\n";
  const hasTrailingNewline = jsonText.endsWith("\n");
  let serialized = JSON.stringify(parsed, null, indent);
  if (eol === "\r\n") {
    serialized = serialized.replace(/\n/g, "\r\n");
  }
  if (hasTrailingNewline) {
    serialized += eol;
  }
  if (hadBom) {
    serialized = "\uFEFF" + serialized;
  }

  try {
    atomicWriteFileSync(filePath, serialized);
  } catch (err) {
    return { status: "error", filePath, changed: false, updatedSlugs: [], error: err };
  }

  try {
    const updatedStat = fs.statSync(filePath);
    stateCache?.set(cacheKey, {
      mtimeMs: updatedStat.mtimeMs,
      size: updatedStat.size,
      configKey: config.configKey,
    });
  } catch {
    stateCache?.delete(cacheKey);
  }

  return { status: "patched", filePath, ...result };
}

function isRetryableError(err) {
  if (!err) return false;
  if (err instanceof SyntaxError) return true;
  const code = err.code;
  return code === "EBUSY" || code === "EACCES" || code === "EPERM" || code === "EAGAIN";
}

function sleep(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

export async function patchCatalogFileWithRetry(filePath, config, stateCache = null, options = {}) {
  const maxRetries = options.maxRetries ?? 3;
  const retryDelayMs = options.retryDelayMs ?? 100;

  let lastResult = null;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    lastResult = patchCatalogFile(filePath, config, stateCache, options);
    if (lastResult.status !== "error" || !isRetryableError(lastResult.error) || attempt === maxRetries) {
      return lastResult;
    }
    await sleep(retryDelayMs * (attempt + 1));
  }
  return lastResult;
}
