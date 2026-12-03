import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  normalizeOptions,
  patchCatalogFile,
  patchCatalogObject,
} from "../lib/patch-catalog.mjs";
import { createCatalogController } from "../lib/watcher.mjs";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeSampleCatalog() {
  return {
    models: [
      {
        slug: "remote-magpie/group/gpt-6-luna",
        display_name: "GPT-6 Luna",
        description: "GPT-6 Luna via magpie",
        supports_search_tool: true,
        experimental_supported_tools: [],
      },
      {
        slug: "remote-magpie/auto/gpt-6.2-sol",
        display_name: "GPT-6.2 Sol",
        use_responses_lite: false,
      },
      {
        slug: "remote-magpie/auto/gpt-6.2-astra",
        display_name: "GPT-6.2 Astra",
      },
      {
        slug: "remote-magpie/group/grok-4.7",
        display_name: "Grok 4.7",
      },
      {
        slug: "remote-magpie/auto/gpt-6.1-terra",
        display_name: "GPT-6.1 Terra",
      },
      {
        slug: "remote-magpie/auto/deepseek-flash",
        display_name: "DeepSeek V4.1 Flash 1017",
      },
      {
        slug: "remote-magpie/group/claude-opus-5-5",
        display_name: "claude-opus-5-5",
      },
      {
        slug: "remote-magpie/auto/gpt-6.1-sol",
        display_name: "GPT-6.1 Sol",
      },
      {
        slug: "remote-magpie/group/claude-sonnet-5.5",
        display_name: "Claude Sonnet 5.5",
      },
      {
        slug: "remote-magpie/group/claude-fable-5.1",
        display_name: "Claude Fable 5.1",
      },
      {
        slug: "remote-magpie/group/claude-haiku-4.5",
        display_name: "Claude Haiku 4.5",
      },
    ],
  };
}

test("patchCatalogObject patches only GPT models with use_responses_lite and tool_mode", () => {
  const catalog = makeSampleCatalog();
  const config = normalizeOptions();
  const result = patchCatalogObject(catalog, config);

  assert.equal(result.valid, true);
  assert.equal(result.changed, true);
  assert.equal(result.totalModels, 11);
  assert.equal(result.matchedCount, 5);
  assert.equal(result.updatedCount, 5);
  assert.deepEqual(result.updatedSlugs, [
    "remote-magpie/group/gpt-6-luna",
    "remote-magpie/auto/gpt-6.2-sol",
    "remote-magpie/auto/gpt-6.2-astra",
    "remote-magpie/auto/gpt-6.1-terra",
    "remote-magpie/auto/gpt-6.1-sol",
  ]);

  const bySlug = new Map(catalog.models.map((m) => [m.slug, m]));
  for (const slug of result.updatedSlugs) {
    assert.equal(bySlug.get(slug).use_responses_lite, true);
    assert.equal(bySlug.get(slug).tool_mode, "code_mode_only");
  }

  for (const nonGpt of [
    "remote-magpie/group/grok-4.7",
    "remote-magpie/auto/deepseek-flash",
    "remote-magpie/group/claude-opus-5-5",
    "remote-magpie/group/claude-sonnet-5.5",
    "remote-magpie/group/claude-fable-5.1",
    "remote-magpie/group/claude-haiku-4.5",
  ]) {
    assert.equal("use_responses_lite" in bySlug.get(nonGpt), false);
    assert.equal("tool_mode" in bySlug.get(nonGpt), false);
  }

  const second = patchCatalogObject(catalog, config);
  assert.equal(second.changed, false);
  assert.equal(second.updatedCount, 0);
});

test("patchCatalogObject honors excludePatterns and custom patch fields", () => {
  const catalog = {
    models: [
      { slug: "sub2api/gpt-5.4", display_name: "GPT-5.4" },
      { slug: "openrouter/gpt-oss-120b", display_name: "GPT OSS 120B" },
    ],
  };
  const config = normalizeOptions({
    excludePatterns: ["gpt-oss"],
    patch: {
      use_responses_lite: true,
      tool_mode: "code_mode_only",
      experimental_supported_tools: ["send_user_message_async", "clock"],
    },
  });

  const result = patchCatalogObject(catalog, config);
  assert.deepEqual(result.updatedSlugs, ["sub2api/gpt-5.4"]);
  assert.deepEqual(catalog.models[0].experimental_supported_tools, [
    "send_user_message_async",
    "clock",
  ]);
  assert.equal("use_responses_lite" in catalog.models[1], false);
});

