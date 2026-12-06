# magpie-codex-optimize

面向 [yetone/magpie](https://github.com/yetone/magpie) 的异步网关 Hook 插件（`magpie.hooks`），用于缓解 [yetone/magpie#1571](https://github.com/yetone/magpie/issues/1571) 中的 Codex 模型目录能力缺失问题。

它不再硬编码字段值，而是直接从本机 Codex 二进制的 `codex debug models --bundled` 动态读取原生模型目录，按模型 `slug`（自动去除 `provider/group/` 前缀与日期后缀，并支持 Codex 同款最长前缀匹配）将对应 GPT 模型的原生能力字段同步到 Magpie 生成的 `magpie-models.json`（默认 `$CODEX_HOME/magpie-models.json` 或 `~/.codex/magpie-models.json`）。
模型名中紧挨 `gpt` 的 `-`、`_` 或 `.` 也可分隔路由前缀。例如 `remote-magpie/group/ultrafast-gpt-6.2-sol` 可匹配原生 `gpt-6.2-sol`。

非 GPT 模型（如 Claude、DeepSeek、Grok 等）保持原样不动。

## 同步与保留的字段

### 默认从 `codex debug models --bundled` 同步的字段

- **Responses Lite / Code Mode 与工具能力**：`use_responses_lite`、`tool_mode`、`experimental_supported_tools`、`web_search_tool_type`、`supports_image_detail_original`（仅在模型允许 `image` 输入时生效）、`supports_reasoning_effort_updates`、`node_repl_disabled`、`node_repl_auto_review_required`
- **原生指令与策略模板**：`model_messages`（含 `instructions_template`、`approvals`、`collaboration_modes`、`auto_review`、`permissions`、`multi_agent`、`token_budget`、`guardian_v2`、`confirmation_policies`）、`base_instructions`、`include_apps_usage_instructions`、`include_plugin_usage_instructions`、`include_skills_usage_instructions`、`supports_experimental_context`、`comp_hash`
- **多 Agent 与输出/推理控制**：`multi_agent_version`（若用户在 Magpie 中显式设为 `"v1"` 则保留 `"v1"`）、`multi_agent_reasoning_effort`（仅在当前模型 `supported_reasoning_levels` 包含该档位时写入）、`support_verbosity`、`default_verbosity`、`default_reasoning_summary`
- **推理档位描述补全**：在不增删 `supported_reasoning_levels` 档位的前提下，将其中为空字符串 `""` 的 `description` 补全为原生说明（`enrichReasoningDescriptions: true`）

### 刻意保留 Magpie 自有字段（不覆盖）

- `slug`、`display_name`、`description`（保留 `"… via magpie"` 后缀以兼容 Magpie 的 `MagpieAdded` 识别）、`priority`、`visibility`、`supported_in_api`
- `context_window`、`auto_compact_token_limit`、`effective_context_window_percent`（尊重 Magpie 配置的上下文窗口与压缩阈值，避免被 bundled 较小默认值覆盖）
- `service_tiers`、`additional_speed_tiers`、`default_reasoning_level`（保留 Magpie 的档位与新会话默认推理强度）
- `supports_parallel_tool_calls`、`supports_reasoning_summaries`、`availability_nux`、`upgrade`

### 磁盘快照与兜底策略

- **持久化磁盘快照**：每次成功执行 `codex debug models --bundled` 后，插件会将原生目录原子写入本机磁盘快照（默认 `~/.cache/magpie-codex-optimize/bundled-models.json`，不位于插件目录内，不会触发 Magpie 热重载）；内容指纹未变时不重复写盘。若后续某次启动时 `codex` 暂时不可用，自动回退读取最近一次成功的磁盘快照，依然能准确识别 `gpt-5.5` 等不支持 Lite / Code Mode 的模型。
- **默认 Fail-Safe（不盲目强补）**：`useFallbackPatch` 默认为 `false`。当 `codex` 不可用且无磁盘快照、或某模型不在 Codex 原生目录中时，保持原样跳过，避免误伤不支持 Lite / Code Mode 的旧款 GPT 模型。如需给自定义别名强行兜底，可在配置中显式开启 `useFallbackPatch: true`。

## 工作原理

该插件遵循 Magpie 的 `magpie.hooks` 规范，运行在 Magpie 内置的 Bun 插件宿主中，并通过三层机制保证 `magpie-models.json` 始终保持已修补状态：

1. **插件加载时立即同步**：启动时调用一次 `codex debug models --bundled`（结果带内容指纹和默认 5 分钟 TTL 缓存，耗时约 ~70ms）并立即修补 `magpie-models.json`。
2. **目录级文件监听（`fs.watch`）**：监听 `~/.codex` 目录（可捕获 Magpie 原子写/重命名更新），带防抖（默认 `150ms`）、Windows 临时文件锁重试，以及幂等性检测（无变化时不写盘，杜绝死循环）。
3. **请求/登录安全网（`onRequest` / `onSignIn`）**：每次请求仅做一次基于 `mtimeMs` + `size` + bundled 指纹的极轻量 `statSync` 缓存校验（命中 `< 0.05ms`）；`onRequest` 始终返回 `undefined`，**不修改任何请求体**，保持 Magpie `unchanged: true` 零拷贝快路径。

## 安装到 Magpie

```powershell
magpie plugin add D:\code\magpie-codex-optimize
```

查看插件状态 / 卸载插件：

```powershell
magpie plugin list
magpie plugin rm magpie-codex-optimize
```

## 配置界面（Magpie 设置页内嵌面板）

安装并启用本插件后，打开 Magpie 窗口的 **设置 › 插件（Settings › Plugins）** 即可直接看到 **Codex 模型优化 / Codex Optimize** 设置面板：

- 自动跟随 Magpie 的深浅色主题与中/英文界面语言；
- 可视化开关实时监听、推理档位说明补全、兜底策略与调试日志；
- 按分组勾选需要从 `codex debug models --bundled` 同步的 20 个原生能力字段（内置“默认全部 / 仅 Lite + Code Mode / 全部取消”快捷预设）；
- 可配置 `magpie-models.json` 路径、`codex` CLI 路径、磁盘快照路径、包含/排除正则以及额外 `patch` JSON；
- 点击 **保存** 后通过 Magpie 官方 `magpie.options.set()` 写入 `plugins.json` 并自动重载插件立即生效。

## 命令行配置（可选）

使用 `magpie plugin options` 覆盖任意默认配置，例如指定自定义 `codex` 路径或增减 `syncFields`：

```powershell
magpie plugin options magpie-codex-optimize '{"codexCommand":"D:\\scoop\\shims\\codex.exe"}'
```

常用配置项（完整默认值见 [package.json](file:///d:/code/magpie-codex-optimize/package.json)）：

| 选项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `catalogPath` | `string` | `""` | 自定义单个 catalog 路径（支持 `~/`）；留空自动定位 `$CODEX_HOME/magpie-models.json` 或 `~/.codex/magpie-models.json`。 |
| `catalogPaths` | `string[]` | `[]` | 需要同时修补的多个 catalog 路径。 |
| `codexCommand` | `string` | `"codex"` | 用于读取原生目录的 Codex CLI 名称或绝对路径。 |
| `codexArgs` | `string[]` | `["debug","models","--bundled"]` | 传给 Codex CLI 的参数。 |
| `bundledCacheTtlMs` | `number` | `300000` | 原生目录内存缓存时间（毫秒）。 |
| `bundledCachePath` | `string \| false` | `""` | 原生目录磁盘快照路径；留空默认 `~/.cache/magpie-codex-optimize/bundled-models.json`，设为 `false` / `"off"` 可关闭。 |
| `syncFields` | `string[]` | 20 个原生能力字段 | 允许从 `codex debug models --bundled` 同步的字段白名单。 |
| `enrichReasoningDescriptions` | `boolean` | `true` | 是否补全 `supported_reasoning_levels` 中的空描述。 |
| `useFallbackPatch` | `boolean` | `false` | 未命中 bundled 或无快照可用时是否应用 `fallbackPatch`（默认关闭以防误伤 `gpt-5.5` 等模型）。 |
| `fallbackPatch` | `object` | `{"use_responses_lite": true, "tool_mode": "code_mode_only"}` | 兜底字段。 |
| `patch` | `object` | `{}` | 额外强制覆盖的字段（优先级高于 bundled 同步结果）。 |
| `includePatterns` / `excludePatterns` | `string[]` | `["^gpt(?:[-_.\\s]\\|\\d\\|$)"]` / `[]` | GPT 模型匹配与排除正则。 |
| `watch` / `debounceMs` | `boolean` / `number` | `true` / `150` | 目录监听开关与防抖时间。 |

## 手动命令行运行（可选）

```powershell
# 预览每个模型将同步哪些字段（不写文件）
node .\bin\patch.mjs --dry-run

# 立即执行一次修补并打印详细字段
node .\bin\patch.mjs --verbose

# 前台持续监听模式
node .\bin\patch.mjs --watch
```

## 关于 issue #1571 的边界说明

[yetone/magpie#1571](https://github.com/yetone/magpie/issues/1571) 涉及两个层面：

1. **模型目录层面（本插件完整解决）**：将本机 Codex 原生的 `use_responses_lite`、`tool_mode`、`experimental_supported_tools`、`model_messages`、`include_*_usage_instructions`、`multi_agent_reasoning_effort` 等能力同步到 `magpie-models.json`。
2. **网关转发层面（取决于 Magpie 上游）**：对于非 ChatGPT 账号 / 非 `openai.com` 的自定义中转，Magpie 网关内核在转发时仍可能执行 `searchAsFunction` 等工具改写；由于 Magpie 的 `magpie.hooks` 明确禁止插件改动 `tools` / `tool_choice` / `model` / `stream`，该部分需等待 Magpie 上游合入 #1571 的 provider 原生能力开关。

## 测试

```powershell
npm test
```
