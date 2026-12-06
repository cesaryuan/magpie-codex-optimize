import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  createBundledCatalogProvider,
  findBundledModel,
  indexBundledModels,
  normalizeModelSlug,
} from "../lib/codex-bundled.mjs";
import {
  normalizeOptions,
  patchCatalogFile,
  patchCatalogObject,
} from "../lib/patch-catalog.mjs";
import { createCatalogController } from "../lib/watcher.mjs";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeBundledModels() {
  return [
    {
      slug: "gpt-6.2-sol",
      display_name: "GPT-6.2-Sol",
      description: "Fast, go-to model for coding and everyday work.",
      priority: 1,
      context_window: 500000,
      max_context_window: 872000,
      default_reasoning_level: "low",
      supported_reasoning_levels: [
        { effort: "low", description: "Fast responses with lighter reasoning" },
        { effort: "high", description: "Greater reasoning depth" },
        { effort: "xhigh", description: "Extra high reasoning depth" },
        { effort: "ultra", description: "Maximum reasoning with delegation" },
      ],
      service_tiers: [{ id: "priority", name: "Fast", description: "2x speed" }],
      availability_nux: null,
      upgrade: null,
      use_responses_lite: true,
      tool_mode: "code_mode_only",
      experimental_supported_tools: [
        "request_user_input_async",
        "send_message_to_user_async",
        "clock",
        "multi_agent_v2_in_code_mode",
      ],
      model_messages: {
        instructions_template: "Native GPT-6.2 Sol instructions",
        collaboration_modes: { default: "default-mode" },
      },
      base_instructions: "Native GPT-6.2 Sol instructions",
      include_apps_usage_instructions: false,
      include_plugin_usage_instructions: false,
      include_skills_usage_instructions: false,
      web_search_tool_type: "text_and_image",
      supports_image_detail_original: true,
      supports_reasoning_effort_updates: true,
      support_verbosity: true,
      default_verbosity: "low",
      default_reasoning_summary: "none",
      multi_agent_version: "v2",
      multi_agent_reasoning_effort: "xhigh",
      node_repl_disabled: false,
      node_repl_auto_review_required: true,
      supports_experimental_context: false,
      comp_hash: "3000",
    },
    {
      slug: "gpt-6-luna",
      display_name: "GPT-6-Luna",
      use_responses_lite: true,
      tool_mode: "code_mode_only",
      experimental_supported_tools: ["send_user_message_async", "clock"],
      model_messages: { instructions_template: "Native GPT-6 Luna instructions" },
      base_instructions: "Native GPT-6 Luna instructions",
      supports_image_detail_original: true,
      supports_reasoning_effort_updates: false,
      multi_agent_version: "v2",
      node_repl_disabled: false,
      node_repl_auto_review_required: false,
    },
    {
      slug: "gpt-5.5",
      display_name: "GPT-5.5",
      use_responses_lite: false,
      supports_image_detail_original: false,
    },
  ];
}

function makeSampleCatalog() {
  return {
    models: [
      {
        slug: "remote-magpie/auto/gpt-6.2-sol",
        display_name: "GPT-6.2 Sol",
        description: "GPT-6.2 Sol via magpie",
        priority: 2,
        context_window: 922000,
        auto_compact_token_limit: 500000,
        default_reasoning_level: "high",
        supported_reasoning_levels: [
          { effort: "low", description: "" },
          { effort: "high", description: "" },
          { effort: "xhigh", description: "" },
          { effort: "ultra", description: "" },
        ],
        service_tiers: [
          { id: "priority", name: "Fast", description: "1.5x speed" },
          { id: "ultrafast", name: "Ultrafast", description: "" },
        ],
        input_modalities: ["text", "image"],
        experimental_supported_tools: [],
        support_verbosity: false,
        default_verbosity: null,
        supports_parallel_tool_calls: true,
        supports_reasoning_summaries: true,
        multi_agent_version: "v2",
        base_instructions: "Old instructions",
      },
      {
        slug: "remote-magpie/group/gpt-6-luna-2026-09-14",
        display_name: "GPT-6 Luna",
        description: "GPT-6 Luna via magpie",
        input_modalities: ["text"],
        multi_agent_version: "v1",
        supported_reasoning_levels: [{ effort: "high", description: "" }],
        experimental_supported_tools: [],
        base_instructions: "Generic prompt",
      },
      {
        slug: "sub2api/gpt-5.5",
        display_name: "GPT-5.5",
        description: "GPT-5.5 via magpie",
      },
      {
        slug: "sub2api/gpt-9-custom",
        display_name: "GPT-9 Custom",
        description: "GPT-9 Custom via magpie",
      },
      {
        slug: "remote-magpie/group/claude-opus-5-5",
        display_name: "claude-opus-5-5",
        description: "Claude via magpie",
      },
      {
        slug: "remote-magpie/auto/deepseek-flash",
        display_name: "DeepSeek V4.1 Flash",
        description: "DeepSeek via magpie",
      },
    ],
  };
}

