# Fast：请求、回执与实际加速

2026-12-27 · Pi SDK 1.11.0 / 1.12.0，重点是 `openai/gpt-6.3-astra`。这里记录兼容性判断，不承诺账户资格、速度或计费。当前请求策略见 [processing.ts](../src/processing.ts)。

## 如何读一次请求

`Speed` 和闪电表示当前选择，切档只影响后续请求。`Injected` 是扩展当时写入请求链的参数，后续扩展仍能修改它。`Reported service tier` 只读 Responses 终态事件的原始 `response.service_tier`，不拿请求值、SDK 预估成本或速度补齐。字段缺失时显示 `unknown`。

GPT-6.3 Astra 通过 ChatGPT 登录时，可以同时看到 `Injected: priority` 和 `Reported service tier: default`。没有同条件对照，不能据此判定降级、加速或额度倍率。`/speed` 为这组 OAuth 读数加注 `Fast unverified`，保留原值；不让闪电变红或变绿。

| 路径 | 选择 Fast 时的请求 | 回执怎么读 |
| --- | --- | --- |
| `openai`，API Key | `service_tier: fast` | 按公开 API 文档，`default` 报告标准处理，`priority` 和 `fast` 均按原值展示。不要硬编码所有模型只能返回 `priority`。 |
| `openai`，Sign in with ChatGPT | `service_tier: priority` | 保留 `api.openai.com/v1/responses`。订阅模式下 `default` 不足以判定 Fast 是否生效。 |
| `openai-codex`，旧 OAuth | `service_tier: priority` | 同样保守解读。官方 Codex Backend 的路由提示头不是第三方登录的必要条件，不自行添加。 |
| `anthropic`，Messages | `speed: fast` | 官方另有 `usage.speed`。本版未验证不同流式事件的字段位置，不把它和 OpenAI 的 `service_tier` 混用。 |

`standard` 是停止注入，不是强制供应商按标准档执行。即使官方客户端在某些订阅上开放 Ultrafast，扩展仍只对允许列表中的直连 API Key 开放；不会在被拒后自动重试另一付费档。

## 证据及边界

- [公开 API Fast 指南](https://developers.openai.com/api/docs/guides/fast-mode) 说明 `fast` 与 `priority` 对受支持的模型等效、标准处理回报 `default`，并特别说明旧模型的返回拼写。[第三方 ChatGPT 登录文档](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) 要求走公开 Responses 端点，不改走 Codex Backend；它没有承诺订阅回执与 API Key 的档位语义相同。
- [Codex 的 Fast 映射](https://github.com/openai/codex/blob/b78f3a1653d39a37b975a8a8c1a0b9e7a6ff1b4e/codex-rs/protocol/src/config_types.rs#L541-L565) 和 [GPT-6.3 Astra 模型目录](https://github.com/openai/codex/blob/b78f3a1653d39a37b975a8a8c1a0b9e7a6ff1b4e/codex-rs/models-manager/models.json) 使用 `priority`。[路由提示头](https://github.com/openai/codex/pull/37345) 有明确的后端限制。模型目录能说明能力，不能证明某次请求获得加速。
- [OpenAI 开发者回复](https://github.com/openai/codex/issues/14204#issuecomment-4033184620) 明确指出，ChatGPT 认证的 Codex 由服务端路由，最终 `default` 不代表 Fast 被忽略。该回复针对 Codex，不是对 Pi 新登录接口的保证。
- 更接近 Pi 的证据：[Pi 0.99.2 同路径报告](https://github.com/nijaru/pi-fast-mode/issues/1) 称 `priority` 可用、`fast` 被拒，多个较早 GPT-6 模型提速但仍返回 `default`；[独立双端点测试](https://github.com/RunMintOn/pi-gpt-fast-mode) 只确认参数接受与回执。均非 GPT-6.3 Astra 的受控实验。
- [OAuth 交错对照](https://github.com/james-6-23/codex2api/issues/494) 中 8 次都报 `default`，GPT-5.6 Sol 的生成吞吐中位数为 60.79 和 95.87 t/s；[另一账户](https://github.com/openai/codex/issues/65696) 则报告几乎没有差异。[Jcode 作者的 Ultrafast 实验](https://github.com/openai/codex/issues/54952) 也观察到回执与吞吐分离。这些是社区自报，不可推算其他账户的倍率。
- Pi 1.12.0 [旧 Codex 适配器](https://github.com/earendil-works/pi/blob/v1.12.0/packages/ai/src/api/openai-codex-responses.ts#L663-L671) 在费用计算时可能用请求档位替代 `default`；[共享逻辑](https://github.com/earendil-works/pi/blob/v1.12.0/packages/ai/src/api/openai-responses-shared.ts#L694-L699) 也可能在缺少回执时回退。两者都不是账单。[订阅费率](https://learn.chatgpt.com/docs/pricing#speed-multipliers) 与速度倍率应分开核对。
- [Anthropic Fast 文档](https://platform.claude.com/docs/en/build-with-claude/fast-mode) 区分请求 `speed` 与响应 `usage.speed`。增加支持前应先用真实 SDK 和合成帧验证成功、回退、字段缺失与中止，不从请求反推。

## 何时重新判断

升级 Pi 适配器、切换登录路径或供应商新增明确的执行档位字段时，先复核原始事件和 [离线 SDK 测试](../tests/extension.test.ts)。只有获得可验证的逐请求信号，才考虑为底栏增加兑现状态。

若要验证个人体验，需另行同意使用账户额度。固定身份、模型、推理强度、提示与输出长度，使用独立等长上下文，禁用工具，交替运行 Standard / Fast / Fast / Standard 并重复。分开记录首段延迟、完整响应耗时、输出和推理量、缓存、重试及回执；比较配对结果与中位数。`Ø` 可比较端到端吞吐，不能用全部输出除以首段之后的时长来声称是纯正文速度。即使稳定提速也不能用来认定计费档位。
