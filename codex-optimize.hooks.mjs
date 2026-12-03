import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_OPTIONS } from "./lib/patch-catalog.mjs";
import { createCatalogController } from "./lib/watcher.mjs";

function loadPackageDefaultOptions() {
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const pkgPath = path.join(dir, "package.json");
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    if (pkg?.magpie?.options && typeof pkg.magpie.options === "object") {
      return { ...DEFAULT_OPTIONS, ...pkg.magpie.options };
    }
  } catch {
    // Fall back to built-in defaults if package.json is unavailable.
  }
  return { ...DEFAULT_OPTIONS };
}

const controller = createCatalogController({
  defaultOptions: loadPackageDefaultOptions(),
  logger: (line) => console.error(line),
});

if (process.env.MAGPIE_CODEX_OPTIMIZE_NO_AUTOSTART !== "1") {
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
