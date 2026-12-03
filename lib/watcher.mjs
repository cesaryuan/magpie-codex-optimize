import fs from "node:fs";
import path from "node:path";
import { createBundledCatalogProvider } from "./codex-bundled.mjs";
import {
  DEFAULT_OPTIONS,
  normalizeOptions,
  normalizePathKey,
  patchCatalogFile,
  patchCatalogFileWithRetry,
} from "./patch-catalog.mjs";

function groupPathsByDir(catalogPaths) {
  const byDir = new Map();
  for (const filePath of catalogPaths) {
    const dir = path.dirname(filePath);
    const dirKey = normalizePathKey(dir);
    let entry = byDir.get(dirKey);
    if (!entry) {
      entry = { dir, files: new Map() };
      byDir.set(dirKey, entry);
    }
    const baseName = path.basename(filePath);
    const baseKey = process.platform === "win32" ? baseName.toLowerCase() : baseName;
    entry.files.set(baseKey, filePath);
  }
  return byDir;
}

function formatPatchDetails(result) {
  if (!Array.isArray(result.details) || result.details.length === 0) {
    return result.updatedSlugs.join(", ");
  }
  return result.details
    .map((item) => `${item.slug} (${item.source}, ${item.fields.length} fields)`)
    .join(", ");
}

