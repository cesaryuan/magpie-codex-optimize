(() => {
  const DEFAULT_SYNC_FIELDS = [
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
  ];

  const MINIMAL_SYNC_FIELDS = ["use_responses_lite", "tool_mode"];

  const FIELD_GROUPS = [
    {
      id: "protocol",
      titleKey: "groupProtocol",
      fields: [
        "use_responses_lite",
        "tool_mode",
        "experimental_supported_tools",
        "web_search_tool_type",
        "supports_image_detail_original",
        "supports_reasoning_effort_updates",
        "node_repl_disabled",
        "node_repl_auto_review_required",
      ],
    },
    {
      id: "instructions",
      titleKey: "groupInstructions",
      fields: [
        "model_messages",
        "base_instructions",
        "include_apps_usage_instructions",
        "include_plugin_usage_instructions",
        "include_skills_usage_instructions",
        "supports_experimental_context",
        "comp_hash",
      ],
    },
    {
      id: "agents",
      titleKey: "groupAgents",
      fields: [
        "multi_agent_version",
        "multi_agent_reasoning_effort",
        "support_verbosity",
        "default_verbosity",
        "default_reasoning_summary",
      ],
    },
  ];

  const DEFAULTS = {
    catalogPath: "",
    includePatterns: ["^gpt(?:[-_.\\s]|\\d|$)"],
    excludePatterns: [],
    matchDisplayName: true,
    codexCommand: "codex",
    bundledCacheTtlMs: 300000,
    bundledCachePath: "",
    syncFields: [...DEFAULT_SYNC_FIELDS],
    enrichReasoningDescriptions: true,
    useFallbackPatch: false,
    fallbackPatch: {
      use_responses_lite: true,
      tool_mode: "code_mode_only",
    },
    patch: {},
    watch: true,
    debounceMs: 150,
    pollIntervalMs: 0,
    debug: false,
  };

  const I18N = {
    zh: {
      subtitle: "从本机 `codex debug models --bundled` 动态同步 GPT 原生模型能力到 Codex 的 magpie-models.json（保存后自动生效）。",
      save: "保存",
      saving: "保存中…",
      reset: "恢复默认",
      statusDirty: "有未保存的更改",
      statusSaved: "已保存并重载插件",
      statusReset: "已恢复默认配置",
      sectionBehavior: "基础开关",
      watchTitle: "实时监听 magpie-models.json",
      watchDesc: "Magpie 重写目录文件时自动防抖回补",
      enrichTitle: "补全推理档位说明",
      enrichDesc: "填充 supported_reasoning_levels 中为空的描述",
      fallbackTitle: "无原生目录时强制兜底（慎开）",
      fallbackDesc: "默认关闭；开启后会在未命中 bundled 或无快照时套用 fallbackPatch",
      debugTitle: "调试日志",
      debugDesc: "向插件 stderr 输出详细检查日志",
      sectionSyncFields: "同步的原生能力字段",
      syncCount: (n, total) => `已选 ${n} / ${total} 项（始终保留 Magpie 的 slug、context_window、service_tiers 与 via magpie 描述）`,
      presetAll: "默认全部 (20)",
      presetMinimal: "仅 Lite + Code Mode",
      presetNone: "全部取消",
      groupProtocol: "协议与工具能力",
      groupInstructions: "原生指令与策略模板",
      groupAgents: "多 Agent 与输出 / 推理",
      sectionPaths: "路径与 Codex 来源",
      catalogPathLabel: "magpie-models.json 路径",
      catalogPathPlaceholder: "留空自动使用 $CODEX_HOME/magpie-models.json 或 ~/.codex/magpie-models.json",
      catalogPathHint: "支持 ~/ 前缀；留空则自动探测",
      codexCommandLabel: "Codex CLI 命令或路径",
      codexCommandPlaceholder: "codex",
      codexCommandHint: "用于执行 `codex debug models --bundled`",
      bundledCachePathLabel: "磁盘快照缓存路径",
      bundledCachePathPlaceholder: "留空默认 ~/.cache/magpie-codex-optimize/bundled-models.json",
      bundledCachePathHint: "codex 暂时不可用时回退读取；填 off 可禁用磁盘快照",
      bundledCacheTtlLabel: "内存缓存有效期（毫秒）",
      bundledCacheTtlHint: "默认 300000（5 分钟）",
      sectionAdvanced: "高级规则与自定义覆盖",
      matchDisplayNameTitle: "同时按 display_name 匹配 GPT 模型",
      matchDisplayNameDesc: "当模型 slug 为自定义别名时，也检查 display_name 是否以 GPT 开头",
      includePatternsLabel: "包含正则（每行一条）",
      excludePatternsLabel: "排除正则（每行一条）",
      patternsHint: "不区分大小写，匹配 slug 末段、完整 slug 或 display_name",
      excludePatternsHint: "例如填写 gpt-oss 以排除开源模型",
      debounceMsLabel: "监听防抖（毫秒）",
      pollIntervalMsLabel: "兜底轮询间隔（毫秒）",
      pollIntervalMsHint: "0 表示关闭，>= 1000 时生效",
      patchJsonLabel: "额外强制覆盖字段（patch JSON）",
      patchJsonHint: "优先级高于 bundled 同步结果，必须是 JSON 对象，如 {}",
      fallbackPatchJsonLabel: "兜底覆盖字段（fallbackPatch JSON）",
      fallbackPatchJsonHint: "仅当开启“强制兜底”且未命中原生条目时使用",
      errJsonObject: (name) => `${name} 必须是合法的 JSON 对象（例如 {}）`,
      errSaveFailed: (msg) => `保存失败：${msg}`,
    },
    en: {
      subtitle: "Syncs native GPT model capabilities from `codex debug models --bundled` into Codex's magpie-models.json (reloads automatically on save).",
      save: "Save",
      saving: "Saving…",
      reset: "Reset defaults",
      statusDirty: "Unsaved changes",
      statusSaved: "Saved and reloaded",
      statusReset: "Restored defaults",
      sectionBehavior: "Behavior",
      watchTitle: "Watch magpie-models.json",
      watchDesc: "Automatically re-patch whenever Magpie rewrites the catalog",
      enrichTitle: "Enrich reasoning effort descriptions",
      enrichDesc: "Fill empty supported_reasoning_levels descriptions from bundled entries",
      fallbackTitle: "Apply fallback patch when unverified",
      fallbackDesc: "Off by default to avoid enabling Lite/Code Mode on unsupported models like gpt-5.5",
      debugTitle: "Debug logging",
      debugDesc: "Print verbose diagnostic logs to plugin stderr",
      sectionSyncFields: "Synced native fields",
      syncCount: (n, total) => `${n} / ${total} selected (always keeps Magpie slug, context_window, service_tiers, and description)`,
      presetAll: "All defaults (20)",
      presetMinimal: "Lite + Code Mode only",
      presetNone: "Clear all",
      groupProtocol: "Protocol & tools",
      groupInstructions: "Instructions & policies",
      groupAgents: "Multi-agent & output / reasoning",
      sectionPaths: "Paths & Codex CLI",
      catalogPathLabel: "magpie-models.json path",
      catalogPathPlaceholder: "Leave blank for $CODEX_HOME/magpie-models.json or ~/.codex/magpie-models.json",
      catalogPathHint: "Supports ~/ prefix; blank auto-detects",
      codexCommandLabel: "Codex CLI command or path",
      codexCommandPlaceholder: "codex",
      codexCommandHint: "Used to run `codex debug models --bundled`",
      bundledCachePathLabel: "Disk snapshot path",
      bundledCachePathPlaceholder: "Leave blank for ~/.cache/magpie-codex-optimize/bundled-models.json",
      bundledCachePathHint: "Fallback when codex is temporarily unavailable; enter off to disable",
      bundledCacheTtlLabel: "Memory cache TTL (ms)",
      bundledCacheTtlHint: "Default 300000 (5 minutes)",
      sectionAdvanced: "Advanced matching & JSON overrides",
      matchDisplayNameTitle: "Also match GPT models by display_name",
      matchDisplayNameDesc: "Useful when a model slug is a custom alias whose display_name starts with GPT",
      includePatternsLabel: "Include regexes (one per line)",
      excludePatternsLabel: "Exclude regexes (one per line)",
      patternsHint: "Case-insensitive, matched against slug tail, full slug, and optionally display_name",
      excludePatternsHint: "For example: gpt-oss",
      debounceMsLabel: "Watch debounce (ms)",
      pollIntervalMsLabel: "Fallback poll interval (ms)",
      pollIntervalMsHint: "0 disables polling; active when >= 1000",
      patchJsonLabel: "Extra override fields (patch JSON)",
      patchJsonHint: "Applied on top of synced fields; must be a JSON object such as {}",
      fallbackPatchJsonLabel: "Fallback fields (fallbackPatch JSON)",
      fallbackPatchJsonHint: "Only used when fallback patch is enabled and no native entry matches",
      errJsonObject: (name) => `${name} must be a valid JSON object (e.g. {})`,
      errSaveFailed: (msg) => `Save failed: ${msg}`,
    },
  };

  let lang = "en";
  let savedOptions = {};
  let busy = false;
  let dirty = false;

  const $ = (id) => document.getElementById(id);
  const fieldCheckboxes = new Map();

  function pickLang(rawLang) {
    return typeof rawLang === "string" && rawLang.toLowerCase().startsWith("zh") ? "zh" : "en";
  }

  function tr(key, ...args) {
    const dict = I18N[lang] || I18N.en;
    const val = dict[key];
    return typeof val === "function" ? val(...args) : (val ?? key);
  }

  function isPlainObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }

  function setStatus(text, tone = "") {
    const el = $("status");
    el.textContent = text;
    el.className = tone ? `status ${tone}` : "status";
  }

  function updateSyncCount() {
    let checked = 0;
    for (const cb of fieldCheckboxes.values()) {
      if (cb.checked) checked += 1;
    }
    $("syncCount").textContent = tr("syncCount", checked, DEFAULT_SYNC_FIELDS.length);
  }

  function markDirty() {
    if (busy) return;
    dirty = true;
    setStatus(tr("statusDirty"), "dirty");
  }

  function buildFieldGroups() {
    const container = $("syncFieldGroups");
    container.replaceChildren();
    fieldCheckboxes.clear();

    for (const group of FIELD_GROUPS) {
      const box = document.createElement("div");
      box.className = "field-group";

      const title = document.createElement("div");
      title.className = "field-group-title";
      title.dataset.i18n = group.titleKey;
      box.append(title);

      const grid = document.createElement("div");
      grid.className = "pill-grid";

      for (const field of group.fields) {
        const label = document.createElement("label");
        label.className = "field-pill";

        const input = document.createElement("input");
        input.type = "checkbox";
        input.value = field;
        input.addEventListener("change", () => {
          updateSyncCount();
          markDirty();
        });

        const text = document.createElement("span");
        text.textContent = field;

        label.append(input, text);
        grid.append(label);
        fieldCheckboxes.set(field, input);
      }

      box.append(grid);
      container.append(box);
    }
  }

  function applyTranslations() {
    document.documentElement.lang = lang;
    for (const el of document.querySelectorAll("[data-i18n]")) {
      el.textContent = tr(el.dataset.i18n);
    }
    $("opt-catalogPath").placeholder = tr("catalogPathPlaceholder");
    $("opt-codexCommand").placeholder = tr("codexCommandPlaceholder");
    $("opt-bundledCachePath").placeholder = tr("bundledCachePathPlaceholder");
    if (busy) {
      $("saveBtn").textContent = tr("saving");
    }
    if (dirty) {
      setStatus(tr("statusDirty"), "dirty");
    }
    updateSyncCount();
  }

  function mergedWithDefaults(raw) {
    const o = isPlainObject(raw) ? raw : {};
    const pick = (camel, snake, def) => {
      if (o[camel] !== undefined) return o[camel];
      if (snake && o[snake] !== undefined) return o[snake];
      return def;
    };

    const syncFields = Array.isArray(pick("syncFields", "sync_fields", null))
      ? pick("syncFields", "sync_fields", [])
      : [...DEFAULTS.syncFields];

    const includePatterns = Array.isArray(pick("includePatterns", "include_patterns", null))
      ? pick("includePatterns", "include_patterns", [])
      : [...DEFAULTS.includePatterns];

    const excludePatterns = Array.isArray(pick("excludePatterns", "exclude_patterns", null))
      ? pick("excludePatterns", "exclude_patterns", [])
      : [...DEFAULTS.excludePatterns];

    const bundledCachePathRaw = pick("bundledCachePath", "bundled_cache_path", DEFAULTS.bundledCachePath);
    const bundledCachePath = bundledCachePathRaw === false ? "off" : String(bundledCachePathRaw ?? "");

    return {
      watch: Boolean(pick("watch", null, DEFAULTS.watch)),
      enrichReasoningDescriptions: Boolean(
        pick("enrichReasoningDescriptions", "enrich_reasoning_descriptions", DEFAULTS.enrichReasoningDescriptions),
      ),
      useFallbackPatch: Boolean(pick("useFallbackPatch", "use_fallback_patch", DEFAULTS.useFallbackPatch)),
      debug: Boolean(pick("debug", null, DEFAULTS.debug)),
      matchDisplayName: Boolean(pick("matchDisplayName", "match_display_name", DEFAULTS.matchDisplayName)),
      syncFields,
      catalogPath: String(pick("catalogPath", "catalog_path", DEFAULTS.catalogPath) ?? ""),
      codexCommand: String(pick("codexCommand", "codex_command", DEFAULTS.codexCommand) ?? DEFAULTS.codexCommand),
      bundledCachePath,
      bundledCacheTtlMs: Number(pick("bundledCacheTtlMs", "bundled_cache_ttl_ms", DEFAULTS.bundledCacheTtlMs)),
      includePatterns,
      excludePatterns,
      debounceMs: Number(pick("debounceMs", "debounce_ms", DEFAULTS.debounceMs)),
      pollIntervalMs: Number(pick("pollIntervalMs", "poll_interval_ms", DEFAULTS.pollIntervalMs)),
      patch: isPlainObject(o.patch) ? o.patch : DEFAULTS.patch,
      fallbackPatch: isPlainObject(pick("fallbackPatch", "fallback_patch", null))
        ? pick("fallbackPatch", "fallback_patch", DEFAULTS.fallbackPatch)
        : DEFAULTS.fallbackPatch,
    };
  }

  function populateForm(rawOpts) {
    const m = mergedWithDefaults(rawOpts);

    $("opt-watch").checked = m.watch;
    $("opt-enrich").checked = m.enrichReasoningDescriptions;
    $("opt-fallback").checked = m.useFallbackPatch;
    $("opt-debug").checked = m.debug;
    $("opt-matchDisplayName").checked = m.matchDisplayName;

    const selected = new Set(m.syncFields);
    for (const [field, cb] of fieldCheckboxes.entries()) {
      cb.checked = selected.has(field);
    }

    $("opt-catalogPath").value = m.catalogPath;
    $("opt-codexCommand").value = m.codexCommand;
    $("opt-bundledCachePath").value = m.bundledCachePath;
    $("opt-bundledCacheTtlMs").value = Number.isFinite(m.bundledCacheTtlMs) ? String(m.bundledCacheTtlMs) : String(DEFAULTS.bundledCacheTtlMs);
    $("opt-includePatterns").value = m.includePatterns.join("\n");
    $("opt-excludePatterns").value = m.excludePatterns.join("\n");
    $("opt-debounceMs").value = Number.isFinite(m.debounceMs) ? String(m.debounceMs) : String(DEFAULTS.debounceMs);
    $("opt-pollIntervalMs").value = Number.isFinite(m.pollIntervalMs) ? String(m.pollIntervalMs) : String(DEFAULTS.pollIntervalMs);
    $("opt-patch").value = JSON.stringify(m.patch, null, 2);
    $("opt-fallbackPatch").value = JSON.stringify(m.fallbackPatch, null, 2);

    $("opt-patch").classList.remove("invalid");
    $("opt-fallbackPatch").classList.remove("invalid");
    updateSyncCount();
    dirty = false;
  }

  function parseJsonObjectField(id, label) {
    const el = $(id);
    const raw = el.value.trim();
    if (!raw) {
      el.classList.remove("invalid");
      return {};
    }
    try {
      const parsed = JSON.parse(raw);
      if (!isPlainObject(parsed)) {
        throw new Error("not an object");
      }
      el.classList.remove("invalid");
      return parsed;
    } catch {
      el.classList.add("invalid");
      throw new Error(tr("errJsonObject", label));
    }
  }

  function parseLines(text) {
    return text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  function collectFormOptions() {
    const patch = parseJsonObjectField("opt-patch", "patch");
    const fallbackPatch = parseJsonObjectField("opt-fallbackPatch", "fallbackPatch");

    const syncFields = [];
    for (const [field, cb] of fieldCheckboxes.entries()) {
      if (cb.checked) syncFields.push(field);
    }

    // Preserve any extra user-defined custom keys outside our form.
    const next = isPlainObject(savedOptions) ? { ...savedOptions } : {};
    for (const snake of [
      "catalog_path",
      "include_patterns",
      "exclude_patterns",
      "match_display_name",
      "codex_command",
      "bundled_cache_ttl_ms",
      "bundled_cache_path",
      "sync_fields",
      "enrich_reasoning_descriptions",
      "use_fallback_patch",
      "fallback_patch",
      "debounce_ms",
      "poll_interval_ms",
    ]) {
      delete next[snake];
    }

    const ttlNum = Number($("opt-bundledCacheTtlMs").value);
    const debounceNum = Number($("opt-debounceMs").value);
    const pollNum = Number($("opt-pollIntervalMs").value);

    const cachePathText = $("opt-bundledCachePath").value.trim();
    const bundledCachePath = cachePathText.toLowerCase() === "off" || cachePathText.toLowerCase() === "none"
      ? false
      : cachePathText;

    const includeLines = parseLines($("opt-includePatterns").value);

    return {
      ...next,
      watch: $("opt-watch").checked,
      enrichReasoningDescriptions: $("opt-enrich").checked,
      useFallbackPatch: $("opt-fallback").checked,
      debug: $("opt-debug").checked,
      matchDisplayName: $("opt-matchDisplayName").checked,
      syncFields,
      catalogPath: $("opt-catalogPath").value.trim(),
      codexCommand: $("opt-codexCommand").value.trim() || DEFAULTS.codexCommand,
      bundledCachePath,
      bundledCacheTtlMs: Number.isFinite(ttlNum) && ttlNum >= 0 ? ttlNum : DEFAULTS.bundledCacheTtlMs,
      includePatterns: includeLines.length > 0 ? includeLines : [...DEFAULTS.includePatterns],
      excludePatterns: parseLines($("opt-excludePatterns").value),
      debounceMs: Number.isFinite(debounceNum) && debounceNum >= 0 ? Math.min(debounceNum, 10000) : DEFAULTS.debounceMs,
      pollIntervalMs: Number.isFinite(pollNum) && pollNum >= 1000 ? pollNum : 0,
      patch,
      fallbackPatch,
    };
  }

  function setBusy(nextBusy) {
    busy = nextBusy;
    $("saveBtn").disabled = nextBusy;
    $("resetBtn").disabled = nextBusy;
    $("saveBtn").textContent = nextBusy ? tr("saving") : tr("save");
  }

  function setFieldPreset(fieldList) {
    const set = new Set(fieldList);
    for (const [field, cb] of fieldCheckboxes.entries()) {
      cb.checked = set.has(field);
    }
    updateSyncCount();
    markDirty();
  }

  async function init() {
    buildFieldGroups();

    for (const id of [
      "opt-watch",
      "opt-enrich",
      "opt-fallback",
      "opt-debug",
      "opt-matchDisplayName",
      "opt-catalogPath",
      "opt-codexCommand",
      "opt-bundledCachePath",
      "opt-bundledCacheTtlMs",
      "opt-includePatterns",
      "opt-excludePatterns",
      "opt-debounceMs",
      "opt-pollIntervalMs",
      "opt-patch",
      "opt-fallbackPatch",
    ]) {
      const el = $(id);
      el.addEventListener("input", markDirty);
      el.addEventListener("change", markDirty);
    }

    $("presetAll").addEventListener("click", () => setFieldPreset(DEFAULT_SYNC_FIELDS));
    $("presetMinimal").addEventListener("click", () => setFieldPreset(MINIMAL_SYNC_FIELDS));
    $("presetNone").addEventListener("click", () => setFieldPreset([]));

    $("saveBtn").addEventListener("click", async () => {
      if (busy) return;
      let nextOpts;
      try {
        nextOpts = collectFormOptions();
      } catch (err) {
        setStatus(err?.message || String(err), "err");
        return;
      }

      setBusy(true);
      try {
        savedOptions = await magpie.options.set(nextOpts);
        populateForm(savedOptions);
        setStatus(tr("statusSaved"), "ok");
      } catch (err) {
        setStatus(tr("errSaveFailed", err?.message || String(err)), "err");
      } finally {
        setBusy(false);
      }
    });

    $("resetBtn").addEventListener("click", async () => {
      if (busy) return;
      setBusy(true);
      try {
        savedOptions = await magpie.options.set({});
        populateForm(savedOptions);
        setStatus(tr("statusReset"), "ok");
      } catch (err) {
        setStatus(tr("errSaveFailed", err?.message || String(err)), "err");
      } finally {
        setBusy(false);
      }
    });

    const theme = await magpie.ready;
    lang = pickLang(theme?.lang);
    applyTranslations();

    magpie.onTheme((nextTheme) => {
      const nextLang = pickLang(nextTheme?.lang);
      if (nextLang !== lang) {
        lang = nextLang;
        applyTranslations();
      }
    });

    savedOptions = (await magpie.options.get()) || {};
    populateForm(savedOptions);
    setStatus("");
  }

  void init();
})();
