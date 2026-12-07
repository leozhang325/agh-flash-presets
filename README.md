# agh-flash-presets

精简预设社区插件（0.3.5）：把「提前压缩上下文 + 裁剪工具输出 + 少量强约束规则」固化成两个 agent 预设，
并把预设清单、逐条规则、运行时参数建议与内置 shell 以工具形式交给模型调用。

## 预设

| 预设 | id | 配置行 | 规则数 | 压缩 | 用途 |
|---|---|---|---:|---|---|
| 精简·PTC v3（lean-v3） | `flash-lean-ptc-v3` | `preset-flash-lean-ptc-v3` | 13 | 0.25 / 20000 | 默认；日常改代码与脚本 |
| 精简·PTC v3 balance | `flash-lean-ptc-v3-balance` | `preset-flash-lean-ptc-v3-balance` | 3 | 0.25 / 20000 | 需要更多发挥空间时 |

两个预设共用同一套压缩、裁剪与精简工具面，差别只在行为规则条数：

- **提前压缩**：`thresholdRatio` 0.25（默认档 0.8），上下文用到四分之一就把早期历史换成摘要，`retainTokens` 保留 20000。
- **输出裁剪**：单次工具输出超过 8192 字符时，只保留首 4096 / 尾 1024 字符，避免一次大输出挤掉整轮对话。
- **精简工具面**：停用 6 个低频插件（`tool-plugin-manager`、`tool-workflow`、`tool-ralph`、`workflow-ptc`、`tool-subagent-codex`、`tool-subagent-claude-code`），省掉固定 schema 开销。
- **行为规则**：鼓励低成本探路、批量调用、增量编辑、单次交付；`balance` 只保留范围与语言、不落密钥、两次失败换路三条。

## 工具

| 工具 | 作用 | 只读 | 破坏性 | 并发安全 | 开放世界 |
|---|---|:--:|:--:|:--:|:--:|
| `flash_presets_list` | 预设清单 | 是 | 否 | 是 | 否 |
| `flash_presets_describe` | 某个预设的逐条规则与参数 | 是 | 否 | 是 | 否 |
| `flash_presets_tune` | 按上下文与目标比例给出压缩 / 裁剪参数建议 | 是 | 否 | 是 | 否 |
| `fl_bash` | 用内置 shell 或系统 bash 执行一条命令 | 否 | 是 | 否 | 是 |

### flash_presets_describe

`preset` 接受预设 id 或别名：`flash-lean-ptc-v3`、`lean-v3`、`flash-lean-ptc-v3-balance`、`balance`。

### flash_presets_tune

可调输入：`contextWindowTokens`（默认 128000）、`targetRatio`（默认 0.25，范围 0.1–0.8）、
`retainTokens`（默认 20000）、`toolOutputThreshold`（默认 8192）。输出为可直接抄进预设的字段值与口径说明，纯计算，不落盘。

### fl_bash

- **Windows x64**：优先使用随包提供的内置 shell（`assets/fl-bash/flash-sh.exe`），无需外部终端环境。
- **其他平台**：回退到系统 `bash`。
- **两者都不可用**：返回一段说明文字（Windows 重新安装插件 / 其他平台安装 bash），不抛错、不阻塞对话。
- 参数：`command`（必填）、`timeoutMs`（默认 30000，上限 600000）、`cwd`（默认当前进程目录）。超时会终止子进程并回传已捕获输出。

## 安装与启用

1. 在插件页添加本包，确认 `agh-flash-presets` 一行已启用。
2. 插件只声明 `tools` 能力注入，不接管会话、不改宿主配置。
3. 装好后四个工具立即可调用；两个预设以数据形式随包提供，通过 `flash_presets_list` 查看。

## 兼容与限制

- `apiRange`: `^5.0.0`；`inject`: `tools`。
- 需要 Node.js `>= 22.15`（用到 `node:child_process`、`node:fs`、ESM 顶层 `import`）。
- 预设本身不提升模型的推理上限，省下的是上下文与工具输出的令牌开销；规则冲突时以仓库既有约定为准。

## 许可

MIT，见 [LICENSE](LICENSE)。
