# <img src="https://raw.githubusercontent.com/FuqingZh/pi-pace/main/assets/pace.svg" width="42" height="42" alt=""> Pi Pace

[English](README.md)

**Set the pace. See the speed.**

在 Pi 原生底栏查看正文和工具参数的生成速度。用 `/pace` 选择处理档位、查看最近一次请求。默认只测速，不请求加速。

```text
··· t/s           Standard
⚡··· t/s         Fast
⚡⚡··· t/s       Ultrafast
⚡~ 72.5 t/s
⚡Ø 66.1 t/s
```

## 安装

**两种来源选一种即可。** npm 安装最新发布版，GitHub 默认跟随 `main` 分支。

| 操作 | [npm](https://www.npmjs.com/package/pi-pace) | [GitHub](https://github.com/FuqingZh/pi-pace) |
| --- | --- | --- |
| 安装 | `pi install npm:pi-pace` | `pi install git:github.com/FuqingZh/pi-pace` |
| 固定版本 | `pi install npm:pi-pace@0.4.0` | `pi install git:github.com/FuqingZh/pi-pace@v0.4.0` |
| 临时试用 | `pi -e npm:pi-pace` | `pi -e git:github.com/FuqingZh/pi-pace` |
| 卸载 | `pi remove npm:pi-pace` | `pi remove git:github.com/FuqingZh/pi-pace` |

已有会话执行 `/reload`。Pi Web 使用同一 Agent 目录时，新建会话即可加载。初始读数未出现时执行 `/pace show`。卸载固定版本时，`pi remove` 后要带上安装时的版本号。

## 命令

| 命令 | 作用 |
| --- | --- |
| `/pace` | 查看当前选择、默认值差异和最近一次请求的指标。 |
| `/pace fast` · `/pace ultrafast` | 临时请求加速，受模型和认证方式限制。 |
| `/pace standard` | 本会话不再注入档位，不清除其他来源的设置。 |
| `/pace show` · `/pace hide` | 显示或隐藏测速，不改变档位。 |

默认只改变当前会话。在任一子命令后加 `default`，即可立即生效并跨项目保存。例如：

- `/pace standard default`：现在和以后都不请求加速。
- `/pace fast`：只在这次会话临时加速。
- `/pace hide default`：记住隐藏底栏测速的选择，不改变档位。

**Fast 和 Ultrafast 可能增加费用或订阅额度消耗。** 切档从下一次请求生效，不改变推理强度。选择不支持的档位时保留原选择。如果当前加速档失去资格，扩展会重置到 Standard，不会改用另一付费档。

## 兼容性

- **Pi CLI / SDK：** 最低支持 1.11.0，实测 1.11.0 和 1.12.0。通过 npm 运行时需 Node.js 22.19.0 或更高版本。Pi 提供扩展 API，无额外运行时依赖、遥测、模型探测或分词器。
- **Pi Web：** 原版底栏已在 0.26.0 中做过浏览器测试。新命令已通过其内置 Pi SDK 1.12.0 测试，尚未在浏览器中复测。
- **测速：** 不设模型版本下限。实时估算需要流式正文或工具参数，最终均速需要有效的输出量和时长。
- **加速：** OpenAI Fast 最早列入 GPT-5.6 Sol，Ultrafast 最早列入 GPT-6 Astra；Anthropic Fast 从 Claude Opus 5 开始。**只匹配下列完整 ID**，不自动覆盖后续型号或别名。

| 提供方 | 档位 | 模型 ID |
| --- | --- | --- |
| OpenAI | Fast | `gpt-5.6-sol`, `gpt-6-astra`, `gpt-6-sol`, `gpt-6-luna`, `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6.2-astra`, `gpt-6.2-sol`, `gpt-6.3-astra` |
| OpenAI | Ultrafast | `gpt-6-astra`, `gpt-6.1-sol`, `gpt-6.2-astra`, `gpt-6.2-sol` |
| Anthropic | Fast | `claude-opus-5`, `claude-opus-5-5`, `claude-fable-5-2`, `claude-mythos-5-2` |

直连 OpenAI Responses 时，API Key 请求 `fast`，ChatGPT OAuth 请求 `priority`。旧版 `openai-codex` 只接受 OAuth。直连 Anthropic Messages 请求 `speed: fast`。实际可用性仍取决于账户。代理端点、模型不符、已有 `service_tier` 或 `speed`、实验性 persistent reasoning 等情况不改写请求。

在同一账户上用 ChatGPT OAuth 和 GPT-6.3 Astra 做了[八次交替测试](https://github.com/FuqingZh/pi-pace/blob/main/docs/fast-mode.md#live-comparison-gpt-63-astra)。按四组配对的中位数，Fast 生成相同正文的速度为 Standard 的 **1.43 倍**，完整响应耗时缩短 **20.8%**。八次回执均为 `default`。这是一次没有推理 token 的短文本复述测试，不能据此推断其他任务的提速或计费倍率。

## 如何读底栏

| 示例 | 含义 |
| --- | --- |
| `··· t/s` | 待机时静止；等待有效样本时每 300 ms 轮换一个高亮点。 |
| `⚡~ 72.5 t/s` | 已选择 Fast，依据当前正文或工具参数估算。 |
| `⚡⚡~ 72.5 t/s` | 已选择 Ultrafast，`~` 仍表示实时估算。 |
| `72.5 t/s` | 用可匹配且足够新的 Google GenerateContent 候选 token 计数差分计算。 |
| `⚡Ø 66.1 t/s` | 最近一次模型响应的平均速率，不是整个 Agent 任务的平均值。 |

数字仅为示例。闪电表示选择的档位，不代表已兑现加速。`Injected` 记录扩展写入的字段，`Reported service tier` 读取 OpenAI 终态 `response.service_tier` 或 Anthropic 流中的 `usage.speed`，缺失时显示 `unknown`。ChatGPT OAuth 的 `priority` 请求收到 `default` 不能证明降级或加速。

正文和工具参数分段测速，每段跳过首块，每隔至少 500 ms 随新增量采样并平滑。Codemode、Write、Edit、Bash 等工具的参数属于模型生成；工具执行、返回值和推理摘要不参与估算。一次发完的内容没有可测区间。计数过期或归属不清时退回估算。

`Ø` 使用最终输出量（可能含推理和工具参数）除以完整响应时长，包含首段等待。缺少 SDK 时长时用本地计时。错误、中止、待处理、延后返回或缺少有效最终用量时恢复静态三点。

`/pace` 还会显示正文速率。它只累加各段正文首块到末块之间的时长，用对应的可见增量估算，排除每段首块、工具参数和推理。正文不足 500 ms、采样不完整或响应未完成时显示 `n/a`。

## 保存默认值

Pi CLI 输入 `/pace fast d` 后按 Tab 补全；Pi Web 可直接输入完整命令。档位和显示偏好分别保存。同一 Agent 目录的其他会话在启动或 `/reload` 时读取设置，不实时同步。切换模型会保留当前档位；一旦因不符合条件回到 Standard，切回原模型也不会自动恢复加速。

设置保存在 `~/.pi/agent/extensions/pace.json`，自定义目录为 `$PI_CODING_AGENT_DIR/extensions/pace.json`。只支持下面两个可选字段，示例即初始值：

```json
{
  "defaultMode": "standard",
  "show": true
}
```

`defaultMode` 可选 `standard`、`fast` 或 `ultrafast`。有未知字段或值不合法时，整份配置不生效，启动时使用 Standard 并显示测速。请修正文件，或将内容改为 `{}` 后执行 `/reload`。扩展不会覆盖无效配置或替换符号链接。保存失败不改变当前选择。

## 开发

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run check:pack
node benchmarks/usage.ts
```

SDK 测试使用临时 Agent 目录、虚拟凭据和模拟响应。发布遵循 [SemVer](https://semver.org/lang/zh-CN/)，Git 标签以 `v` 开头（如 `v0.4.0`）。

工程文档（英文）：[维护和发布](https://github.com/FuqingZh/pi-pace/blob/main/docs/maintenance.md) · [档位回执与实测](https://github.com/FuqingZh/pi-pace/blob/main/docs/fast-mode.md) · [估算精度](https://github.com/FuqingZh/pi-pace/blob/main/docs/estimation.md) · [扩展开销](https://github.com/FuqingZh/pi-pace/blob/main/docs/benchmarks.md) · [设计决策](https://github.com/FuqingZh/pi-pace/tree/main/docs/adr)