export function createCatalogController({
  defaultOptions = DEFAULT_OPTIONS,
  logger = (line) => console.error(line),
  bundledLoader = undefined,
} = {}) {
  const stateCache = new Map();
  const dirWatchers = new Map();
  const pendingTimers = new Map();
  const bundledProvider = createBundledCatalogProvider({
    logger,
    ...(bundledLoader ? { loader: bundledLoader } : {}),
  });
  let pollTimer = null;
  let lastRawOptionsKey = null;
  let config = normalizeOptions({}, defaultOptions, logger);

  function logPatchResult(result) {
    if (!result) return;
    if (result.status === "patched") {
      logger(
        `[magpie-codex-optimize] patched ${result.updatedCount}/${result.totalModels} model(s) in ${result.filePath}: ${formatPatchDetails(result)}`,
      );
      return;
    }
    if (result.status === "error") {
      logger(
        `[magpie-codex-optimize] failed to patch ${result.filePath}: ${result.error?.message ?? result.error}`,
      );
      return;
    }
    if (result.status === "invalid") {
      logger(
        `[magpie-codex-optimize] skipped invalid catalog ${result.filePath}: ${result.error?.message ?? result.error}`,
      );
      return;
    }
    if (config.debug && result.status !== "cached") {
      logger(`[magpie-codex-optimize] ${result.status}: ${result.filePath}`);
    }
  }

  function clearPendingTimer(filePath) {
    const key = normalizePathKey(filePath);
    const timer = pendingTimers.get(key);
    if (timer) {
      clearTimeout(timer);
      pendingTimers.delete(key);
    }
  }

  function schedulePatch(filePath) {
    const key = normalizePathKey(filePath);
    clearPendingTimer(filePath);

    const run = () => {
      pendingTimers.delete(key);
      const bundledModels = bundledProvider.get(config);
      void patchCatalogFileWithRetry(filePath, config, stateCache, { bundledModels }).then(logPatchResult);
    };

    if (config.debounceMs <= 0) {
      run();
      return;
    }

    const timer = setTimeout(run, config.debounceMs);
    timer.unref?.();
    pendingTimers.set(key, timer);
  }

  function syncNowSync() {
    const bundledModels = bundledProvider.get(config);
    const results = [];
    for (const filePath of config.catalogPaths) {
      const res = patchCatalogFile(filePath, config, stateCache, { bundledModels });
      logPatchResult(res);
      results.push(res);
    }
    return results;
  }

  async function syncNowAsync() {
    const bundledModels = bundledProvider.get(config);
    const results = [];
    for (const filePath of config.catalogPaths) {
      const res = await patchCatalogFileWithRetry(filePath, config, stateCache, { bundledModels });
      logPatchResult(res);
      results.push(res);
    }
    return results;
  }

  function closeWatchers() {
    for (const timer of pendingTimers.values()) {
      clearTimeout(timer);
    }
    pendingTimers.clear();

    for (const item of dirWatchers.values()) {
      try {
        item.watcher.close();
      } catch {
        // Ignore close errors.
      }
    }
    dirWatchers.clear();

    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function ensureWatchers() {
    if (!config.watch) {
      closeWatchers();
      return;
    }

    const grouped = groupPathsByDir(config.catalogPaths);

    for (const [dirKey, item] of dirWatchers.entries()) {
      if (!grouped.has(dirKey)) {
        try {
          item.watcher.close();
        } catch {
          // Ignore close errors.
        }
        dirWatchers.delete(dirKey);
      }
    }

    for (const [dirKey, target] of grouped.entries()) {
      const existing = dirWatchers.get(dirKey);
      if (existing) {
        existing.files = target.files;
        continue;
      }

      if (!fs.existsSync(target.dir)) {
        if (config.debug) {
          logger(`[magpie-codex-optimize] watch directory does not exist yet: ${target.dir}`);
        }
        continue;
      }

      try {
        const record = { dir: target.dir, files: target.files, watcher: null };
        const watcher = fs.watch(target.dir, { persistent: false }, (_eventType, filename) => {
          if (!filename) {
            for (const filePath of record.files.values()) {
              schedulePatch(filePath);
            }
            return;
          }
          const name = String(filename);
          const key = process.platform === "win32" ? name.toLowerCase() : name;
          const matchedPath = record.files.get(key);
          if (matchedPath) {
            schedulePatch(matchedPath);
          }
        });

        watcher.on("error", (err) => {
          if (config.debug) {
            logger(`[magpie-codex-optimize] watcher error on ${target.dir}: ${err?.message ?? err}`);
          }
          try {
            watcher.close();
          } catch {
            // Ignore close errors.
          }
          if (dirWatchers.get(dirKey)?.watcher === watcher) {
            dirWatchers.delete(dirKey);
          }
        });

        watcher.unref?.();
        record.watcher = watcher;
        dirWatchers.set(dirKey, record);

        if (config.debug) {
          logger(`[magpie-codex-optimize] watching ${target.dir} for ${[...target.files.values()].join(", ")}`);
        }
      } catch (err) {
        logger(`[magpie-codex-optimize] unable to watch ${target.dir}: ${err?.message ?? err}`);
      }
    }

    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (config.pollIntervalMs >= 1000) {
      pollTimer = setInterval(() => {
        syncNowSync();
      }, config.pollIntervalMs);
      pollTimer.unref?.();
    }
  }

  function applyOptions(rawOptions) {
    let rawKey = "";
    try {
      rawKey = JSON.stringify(rawOptions ?? {});
    } catch {
      rawKey = String(Date.now());
    }

    if (rawKey === lastRawOptionsKey) {
      if (config.watch && dirWatchers.size === 0) {
        ensureWatchers();
      }
      return false;
    }

    lastRawOptionsKey = rawKey;
    const prevWatch = config.watch;
    const prevPoll = config.pollIntervalMs;
    const prevConfigKey = config.configKey;

    config = normalizeOptions(rawOptions, defaultOptions, logger);

    const changed = config.configKey !== prevConfigKey
      || config.watch !== prevWatch
      || config.pollIntervalMs !== prevPoll;

    if (changed) {
      stateCache.clear();
      bundledProvider.clear();
      ensureWatchers();
    } else if (config.watch && dirWatchers.size === 0) {
      ensureWatchers();
    }
    return changed;
  }

  function start() {
    syncNowSync();
    ensureWatchers();
  }

  return {
    getConfig: () => config,
    applyOptions,
    start,
    syncNowSync,
    syncNowAsync,
    ensureWatchers,
    close: closeWatchers,
  };
}