test("normalizeModelSlug and findBundledModel match provider prefixes, dated suffixes, and longest prefixes", () => {
  const map = indexBundledModels(makeBundledModels());
  assert.equal(normalizeModelSlug("remote-magpie/auto/gpt-6.2-sol"), "gpt-6.2-sol");
  assert.equal(normalizeModelSlug("openai/GPT-6-Luna-2026-09-14"), "gpt-6-luna");
  assert.equal(normalizeModelSlug("sub2api/gpt-6.2-sol-20261201"), "gpt-6.2-sol");

  assert.equal(findBundledModel("remote-magpie/auto/gpt-6.2-sol", map)?.slug, "gpt-6.2-sol");
  assert.equal(findBundledModel("remote-magpie/group/gpt-6-luna-2026-09-14", map)?.slug, "gpt-6-luna");
  assert.equal(findBundledModel("relay/gpt-6.2-sol-fast", map)?.slug, "gpt-6.2-sol");
  assert.equal(findBundledModel("remote-magpie/group/claude-opus-5-5", map), null);
});

// Exercise the catalog patch so the alias has to pass both GPT filtering and native lookup.
test("patchCatalogObject syncs prefixed GPT aliases and respects exclusions", () => {
  const sol = { slug: "remote-magpie/group/ultrafast-gpt-6.2-sol" };
  const luna = { slug: "relay/priority_GPT-6-Luna-fast-2026-09-14" };
  const excluded = { slug: "remote-magpie/group/disabled-gpt-6.2-sol" };
  const nonGpt = { slug: "remote-magpie/group/ultrafast-supergpt-6.2-sol" };
  const catalog = { models: [sol, luna, excluded, nonGpt] };
  const config = normalizeOptions({ excludePatterns: ["^remote-magpie/group/disabled-"] });

  patchCatalogObject(catalog, config, makeBundledModels());

  assert.equal(sol.base_instructions, "Native GPT-6.2 Sol instructions");
  assert.equal(sol.slug, "remote-magpie/group/ultrafast-gpt-6.2-sol");
  assert.equal(luna.base_instructions, "Native GPT-6 Luna instructions");
  assert.equal("base_instructions" in excluded, false);
  assert.equal("base_instructions" in nonGpt, false);
});

