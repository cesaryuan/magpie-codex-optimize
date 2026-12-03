import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  DEFAULT_CODEX_ARGS,
  DEFAULT_CODEX_COMMAND,
  findBundledModel,
  indexBundledModels,
} from "./codex-bundled.mjs";

export const DEFAULT_SYNC_FIELDS = Object.freeze([
  "use_responses_lite",
  "tool_mode",
  "experimental_supported_tools",
  "model_messages",
  "base_instructions",
  "include_apps_usage_instructions",
  "include_plugin_usage_instructions",
  "include_skills_usage_instructions",
  "web_search_tool_type",
  "supports_image_detail_original",
  "supports_reasoning_effort_updates",
  "support_verbosity",
  "default_verbosity",
  "default_reasoning_summary",
  "multi_agent_version",
  "multi_agent_reasoning_effort",
  "node_repl_disabled",
  "node_repl_auto_review_required",
  "supports_experimental_context",
  "comp_hash",
]);

export const DEFAULT_FALLBACK_PATCH = Object.freeze({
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
  codexCommand: DEFAULT_CODEX_COMMAND,
  codexArgs: [...DEFAULT_CODEX_ARGS],
  codexTimeoutMs: 5000,
  bundledCacheTtlMs: 300_000,
  bundledCachePath: "",
  syncFields: [...DEFAULT_SYNC_FIELDS],
  enrichReasoningDescriptions: true,
  useFallbackPatch: false,
  fallbackPatch: { ...DEFAULT_FALLBACK_PATCH },
  patch: {},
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

  const codexCommandRaw = pick("codexCommand", "codex_command", DEFAULT_OPTIONS.codexCommand);
  const codexCommand = typeof codexCommandRaw === "string" && codexCommandRaw.trim()
    ? expandHome(codexCommandRaw)
    : DEFAULT_CODEX_COMMAND;

  const codexArgsRaw = toStringArray(pick("codexArgs", "codex_args", DEFAULT_OPTIONS.codexArgs));
  const codexArgs = codexArgsRaw.length > 0 ? codexArgsRaw : [...DEFAULT_CODEX_ARGS];

  const codexTimeoutRaw = Number(pick("codexTimeoutMs", "codex_timeout_ms", DEFAULT_OPTIONS.codexTimeoutMs));
  const codexTimeoutMs = Number.isFinite(codexTimeoutRaw) && codexTimeoutRaw >= 500
    ? Math.min(codexTimeoutRaw, 30_000)
    : DEFAULT_OPTIONS.codexTimeoutMs;

  const ttlRaw = Number(pick("bundledCacheTtlMs", "bundled_cache_ttl_ms", DEFAULT_OPTIONS.bundledCacheTtlMs));
  const bundledCacheTtlMs = Number.isFinite(ttlRaw) && ttlRaw >= 0 ? ttlRaw : DEFAULT_OPTIONS.bundledCacheTtlMs;

  const bundledCachePathRaw = pick("bundledCachePath", "bundled_cache_path", DEFAULT_OPTIONS.bundledCachePath);
  const bundledCachePath = bundledCachePathRaw === false || bundledCachePathRaw === null
    ? false
    : (typeof bundledCachePathRaw === "string" ? bundledCachePathRaw : DEFAULT_OPTIONS.bundledCachePath);

  const syncFieldsSource = pick("syncFields", "sync_fields", DEFAULT_OPTIONS.syncFields);
  const syncFields = Array.isArray(syncFieldsSource)
    ? toStringArray(syncFieldsSource)
    : [...DEFAULT_SYNC_FIELDS];

  const enrichReasoningDescriptions = Boolean(
    pick("enrichReasoningDescriptions", "enrich_reasoning_descriptions", DEFAULT_OPTIONS.enrichReasoningDescriptions),
  );
  const useFallbackPatch = Boolean(
    pick("useFallbackPatch", "use_fallback_patch", DEFAULT_OPTIONS.useFallbackPatch),
  );

  const rawFallbackPatch = pick("fallbackPatch", "fallback_patch", DEFAULT_OPTIONS.fallbackPatch);
  const fallbackPatch = isPlainObject(rawFallbackPatch)
    ? structuredClone(rawFallbackPatch)
    : { ...DEFAULT_FALLBACK_PATCH };

  const rawPatch = pick("patch", null, DEFAULT_OPTIONS.patch);
  const patch = isPlainObject(rawPatch) ? structuredClone(rawPatch) : {};

  const matchDisplayName = Boolean(pick("matchDisplayName", "match_display_name", DEFAULT_OPTIONS.matchDisplayName));
  const watch = Boolean(pick("watch", null, DEFAULT_OPTIONS.watch));
  const debug = Boolean(pick("debug", null, DEFAULT_OPTIONS.debug));

  const debounceRaw = Number(pick("debounceMs", "debounce_ms", DEFAULT_OPTIONS.debounceMs));
  const debounceMs = Number.isFinite(debounceRaw) && debounceRaw >= 0
    ? Math.min(debounceRaw, 10_000)
    : DEFAULT_OPTIONS.debounceMs;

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
    codexCommand,
    codexArgs,
    bundledCachePath,
    syncFields,
    enrichReasoningDescriptions,
    useFallbackPatch,
    fallbackPatch,
    patch,
  });

  return {
    catalogPaths,
    includePatternStrings: effectiveIncludeStrings,
    excludePatternStrings,
    includeRegexes: includeRegexes.length > 0 ? includeRegexes : compilePatterns(DEFAULT_INCLUDE_PATTERNS, "includePatterns", logger),
    excludeRegexes,
    matchDisplayName,
    codexCommand,
    codexArgs,
    codexTimeoutMs,
    bundledCacheTtlMs,
    bundledCachePath,
    syncFields,
    enrichReasoningDescriptions,
    useFallbackPatch,
    fallbackPatch,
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

function normalizeBundledMap(bundledModels) {
  if (bundledModels instanceof Map) return bundledModels;
  if (Array.isArray(bundledModels)) return indexBundledModels(bundledModels);
  if (isPlainObject(bundledModels) && bundledModels.bySlug instanceof Map) return bundledModels.bySlug;
  if (isPlainObject(bundledModels) && Array.isArray(bundledModels.models)) {
    return indexBundledModels(bundledModels.models);
  }
  return new Map();
}

function shouldSkipSyncedField(entry, key, value) {
  if (value === undefined) return true;

  // Respect Magpie's explicit CodexAgentsV1 override.
  if (key === "multi_agent_version" && entry.multi_agent_version === "v1") {
    return true;
  }

  // Only set multi_agent_reasoning_effort when the model offers that effort.
  if (key === "multi_agent_reasoning_effort") {
    if (typeof value !== "string" || !value) return true;
    const levels = Array.isArray(entry.supported_reasoning_levels) ? entry.supported_reasoning_levels : [];
    const hasEffort = levels.some((lvl) => isPlainObject(lvl) && lvl.effort === value);
    if (!hasEffort) return true;
  }

  // Only enable original image detail if the model accepts images.
  if (key === "supports_image_detail_original" && value === true) {
    const modalities = Array.isArray(entry.input_modalities) ? entry.input_modalities : [];
    if (modalities.length > 0 && !modalities.includes("image")) {
      return true;
    }
  }

  return false;
}

function applyField(entry, key, value, changedFields) {
  if (!Object.prototype.hasOwnProperty.call(entry, key) || !deepEqual(entry[key], value)) {
    entry[key] = structuredClone(value);
    changedFields.push(key);
    return true;
  }
  return false;
}

function enrichEffortDescriptions(entry, bundledModel, changedFields) {
  if (!Array.isArray(entry.supported_reasoning_levels) || !Array.isArray(bundledModel.supported_reasoning_levels)) {
    return false;
  }

  const descByEffort = new Map();
  for (const lvl of bundledModel.supported_reasoning_levels) {
    if (isPlainObject(lvl) && typeof lvl.effort === "string" && typeof lvl.description === "string" && lvl.description.trim()) {
      descByEffort.set(lvl.effort, lvl.description);
    }
  }
  if (descByEffort.size === 0) return false;

  let updated = false;
  for (const lvl of entry.supported_reasoning_levels) {
    if (!isPlainObject(lvl) || typeof lvl.effort !== "string") continue;
    const currentDesc = typeof lvl.description === "string" ? lvl.description.trim() : "";
    if (!currentDesc && descByEffort.has(lvl.effort)) {
      lvl.description = descByEffort.get(lvl.effort);
      updated = true;
    }
  }

  if (updated) {
    changedFields.push("supported_reasoning_levels");
  }
  return updated;
}

export function patchCatalogObject(catalog, config, bundledModels = null) {
  if (!isPlainObject(catalog) || !Array.isArray(catalog.models)) {
    return {
      valid: false,
      changed: false,
      totalModels: 0,
      matchedCount: 0,
      bundledMatchCount: 0,
      fallbackMatchCount: 0,
      updatedCount: 0,
      updatedSlugs: [],
      details: [],
    };
  }

  const bundledBySlug = normalizeBundledMap(bundledModels);
  const overrideEntries = Object.entries(config.patch ?? {});
  const fallbackEntries = Object.entries(config.fallbackPatch ?? {});

  let matchedCount = 0;
  let bundledMatchCount = 0;
  let fallbackMatchCount = 0;
  const updatedSlugs = [];
  const details = [];

  for (const entry of catalog.models) {
    if (!isGptModel(entry, config)) continue;
    matchedCount += 1;

    const bundledModel = findBundledModel(entry.slug, bundledBySlug);
    const changedFields = [];
    let source = "none";

    if (bundledModel) {
      bundledMatchCount += 1;
      source = `bundled:${bundledModel.slug}`;

      for (const key of config.syncFields) {
        if (!Object.prototype.hasOwnProperty.call(bundledModel, key)) continue;
        const value = bundledModel[key];
        if (shouldSkipSyncedField(entry, key, value)) continue;
        applyField(entry, key, value, changedFields);
      }

      if (config.enrichReasoningDescriptions) {
        enrichEffortDescriptions(entry, bundledModel, changedFields);
      }
    } else if (config.useFallbackPatch && fallbackEntries.length > 0) {
      fallbackMatchCount += 1;
      source = "fallback";

      for (const [key, value] of fallbackEntries) {
        if (value === undefined) continue;
        applyField(entry, key, value, changedFields);
      }
    }

    for (const [key, value] of overrideEntries) {
      if (value === undefined) continue;
      applyField(entry, key, value, changedFields);
    }

    if (changedFields.length > 0) {
      const label = typeof entry.slug === "string" && entry.slug.trim()
        ? entry.slug.trim()
        : (typeof entry.display_name === "string" && entry.display_name.trim() ? entry.display_name.trim() : "<unnamed>");
      updatedSlugs.push(label);
      details.push({ slug: label, source, fields: changedFields });
    }
  }

  return {
    valid: true,
    changed: updatedSlugs.length > 0,
    totalModels: catalog.models.length,
    matchedCount,
    bundledMatchCount,
    fallbackMatchCount,
    updatedCount: updatedSlugs.length,
    updatedSlugs,
    details,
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
  const bundledModels = options.bundledModels ?? null;
  const bundledFingerprint = options.bundledFingerprint
    ?? (isPlainObject(bundledModels) && typeof bundledModels.fingerprint === "string" ? bundledModels.fingerprint : "");
  const effectiveConfigKey = `${config.configKey}|${bundledFingerprint}`;
  const cacheKey = normalizePathKey(filePath);

  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (err) {
    if (err?.code === "ENOENT") {
      stateCache?.delete(cacheKey);
      return { status: "missing", filePath, changed: false, updatedSlugs: [], details: [] };
    }
    return { status: "error", filePath, changed: false, updatedSlugs: [], details: [], error: err };
  }

  if (!stat.isFile()) {
    return {
      status: "error",
      filePath,
      changed: false,
      updatedSlugs: [],
      details: [],
      error: new Error("Target path is not a file"),
    };
  }

  const cached = !force ? stateCache?.get(cacheKey) : null;
  if (
    cached
    && cached.mtimeMs === stat.mtimeMs
    && cached.size === stat.size
    && cached.configKey === effectiveConfigKey
  ) {
    return { status: "cached", filePath, changed: false, updatedSlugs: [], details: [] };
  }

  let rawText;
  try {
    rawText = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    return { status: "error", filePath, changed: false, updatedSlugs: [], details: [], error: err };
  }

  const hadBom = rawText.charCodeAt(0) === 0xFEFF;
  const jsonText = hadBom ? rawText.slice(1) : rawText;

  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    return { status: "error", filePath, changed: false, updatedSlugs: [], details: [], error: err };
  }

  const result = patchCatalogObject(parsed, config, bundledModels);
  if (!result.valid) {
    return {
      status: "invalid",
      filePath,
      changed: false,
      updatedSlugs: [],
      details: [],
      error: new Error("Catalog JSON does not contain a top-level models array"),
    };
  }

  if (!result.changed) {
    stateCache?.set(cacheKey, {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      configKey: effectiveConfigKey,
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
    return { status: "error", filePath, changed: false, updatedSlugs: [], details: [], error: err };
  }

  try {
    const updatedStat = fs.statSync(filePath);
    stateCache?.set(cacheKey, {
      mtimeMs: updatedStat.mtimeMs,
      size: updatedStat.size,
      configKey: effectiveConfigKey,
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
