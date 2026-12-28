# <img src="https://raw.githubusercontent.com/FuqingZh/pi-pace/main/assets/pace.svg" width="42" height="42" alt=""> Pi Pace

[English](README.md)

**Set the pace. See the speed.**

在 Pi 原生底栏查看模型生成正文和工具参数的速度。用 `/pace` 选择处理档位，或用 `/pace stats` 对比本会话中不同模型和档位的表现。默认只测速，不请求加速。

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
| 固定版本 | `pi install npm:pi-pace@0.3.0` | `pi install git:github.com/FuqingZh/pi-pace@v0.3.0` |
| 临时试用 | `pi -e npm:pi-pace` | `pi -e git:github.com/FuqingZh/pi-pace` |
| 卸载 | `pi remove npm:pi-pace` | `pi remove git:github.com/FuqingZh/pi-pace` |

已有会话执行 `/reload`。Pi Web 使用同一 Agent 目录时，新建会话即可加载。初始读数未出现时执行 `/pace show`。卸载固定版本时，`pi remove` 后要带上安装时的版本号。

**从旧版升级：** 先用 `pi list` 找到原安装来源，执行 `pi remove` 加原来源（含版本号），再安装新版。0.3 起只注册 `/pace`，不再提供 `/speed`。npm 上的 `pi-speed` 是另一个项目，请勿按旧版压缩包内的 npm 说明安装。

## 命令

| 命令 | 作用 |
| --- | --- |
| `/pace` | 查看当前选择、默认值差异和最近一次请求的指标。 |
| `/pace fast` · `/pace ultrafast` | 临时请求加速，受模型和认证方式限制。 |
| `/pace standard` | 本会话不再注入档位，不清除其他来源的设置。 |
| `/pace show` · `/pace hide` | 显示或隐藏测速，不改变档位。 |
| `/pace inherit` | 取消临时档位，重新使用当前模型的默认值。 |
| `/pace stats` | 按模型和请求档位对比近期响应，不调用模型。 |

在档位或显示命令后加 `default` 可跨项目保存。只想给当前模型开启 Fast，用 `/pace fast default model`。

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

## 如何比较速度

- `/pace` 的正文时长只累加每段正文首块到末块之间的时间。正文速率用对应的可见增量估算，排除每段首块、工具参数和推理。样本不足 500 ms、正文未完整监测或响应未完成时显示 `n/a`。完整响应均速另见 `Ø`。
- `/pace stats` 只在内存中记录最近 256 次已结束或被替换的请求，重载即清空。不保存正文或工具参数。显示首次正文延迟中位数和 P95、有效均速的中位数和最高值，以及各组有效均速样本数/请求数。用量只汇总已收到的数据，推理不重复加总。被跳过的注入单独分组。这不是同一任务的受控测速。
- 部分直连 API Key 请求会显示参考倍率，来自 2026-12-28 的 [models.dev](https://models.dev/) 文本输入和输出单价。仅在两者倍率一致时列出，未计缓存、优惠和订阅额度。不改写 Pi 费用，也不代表实际账单。

## 保存默认值

优先级：**会话临时档位 > 具体模型 > Provider > 全局 > Standard**。每次显式保存档位或删除规则都会取消临时档位，按优先级重新选择。更具体的规则仍然有效；删除规则可能重新启用上层的付费档。

| 示例 | 作用 |
| --- | --- |
| `/pace standard default` | 全局默认使用 Standard。 |
| `/pace fast default provider` | 为当前 Provider 默认请求 Fast。 |
| `/pace standard default model` | 仅当前模型例外。 |
| `/pace inherit default model` | 删除模型规则，恢复继承。 |
| `/pace inherit default provider` | 删除 Provider 规则，保留模型规则。 |
| `/pace hide default` · `/pace show default` | 单独保存全局显示偏好。 |

三个档位都支持 `default`、`default provider` 和 `default model`。Pi CLI 输入 `/pace fast d` 或 `/pace fast default m` 后按 Tab 补全；Pi Web 可直接输入完整命令。临时档位跨模型保留，失去资格时回到 Standard；执行 `/pace inherit` 恢复默认策略。

默认文件为 `~/.pi/agent/extensions/pace.json`，自定义目录为 `$PI_CODING_AGENT_DIR/extensions/pace.json`。示例（会为符合条件的其他 OpenAI 模型开启 Fast）：

```json
{
  "defaultMode": "standard",
  "show": true,
  "providers": { "openai": "fast" },
  "models": { "openai/gpt-6.3-astra": "standard" }
}
```

只有新文件不存在时，才读取同目录旧版 `speed.json` 的 `defaultMode` 和 `show`。首次保存写入新文件，旧文件不动。要清空规则且避免重新启用旧设置，请将新文件内容设为 `{}`。同一 Agent 目录的会话在启动或 `/reload` 时加载默认值，不主动同步。保存失败不改变当前选择；损坏的配置和符号链接不会被覆盖。

## 开发

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run check:pack
node benchmarks/usage.ts
```

SDK 测试使用临时 Agent 目录、虚拟凭据和模拟响应。发布遵循 [SemVer](https://semver.org/lang/zh-CN/)，Git 标签以 `v` 开头（如 `v0.3.0`）。

工程文档（英文）：[维护和发布](https://github.com/FuqingZh/pi-pace/blob/main/docs/maintenance.md) · [档位回执与实测](https://github.com/FuqingZh/pi-pace/blob/main/docs/fast-mode.md) · [估算精度](https://github.com/FuqingZh/pi-pace/blob/main/docs/estimation.md) · [扩展开销](https://github.com/FuqingZh/pi-pace/blob/main/docs/benchmarks.md) · [设计决策](https://github.com/FuqingZh/pi-pace/tree/main/docs/adr)