test("patchCatalogObject syncs native bundled capabilities while preserving Magpie-owned fields and guards", () => {
  const catalog = makeSampleCatalog();
  const config = normalizeOptions();
  const bundled = makeBundledModels();

  const result = patchCatalogObject(catalog, config, bundled);
  assert.equal(result.valid, true);
  assert.equal(result.changed, true);
  assert.equal(result.matchedCount, 4);
  assert.equal(result.bundledMatchCount, 3);
  assert.equal(result.fallbackMatchCount, 0);

  const bySlug = new Map(catalog.models.map((m) => [m.slug, m]));

  // 1. GPT-6.2 Sol gets full bundled capabilities while preserving Magpie-owned fields.
  const sol = bySlug.get("remote-magpie/auto/gpt-6.2-sol");
  assert.equal(sol.use_responses_lite, true);
  assert.equal(sol.tool_mode, "code_mode_only");
  assert.deepEqual(sol.experimental_supported_tools, [
    "request_user_input_async",
    "send_message_to_user_async",
    "clock",
    "multi_agent_v2_in_code_mode",
  ]);
  assert.deepEqual(sol.model_messages, {
    instructions_template: "Native GPT-6.2 Sol instructions",
    collaboration_modes: { default: "default-mode" },
  });
  assert.equal(sol.base_instructions, "Native GPT-6.2 Sol instructions");
  assert.equal(sol.include_apps_usage_instructions, false);
  assert.equal(sol.include_plugin_usage_instructions, false);
  assert.equal(sol.include_skills_usage_instructions, false);
  assert.equal(sol.web_search_tool_type, "text_and_image");
  assert.equal(sol.supports_image_detail_original, true);
  assert.equal(sol.supports_reasoning_effort_updates, true);
  assert.equal(sol.support_verbosity, true);
  assert.equal(sol.default_verbosity, "low");
  assert.equal(sol.default_reasoning_summary, "none");
  assert.equal(sol.multi_agent_reasoning_effort, "xhigh");
  assert.equal(sol.node_repl_disabled, false);
  assert.equal(sol.node_repl_auto_review_required, true);
  assert.equal(sol.supports_experimental_context, false);
  assert.equal(sol.comp_hash, "3000");
  assert.equal(sol.supported_reasoning_levels[0].description, "Fast responses with lighter reasoning");

  // Magpie-owned fields stay intact.
  assert.equal(sol.slug, "remote-magpie/auto/gpt-6.2-sol");
  assert.equal(sol.display_name, "GPT-6.2 Sol");
  assert.equal(sol.description, "GPT-6.2 Sol via magpie");
  assert.equal(sol.priority, 2);
  assert.equal(sol.context_window, 922000);
  assert.equal(sol.auto_compact_token_limit, 500000);
  assert.equal(sol.default_reasoning_level, "high");
  assert.equal(sol.service_tiers.length, 2);
  assert.equal("max_context_window" in sol, false);
  assert.equal("availability_nux" in sol, false);
  assert.equal("upgrade" in sol, false);

  // 2. GPT-6 Luna respects Magpie's text-only modality and explicit multi_agent_version "v1".
  const luna = bySlug.get("remote-magpie/group/gpt-6-luna-2026-09-14");
  assert.equal(luna.use_responses_lite, true);
  assert.equal(luna.tool_mode, "code_mode_only");
  assert.equal(luna.base_instructions, "Native GPT-6 Luna instructions");
  assert.equal(luna.multi_agent_version, "v1");
  assert.equal("supports_image_detail_original" in luna, false);

  // 3. GPT-5.5 inherits bundled use_responses_lite: false and does NOT get tool_mode forced on it.
  const gpt55 = bySlug.get("sub2api/gpt-5.5");
  assert.equal(gpt55.use_responses_lite, false);
  assert.equal("tool_mode" in gpt55, false);

  // 4. Unmatched GPT model is skipped by default (fail-safe).
  const gpt9 = bySlug.get("sub2api/gpt-9-custom");
  assert.equal("use_responses_lite" in gpt9, false);
  assert.equal("tool_mode" in gpt9, false);

  // Explicit opt-in fallbackPatch still works when requested.
  const optIn = patchCatalogObject(catalog, normalizeOptions({ useFallbackPatch: true }), bundled);
  assert.equal(optIn.fallbackMatchCount, 1);
  assert.equal(gpt9.use_responses_lite, true);
  assert.equal(gpt9.tool_mode, "code_mode_only");

  // 5. Non-GPT models remain untouched.
  for (const nonGpt of ["remote-magpie/group/claude-opus-5-5", "remote-magpie/auto/deepseek-flash"]) {
    assert.equal("use_responses_lite" in bySlug.get(nonGpt), false);
    assert.equal("tool_mode" in bySlug.get(nonGpt), false);
    assert.equal("model_messages" in bySlug.get(nonGpt), false);
  }

  // Idempotent on second run.
  const second = patchCatalogObject(catalog, config, bundled);
  assert.equal(second.changed, false);
  assert.equal(second.updatedCount, 0);
});

