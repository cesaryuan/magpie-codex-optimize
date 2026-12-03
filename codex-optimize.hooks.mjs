import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_OPTIONS, normalizePathKey } from "./lib/patch-catalog.mjs";
import { createCatalogController } from "./lib/watcher.mjs";

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));

function readJsonQuietly(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function loadPackageInfo() {
  const pkg = readJsonQuietly(path.join(PLUGIN_DIR, "package.json"));
  const name = typeof pkg?.name === "string" && pkg.name.trim() ? pkg.name.trim() : "magpie-codex-optimize";
  const options = pkg?.magpie?.options && typeof pkg.magpie.options === "object"
    ? { ...DEFAULT_OPTIONS, ...pkg.magpie.options }
    : { ...DEFAULT_OPTIONS };
  return { name, options };
}

export function getMagpiePluginsJsonCandidates(env = process.env) {
  const candidates = [];
  const xdg = typeof env?.XDG_CONFIG_HOME === "string" ? env.XDG_CONFIG_HOME.trim() : "";
  if (xdg) {
    candidates.push(path.join(xdg, "magpie", "plugins.json"));
  }
  candidates.push(path.join(os.homedir(), ".config", "magpie", "plugins.json"));
  return [...new Set(candidates.map((p) => path.resolve(p)))];
}

export function loadSavedMagpieOptions({
  pluginDir = PLUGIN_DIR,
  packageName = "magpie-codex-optimize",
  pluginsJsonPaths = getMagpiePluginsJsonCandidates(),
} = {}) {
  const dirKey = normalizePathKey(pluginDir);
  const pkgLower = packageName.toLowerCase();

  for (const filePath of pluginsJsonPaths) {
    const data = readJsonQuietly(filePath);
    if (!data || !Array.isArray(data.plugins)) continue;

    for (const entry of data.plugins) {
      if (!entry || typeof entry !== "object" || typeof entry.spec !== "string") continue;
      if (!entry.options || typeof entry.options !== "object" || Array.isArray(entry.options)) continue;

      const spec = entry.spec.trim();
      if (!spec) continue;

      const specLower = spec.toLowerCase();
      let matched = specLower === pkgLower
        || specLower.endsWith(`/${pkgLower}`)
        || specLower.startsWith(`${pkgLower}@`)
        || specLower.includes(`/${pkgLower}@`);

      if (!matched) {
        try {
          matched = normalizePathKey(spec) === dirKey;
        } catch {
          matched = false;
        }
      }

      if (matched) {
        return entry.options;
      }
    }
  }
  return null;
}

const pkgInfo = loadPackageInfo();
const controller = createCatalogController({
  defaultOptions: pkgInfo.options,
  logger: (line) => console.error(line),
});

if (process.env.MAGPIE_CODEX_OPTIMIZE_NO_AUTOSTART !== "1") {
  const saved = loadSavedMagpieOptions({
    pluginDir: PLUGIN_DIR,
    packageName: pkgInfo.name,
  });
  if (saved) {
    controller.applyOptions(saved);
  }
  controller.start();
}

export async function onRequest(_body, ctx) {
  try {
    if (ctx && typeof ctx === "object" && "options" in ctx) {
      controller.applyOptions(ctx.options);
    }
    controller.syncNowSync();
  } catch (err) {
    console.error(`[magpie-codex-optimize] onRequest check failed: ${err?.message ?? err}`);
  }
  return undefined;
}

export async function onSignIn(_event, ctx) {
  try {
    if (ctx && typeof ctx === "object" && "options" in ctx) {
      controller.applyOptions(ctx.options);
    }
    controller.syncNowSync();
  } catch (err) {
    console.error(`[magpie-codex-optimize] onSignIn check failed: ${err?.message ?? err}`);
  }
}
