# pi-speed

[English](README.md)

在 Pi 原生底栏查看模型生成**正文和工具参数**的速度，用 `/speed` 临时切换处理档位，也可以保存为默认值。初始设置只测速，不请求加速。

```text
··· t/s           Standard
⚡··· t/s         Fast
⚡⚡··· t/s       Ultrafast
⚡~ 72.5 t/s
⚡Ø 66.1 t/s
```

## 安装

**两种来源选一种即可。** npm 安装最新发布版，GitHub 安装默认分支的代码。

| 操作 | [npm](https://www.npmjs.com/package/pi-speed) | [GitHub](https://github.com/FuqingZh/pi-speed) |
| --- | --- | --- |
| 安装 | `pi install npm:pi-speed` | `pi install git:github.com/FuqingZh/pi-speed` |
| 固定版本 | `pi install npm:pi-speed@0.2.0` | `pi install git:github.com/FuqingZh/pi-speed@v0.2.0` |
| 临时试用 | `pi -e npm:pi-speed` | `pi -e git:github.com/FuqingZh/pi-speed` |
| 卸载 | `pi remove npm:pi-speed` | `pi remove git:github.com/FuqingZh/pi-speed` |

已有 Pi 会话执行 `/reload`。Pi Web 使用相同的 Agent 目录时，新建会话即可加载，读数位于输入框下方。初始状态未出现时，执行 `/speed show`。

卸载固定版本时，请在 `pi remove` 后使用安装时的完整来源（含版本号）。本地开发可运行 `pi -e ./index.ts`。不要与占用 `/speed` 或同时改写档位的扩展混用。

## 命令

不加 `default` 只影响当前会话。例如，`/speed fast` 临时开启 Fast，`/speed fast default` 则立即开启 Fast，**并将它保存为跨项目的默认档位**，仅对符合条件的模型生效。

| 命令 | 作用 |
| --- | --- |
| `/speed` | 查看当前选择、最近请求、返回档位、首次增量与首次正文延迟、用量和速率。 |
| `/speed fast [default]` | 为符合条件的模型请求 Fast。 |
| `/speed ultrafast [default]` | 仅为支持的 OpenAI API Key 模型请求 Ultrafast。 |
| `/speed standard [default]` | 停止注入档位，保留其他来源的设置。 |
| `/speed hide [default]` · `/speed show [default]` | 隐藏或恢复测速显示，不改变档位。 |

**Fast 和 Ultrafast 可能增加费用或订阅额度消耗。** 切档从下一次请求生效，不改变推理强度。选择不支持的档位时保留原选择。如果当前加速档失去资格，扩展会重置到 Standard，不会改用另一付费档。

## 兼容性

- **Pi CLI / SDK：** 最低支持 1.11.0，实测 1.11.0 和 1.12.0。通过 npm 运行时需 Node.js 22.19.0 或更高版本。Pi 提供扩展 API，无额外运行时依赖、遥测、模型探测或分词器。
- **Pi Web：** 已在 0.26.0（内置 Pi SDK 1.12.0）中做浏览器测试。兼容性取决于内置 SDK，不取决于同机单独安装的 CLI。
- **测速：** 不设模型版本下限。实时估算需要流式正文或工具参数，最终均速需要有效的输出量和时长。
- **加速：** OpenAI Fast 最早列入 GPT-5.6 Sol，Ultrafast 最早列入 GPT-6 Astra；Anthropic Fast 从 Claude Opus 5 开始。**只匹配下列完整 ID**，不自动覆盖后续型号或别名。

| 提供方 | 档位 | 模型 ID |
| --- | --- | --- |
| OpenAI | Fast | `gpt-5.6-sol`, `gpt-6-astra`, `gpt-6-sol`, `gpt-6-luna`, `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6.2-astra`, `gpt-6.2-sol`, `gpt-6.3-astra` |
| OpenAI | Ultrafast | `gpt-6-astra`, `gpt-6.1-sol`, `gpt-6.2-astra`, `gpt-6.2-sol` |
| Anthropic | Fast | `claude-opus-5`, `claude-opus-5-5`, `claude-fable-5-2`, `claude-mythos-5-2` |

直连 OpenAI Responses 时，API Key 请求 `fast`，ChatGPT OAuth 请求 `priority`。旧版 `openai-codex` 只接受 OAuth。直连 Anthropic Messages 请求 `speed: fast`。实际可用性仍取决于账户。代理端点、模型不符、已有 `service_tier` 或 `speed`、实验性 persistent reasoning 等情况不改写请求。

在同一账户上用 ChatGPT OAuth 和 GPT-6.3 Astra 做了[八次交替测试](https://github.com/FuqingZh/pi-speed/blob/main/docs/fast-mode.md#live-comparison-gpt-63-astra)。按四组配对的中位数，Fast 生成相同正文的速度为 Standard 的 **1.43 倍**，完整响应耗时缩短 **20.8%**。八次回执均为 `default`。这是一次没有推理 token 的短文本复述测试，不能据此推断其他任务的提速或计费倍率。

## 如何读底栏

| 示例 | 含义 |
| --- | --- |
| `··· t/s` | 待机时静止；等待有效样本时每 300 ms 轮换一个高亮点。 |
| `⚡~ 72.5 t/s` | 已选择 Fast，依据当前正文或工具参数估算。 |
| `⚡⚡~ 72.5 t/s` | 已选择 Ultrafast，`~` 仍表示实时估算。 |
| `72.5 t/s` | 用可匹配且足够新的 Google GenerateContent 候选 token 计数差分计算。 |
| `⚡Ø 66.1 t/s` | 最近一次模型响应的平均速率，不是整个 Agent 任务的平均值。 |

数字仅为示例。一个闪电表示选择 Fast，两个表示 Ultrafast。**闪电不代表服务端已兑现加速。** `Injected` 是本扩展写入请求链的值，`Reported service tier` 是 OpenAI 终态事件的原始字段，缺失时为 `unknown`。暂未解析 Anthropic 的 `usage.speed`。ChatGPT OAuth 下请求 `priority` 却收到 `default (OAuth: Fast unverified)`，既不能证明降级，也不能证明加速。档位和速率都不能代替账单。

正文和工具参数分段测速，每段跳过首块，每隔至少 500 ms 随新增量采样并平滑。Codemode、Write、Edit、Bash 等工具的参数属于模型生成；工具执行、返回值和推理摘要不参与估算。一次发完的内容没有可测区间。计数过期或归属不清时退回估算。

`Ø` 使用最终输出量（可能含推理和工具参数）除以完整响应时长，包含首段等待。缺少 SDK 时长时用本地计时。错误、中止、待处理、延后返回或缺少有效最终用量时恢复静态三点。

## 保存默认值

档位和显示偏好分别保存。例如：

```text
/speed hide
/speed fast default
```

当前会话仍隐藏测速。以后新建的会话在模型符合条件时使用 Fast，显示偏好沿用原来的默认值。想默认隐藏测速，执行 `/speed hide default`；想取消默认加速，执行 `/speed standard default`。

- Pi CLI 输入 `/speed fast d` 后按 Tab 可补全 `default`。Pi Web 可直接输入完整命令。
- 共用同一 Agent 目录的会话在启动或 `/reload` 时读取默认值。其他已打开的会话不会自动切换。当前设置与已保存的设置不同时，`/speed` 会显示 `Default:` 一行。
- 当前模型不支持的档位不能保存。如果启动时不满足已保存档位的条件，当前会话会使用 Standard，不会抹掉默认值。

保存时会创建或更新 `~/.pi/agent/extensions/speed.json`，自定义目录为 `$PI_CODING_AGENT_DIR/extensions/speed.json`。也可以手动编辑。未设置的字段采用以下默认值：

```json
{
  "defaultMode": "standard",
  "show": true
}
```

保存失败时，当前设置保持不变。配置格式错误时请先修复再保存。如果 `speed.json` 是符号链接，请直接编辑目标文件，命令不会替换链接。

## 开发

```sh
npm ci --ignore-scripts
npm run check
npm test
node benchmarks/usage.ts
```

SDK 测试使用临时 Agent 目录、虚拟凭据和模拟响应。发布遵循 [SemVer](https://semver.org/lang/zh-CN/)，npm 版本与 Git 标签对应（`0.2.0` → `v0.2.0`）。

工程文档（英文）：[档位回执与实测](https://github.com/FuqingZh/pi-speed/blob/main/docs/fast-mode.md) · [估算精度](https://github.com/FuqingZh/pi-speed/blob/main/docs/estimation.md) · [扩展开销](https://github.com/FuqingZh/pi-speed/blob/main/docs/benchmarks.md) · [设计决策](https://github.com/FuqingZh/pi-speed/tree/main/docs/adr)
