# magpie-codex-optimize

面向 [yetone/magpie](https://github.com/yetone/magpie) 的异步网关 Hook 插件（`magpie.hooks`），用于缓解 [yetone/magpie#1571](https://github.com/yetone/magpie/issues/1571) 中的 Codex 模型目录能力缺失问题。

它会自动为 Magpie 生成的 Codex 模型目录文件（默认 `C:\Users\Cesar\.codex\magpie-models.json` / `~/.codex/magpie-models.json`，支持 `$CODEX_HOME`）中所有 **GPT 模型** 补齐以下字段：

```json
"use_responses_lite": true,
"tool_mode": "code_mode_only"
```

非 GPT 模型（如 Claude、DeepSeek、Grok 等）会保持原样不动。

## 工作原理

该插件遵循 Magpie 的 `magpie.hooks` 规范，运行在 Magpie 内置的 Bun 插件宿主中，并通过三层机制保证 `magpie-models.json` 始终保持已修补状态：

1. **插件加载时立即修补**：Magpie 启动插件宿主并加载本插件时，立刻检查并修补 `magpie-models.json`。
2. **目录级文件监听（`fs.watch`）**：监听 `~/.codex` 目录（能捕获 Magpie 的原子写/重命名更新），带防抖（默认 `150ms`）、Windows 临时文件锁重试，以及幂等性检测（所有目标字段均已存在且值一致时不重复写入，避免死循环）。
3. **请求/登录安全网（`onRequest` / `onSignIn`）**：每次请求时仅做一次极轻量的 `statSync`（`mtimeMs` + `size` 缓存命中耗时 `< 0.05ms`）；并且 `onRequest` 始终返回 `undefined`，**绝不修改请求体**，让 Magpie 走 `unchanged: true` 零拷贝快路径。

## 安装到 Magpie

在本地目录安装本插件：

```bash
magpie plugin add D:\code\magpie-codex-optimize
```

查看插件状态：

```bash
magpie plugin list
```

卸载插件：

```bash
magpie plugin rm magpie-codex-optimize
```

## 自定义配置（可选）

使用 `magpie plugin options` 覆盖默认配置：

```bash
magpie plugin options magpie-codex-optimize '{"catalogPath":"C:\\Users\\Cesar\\.codex\\magpie-models.json"}'
```

支持的配置项（与 `package.json` 中的 `magpie.options` 一致）：

| 选项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `catalogPath` | `string` | `""` | 自定义单个 catalog 路径（支持 `~/`）；留空时自动使用 `$CODEX_HOME/magpie-models.json` 或 `~/.codex/magpie-models.json`。 |
| `catalogPaths` | `string[]` | `[]` | 需要同时修补的多个 catalog 路径（例如额外包含 `magpie-desktop-models.json`）。 |
| `includePatterns` | `string[]` | `["^gpt(?:[-_.\\s]\\|\\d\\|$)"]` | 匹配 GPT 模型的正则（不区分大小写），对 `slug` 末段、完整 `slug` 以及（可选）`display_name` 生效。 |
| `excludePatterns` | `string[]` | `[]` | 排除匹配的正则（例如排除 `gpt-oss`）。 |
| `matchDisplayName` | `boolean` | `true` | 是否同时用 `display_name` 匹配 GPT 模型。 |
| `patch` | `object` | `{"use_responses_lite": true, "tool_mode": "code_mode_only"}` | 写入每个匹配 GPT 模型的字段（例如可按需追加 `experimental_supported_tools`）。 |
| `watch` | `boolean` | `true` | 是否启用目录监听实时修补。 |
| `debounceMs` | `number` | `150` | 文件变更防抖时间（毫秒）。 |
| `pollIntervalMs` | `number` | `0` | 可选兜底轮询间隔（毫秒，`>= 1000` 时生效，默认关闭）。 |
| `debug` | `boolean` | `false` | 输出更多调试日志到插件 stderr。 |

## 手动命令行运行（可选）

除了作为 Magpie 插件自动运行，也可以用 Node.js 手动检查或修补：

```bash
# 仅预览将会修改哪些模型（不写文件）
node ./bin/patch.mjs --dry-run

# 立即执行一次修补
npm run patch

# 指定自定义路径
node ./bin/patch.mjs --path C:\Users\Cesar\.codex\magpie-models.json

# 前台持续监听模式
node ./bin/patch.mjs --watch
```

## 关于 issue #1571 的边界说明

[yetone/magpie#1571](https://github.com/yetone/magpie/issues/1571) 涉及两个层面：

1. **模型目录层面（本插件解决）**：为 Codex 读取的 `magpie-models.json` 中的 GPT 模型补上 `"use_responses_lite": true` 与 `"tool_mode": "code_mode_only"`。
2. **网关转发层面（取决于 Magpie 上游）**：对于非 ChatGPT 账号 / 非 `openai.com` 的自定义中转，Magpie 网关内核在转发时仍可能执行 `searchAsFunction` 等工具改写；由于 Magpie 的 `magpie.hooks` 明确禁止插件改动 `tools` / `tool_choice` / `model` / `stream`，这一部分需等待 Magpie 上游合入 #1571 的 provider 原生能力开关。

## 测试

```bash
npm test
```