test("patchCatalogFile preserves 1-space indent, is idempotent, and caches by file stat + bundled fingerprint", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "magpie-codex-opt-"));
  try {
    const filePath = path.join(dir, "magpie-models.json");
    fs.writeFileSync(filePath, JSON.stringify(makeSampleCatalog(), null, " ") + "\n", "utf8");

    const config = normalizeOptions({ catalogPath: filePath });
    const cache = new Map();
    const bundled = { bySlug: indexBundledModels(makeBundledModels()), fingerprint: "fp-v1" };

    const first = patchCatalogFile(filePath, config, cache, { bundledModels: bundled });
    assert.equal(first.status, "patched");
    assert.equal(first.updatedCount, 3);

    const written = fs.readFileSync(filePath, "utf8");
    assert.match(written, /^\{\r?\n "models": \[/);

    const cached = patchCatalogFile(filePath, config, cache, { bundledModels: bundled });
    assert.equal(cached.status, "cached");

    const forced = patchCatalogFile(filePath, config, cache, { bundledModels: bundled, force: true });
    assert.equal(forced.status, "unchanged");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("watcher controller automatically re-patches after atomic rename rewrite using bundled loader", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "magpie-codex-watch-"));
  const logs = [];
  const filePath = path.join(dir, "magpie-models.json");
  let loaderCalls = 0;

  const controller = createCatalogController({
    defaultOptions: {
      catalogPath: filePath,
      bundledCachePath: false,
      watch: true,
      debounceMs: 50,
    },
    logger: (line) => logs.push(line),
    bundledLoader: () => {
      loaderCalls += 1;
      return {
        bySlug: indexBundledModels(makeBundledModels()),
        fingerprint: "mock-fp",
        loadedAt: Date.now(),
      };
    },
  });

  try {
    fs.writeFileSync(filePath, JSON.stringify(makeSampleCatalog(), null, " "), "utf8");
    controller.start();

    let parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    assert.equal(parsed.models[0].use_responses_lite, true);
    assert.equal(parsed.models[0].tool_mode, "code_mode_only");
    assert.equal(parsed.models[0].multi_agent_reasoning_effort, "xhigh");
    assert.equal(loaderCalls, 1);

    // Simulate Magpie regenerating magpie-models.json via atomic temp-file rename.
    const tmp = path.join(dir, "magpie-models.json.new");
    fs.writeFileSync(tmp, JSON.stringify(makeSampleCatalog(), null, " "), "utf8");
    fs.renameSync(tmp, filePath);

    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 80));
      parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (parsed.models[0].use_responses_lite === true && parsed.models[0].model_messages) {
        break;
      }
    }

    assert.equal(parsed.models[0].use_responses_lite, true);
    assert.equal(parsed.models[0].tool_mode, "code_mode_only");
    assert.ok(parsed.models[0].model_messages);
    assert.equal(parsed.models[4].use_responses_lite, undefined);
    // Bundled catalog remained cached across the rewrite.
    assert.equal(loaderCalls, 1);
    assert.ok(logs.filter((l) => l.includes("patched 3/6")).length >= 2);
  } finally {
    controller.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("bundled provider persists disk snapshot and falls back safely when codex is unavailable", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "magpie-codex-snap-"));
  const snapshotPath = path.join(dir, "bundled-models.json");
  const missingSnapshotPath = path.join(dir, "no-such-snapshot.json");

  try {
    // 1. Live load writes disk snapshot.
    const config = normalizeOptions({ bundledCachePath: snapshotPath });
    const liveProvider = createBundledCatalogProvider({
      loader: () => ({
        models: makeBundledModels(),
        bySlug: indexBundledModels(makeBundledModels()),
        fingerprint: "snap-fp-1",
        loadedAt: 1700000000000,
      }),
    });
    const live = liveProvider.get(config, { force: true });
    assert.equal(live.ok, true);
    assert.equal(live.source, "live");
    assert.equal(fs.existsSync(snapshotPath), true);

    // 2. Fresh process with failing codex falls back to disk snapshot and preserves gpt-5.5 native flags.
    const logs = [];
    const offlineProvider = createBundledCatalogProvider({
      logger: (line) => logs.push(line),
      loader: () => {
        throw new Error("codex ENOENT");
      },
    });
    const fromDisk = offlineProvider.get(config, { force: true });
    assert.equal(fromDisk.ok, true);
    assert.equal(fromDisk.fromDiskCache, true);
    assert.equal(fromDisk.source, "disk-cache");
    assert.equal(fromDisk.count, 3);
    assert.ok(logs.some((l) => l.includes("using disk snapshot")));

    const catalog = makeSampleCatalog();
    patchCatalogObject(catalog, config, fromDisk);
    const bySlug = new Map(catalog.models.map((m) => [m.slug, m]));
    assert.equal(bySlug.get("remote-magpie/auto/gpt-6.2-sol").use_responses_lite, true);
    assert.equal(bySlug.get("remote-magpie/auto/gpt-6.2-sol").tool_mode, "code_mode_only");
    assert.equal(bySlug.get("sub2api/gpt-5.5").use_responses_lite, false);
    assert.equal("tool_mode" in bySlug.get("sub2api/gpt-5.5"), false);

    // 3. Failing codex with NO disk snapshot stays fail-safe and leaves gpt-5.5 untouched.
    const coldConfig = normalizeOptions({ bundledCachePath: missingSnapshotPath });
    const coldResult = offlineProvider.get(coldConfig, { force: true });
    assert.equal(coldResult.ok, false);
    assert.equal(coldResult.source, "unavailable");

    const coldCatalog = makeSampleCatalog();
    const coldPatch = patchCatalogObject(coldCatalog, coldConfig, coldResult);
    assert.equal(coldPatch.changed, false);
    assert.equal("use_responses_lite" in coldCatalog.models[2], false);
    assert.equal("tool_mode" in coldCatalog.models[2], false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("package.json satisfies Magpie GatewayOnly hook + settings panel contract and onRequest stays transparent with live codex", async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "package.json"), "utf8"));
  assert.equal(pkg.magpie?.hooks, "./codex-optimize.hooks.mjs");
  assert.equal(pkg.main, undefined);
  assert.equal(pkg.exports, undefined);

  assert.ok(Array.isArray(pkg.magpie?.panels) && pkg.magpie.panels.length === 1);
  const panel = pkg.magpie.panels[0];
  assert.equal(panel.slot, "settings");
  assert.equal(panel.file, "ui/settings.html");
  assert.equal(fs.existsSync(path.join(ROOT_DIR, "ui", "settings.html")), true);
  assert.equal(fs.existsSync(path.join(ROOT_DIR, "ui", "settings.css")), true);
  assert.equal(fs.existsSync(path.join(ROOT_DIR, "ui", "settings.js")), true);

  // Verify Magpie strict CSP compliance: bridge + external defer script, no inline script body or <form>.
  const html = fs.readFileSync(path.join(ROOT_DIR, "ui", "settings.html"), "utf8");
  assert.match(html, /<script src="_magpie\/bridge\.js"><\/script>/);
  assert.match(html, /<script src="settings\.js" defer><\/script>/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i);
  assert.doesNotMatch(html, /<form\b/i);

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
    assert.equal(typeof mod.loadSavedMagpieOptions, "function");

    // Verify loadSavedMagpieOptions resolves saved UI options from plugins.json by path or package name.
    const pluginsJsonPath = path.join(dir, "plugins.json");
    fs.writeFileSync(
      pluginsJsonPath,
      JSON.stringify({
        plugins: [
          { spec: "other-plugin", options: { watch: false } },
          { spec: ROOT_DIR, options: { debug: true, syncFields: ["use_responses_lite", "tool_mode"] } },
        ],
      }),
      "utf8",
    );
    const loadedOpts = mod.loadSavedMagpieOptions({
      pluginDir: ROOT_DIR,
      packageName: "magpie-codex-optimize",
      pluginsJsonPaths: [pluginsJsonPath],
    });
    assert.deepEqual(loadedOpts, { debug: true, syncFields: ["use_responses_lite", "tool_mode"] });

    const ret = await mod.onRequest(
      { model: "remote-magpie/auto/gpt-6.2-sol", input: "hello" },
      { options: { catalogPath: filePath, bundledCachePath: path.join(dir, "snapshot.json"), watch: false } },
    );
    assert.equal(ret, undefined);
    assert.equal(fs.existsSync(path.join(dir, "snapshot.json")), true);

    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const sol = parsed.models.find((m) => m.slug === "remote-magpie/auto/gpt-6.2-sol");
    assert.equal(sol.use_responses_lite, true);
    assert.equal(sol.tool_mode, "code_mode_only");
    assert.ok(Array.isArray(sol.experimental_supported_tools) && sol.experimental_supported_tools.length > 0);
    assert.ok(sol.model_messages && typeof sol.model_messages === "object");
    assert.equal(sol.include_skills_usage_instructions, false);
    assert.equal(sol.web_search_tool_type, "text_and_image");
    assert.equal(sol.multi_agent_reasoning_effort, "xhigh");
    assert.equal(sol.context_window, 922000);
  } finally {
    if (prev === undefined) delete process.env.MAGPIE_CODEX_OPTIMIZE_NO_AUTOSTART;
    else process.env.MAGPIE_CODEX_OPTIMIZE_NO_AUTOSTART = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