test("patchCatalogFile preserves 1-space indent, is idempotent, and uses stat cache", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "magpie-codex-opt-"));
  try {
    const filePath = path.join(dir, "magpie-models.json");
    const raw = JSON.stringify(makeSampleCatalog(), null, " ") + "\n";
    fs.writeFileSync(filePath, raw, "utf8");

    const config = normalizeOptions({ catalogPath: filePath });
    const cache = new Map();

    const first = patchCatalogFile(filePath, config, cache);
    assert.equal(first.status, "patched");
    assert.equal(first.updatedCount, 5);

    const written = fs.readFileSync(filePath, "utf8");
    assert.match(written, /^\{\r?\n "models": \[/);
    assert.equal(written.endsWith("\n"), true);

    const parsed = JSON.parse(written);
    assert.equal(parsed.models[0].use_responses_lite, true);
    assert.equal(parsed.models[0].tool_mode, "code_mode_only");

    const cached = patchCatalogFile(filePath, config, cache);
    assert.equal(cached.status, "cached");

    const forced = patchCatalogFile(filePath, config, cache, { force: true });
    assert.equal(forced.status, "unchanged");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("watcher controller automatically re-patches after atomic rename rewrite", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "magpie-codex-watch-"));
  const logs = [];
  const filePath = path.join(dir, "magpie-models.json");
  const controller = createCatalogController({
    defaultOptions: {
      catalogPath: filePath,
      watch: true,
      debounceMs: 50,
    },
    logger: (line) => logs.push(line),
  });

  try {
    fs.writeFileSync(filePath, JSON.stringify(makeSampleCatalog(), null, " "), "utf8");
    controller.start();

    let parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    assert.equal(parsed.models[0].use_responses_lite, true);
    assert.equal(parsed.models[0].tool_mode, "code_mode_only");

    // Simulate Magpie regenerating magpie-models.json via atomic temp-file rename.
    const tmp = path.join(dir, "magpie-models.json.new");
    fs.writeFileSync(tmp, JSON.stringify(makeSampleCatalog(), null, " "), "utf8");
    fs.renameSync(tmp, filePath);

    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 80));
      parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (parsed.models[0].use_responses_lite === true && parsed.models[0].tool_mode === "code_mode_only") {
        break;
      }
    }

    assert.equal(parsed.models[0].use_responses_lite, true);
    assert.equal(parsed.models[0].tool_mode, "code_mode_only");
    assert.equal(parsed.models[3].use_responses_lite, undefined);
    assert.ok(logs.filter((l) => l.includes("patched 5/11")).length >= 2);
  } finally {
    controller.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("package.json satisfies Magpie GatewayOnly hook contract and onRequest stays transparent", async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "package.json"), "utf8"));
  assert.equal(pkg.magpie?.hooks, "./codex-optimize.hooks.mjs");
  assert.equal(pkg.main, undefined);
  assert.equal(pkg.exports, undefined);

  for (const indexFile of ["index.ts", "index.tsx", "index.js", "index.mjs", "index.cjs"]) {
    assert.equal(fs.existsSync(path.join(ROOT_DIR, indexFile)), false);
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "magpie-codex-hook-"));
  const filePath = path.join(dir, "magpie-models.json");
  fs.writeFileSync(filePath, JSON.stringify(makeSampleCatalog(), null, " "), "utf8");

  const prev = process.env.MAGPIE_CODEX_OPTIMIZE_NO_AUTOSTART;
  process.env.MAGPIE_CODEX_OPTIMIZE_NO_AUTOSTART = "1";
  try {
    const mod = await import(`../codex-optimize.hooks.mjs?test=${Date.now()}`);
    assert.equal(typeof mod.onRequest, "function");
    assert.equal(typeof mod.onSignIn, "function");

    const reqBody = { model: "remote-magpie/auto/gpt-6.2-sol", input: "hello" };
    const ret = await mod.onRequest(reqBody, {
      options: { catalogPath: filePath, watch: false },
    });
    assert.equal(ret, undefined);

    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    assert.equal(parsed.models[0].use_responses_lite, true);
    assert.equal(parsed.models[0].tool_mode, "code_mode_only");
    assert.equal(parsed.models[5].use_responses_lite, undefined);
  } finally {
    if (prev === undefined) delete process.env.MAGPIE_CODEX_OPTIMIZE_NO_AUTOSTART;
    else process.env.MAGPIE_CODEX_OPTIMIZE_NO_AUTOSTART = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
