# What a Fast request tells you

On ChatGPT OAuth, `Injected: priority` and `Reported service tier: default` can both be correct. The first describes a request change. The second is what the provider returned. Neither tells you how much quota the request consumed.

The [tier decision](adr/2026-12-27-request-processing-tiers-conservatively.md) explains the safeguards. Check [model eligibility](../src/models.ts) and the [request policy](../src/processing.ts) for the current implementation. A later extension may change a payload after Pi Pace has recorded its injection.

[Anthropic's authentication guidance](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use) distinguishes subscription OAuth for native apps from API access for developers. Pi Pace requests Fast on direct Anthropic Messages only when Pi reports configured, non-OAuth authentication. It does not inspect credentials or infer eligibility from Claude Code's own Fast support. This is a request policy, not a claim that the server rejects every OAuth request.

## Which report is authoritative?

| Route | Fast request | What can be inferred |
| --- | --- | --- |
| OpenAI Responses, API key | `service_tier: fast` | The [public API guide](https://developers.openai.com/api/docs/guides/fast-mode) describes standard processing as `default` and accepts `fast` and `priority` on supported models. Preserve the actual spelling returned rather than assuming a single value across model generations. |
| OpenAI Responses, ChatGPT OAuth | `service_tier: priority` | [Third-party login](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) uses the public Responses endpoint. It does not establish that subscription reports have the same meaning as API-key reports. |
| Legacy OpenAI Codex, OAuth | `service_tier: priority` | An [OpenAI maintainer](https://github.com/openai/codex/issues/14204#issuecomment-4033184620) explained that a final `default` does not mean Codex ignored Fast. This statement concerns the Codex backend, not a guarantee for third-party login. |
| Anthropic Messages, API key | `speed: fast` with the Fast beta | [Anthropic](https://platform.claude.com/docs/en/build-with-claude/fast-mode) specifies a separate `usage.speed` field. Pi Pace reads `message_start.message.usage.speed` and an associated `message_delta.usage.speed` (`fast` or `standard`); a missing or unrecognized field alone leaves the report `unknown`. After a known retry, only a delta carrying the current ID can update the report. |

For Responses, inspect the raw terminal event. If the field is absent the extension reports `unknown`. Pi 1.12.0's [Codex cost handling](https://github.com/earendil-works/pi/blob/v1.12.0/packages/ai/src/api/openai-codex-responses.ts#L663-L671) and [shared response parser](https://github.com/earendil-works/pi/blob/v1.12.0/packages/ai/src/api/openai-responses-shared.ts#L694-L699) can use request-side information. SDK estimates cannot replace a provider report or the [applicable subscription terms](https://learn.chatgpt.com/docs/pricing#speed-multipliers).

Codex [maps Fast to priority](https://github.com/openai/codex/blob/b78f3a1653d39a37b975a8a8c1a0b9e7a6ff1b4e/codex-rs/protocol/src/config_types.rs#L541-L565). Its [model catalog](https://github.com/openai/codex/blob/b78f3a1653d39a37b975a8a8c1a0b9e7a6ff1b4e/codex-rs/models-manager/models.json) describes capabilities, not a speed guarantee. The [routing hint](https://github.com/openai/codex/pull/37345) is backend-specific; Pi Pace does not change endpoints or add that header.

## Live comparison: GPT-6.3 Astra

On 2026-12-27, all eight requests returned HTTP 200 and `service_tier: default`. **Fast finished the same text sooner in all four pairs.** The median paired generation speed ratio was **1.43×**. The median paired reduction in total duration was **20.8%**. First text arrived sooner in only two pairs.

This was one account, one short copying task and one time period. It tested neither tool use nor sustained reasoning. It does not establish a routing decision for any individual response, a price multiplier or a typical speedup on other workloads.

### Inputs and checks

- Linux, Node 26.15.1, pi-speed 0.1.0, Pi SDK 1.12.0, `openai/gpt-6.3-astra`, ChatGPT OAuth, High effort, streamed Responses at `https://api.openai.com/v1/responses`.
- Use Pi's `ModelRuntime.streamSimple()` with the extension's actual `/speed` command (`/pace` since 0.3.0) and request hook. Give each call only the fixed messages below, no history or tools. Disable prompt cache retention and retries. Space requests by one second. Run Standard, Fast, Fast, Standard twice. This is a fixed crossover order, not a randomized trial.
- Verify the serialized HTTP body before sending: Standard omits `service_tier`; Fast sends `priority`. Check the terminal event independently. All eight succeeded on the first attempt. No request bodies, account identifiers, response IDs or headers are included here.
- Every response matched the expected sequence after trimming: 639 characters across 319 text deltas, first delta three characters. Each reported 356 input, 0 cached, 323 output and 0 reasoning tokens despite High effort.

The system message was `Return exactly the text requested.` The user message was the following instruction, one newline, then the decimal integers 101 through 260 inclusive joined by single ASCII spaces:

```text
Copy the following line exactly, without quotes, Markdown, explanations or additional lines. Do not calculate anything.
```

### Measurements

First and last are client timestamps in milliseconds relative to starting the HTTP fetch. The text span is last minus first. SDK duration starts earlier and includes completion work. The last column uses the same formula as the final meter: `323000 / SDK ms`. It is not a text-only decode rate.

| Run | Mode | First ms | Last ms | Text span ms | SDK ms | Ø t/s |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | Standard | 2315 | 8436 | 6121 | 8544 | 37.8 |
| 2 | Fast | 2691 | 6934 | 4243 | 7011 | 46.1 |
| 3 | Fast | 2386 | 6645 | 4259 | 6719 | 48.1 |
| 4 | Standard | 2967 | 9073 | 6106 | 9148 | 35.3 |
| 5 | Standard | 2261 | 8372 | 6111 | 8430 | 38.3 |
| 6 | Fast | 2163 | 6452 | 4289 | 6519 | 49.5 |
| 7 | Fast | 2308 | 6636 | 4328 | 6680 | 48.4 |
| 8 | Standard | 2068 | 8166 | 6098 | 8236 | 39.2 |

| Median by mode | Standard | Fast |
| --- | ---: | ---: |
| First text | 2,288 ms | 2,347 ms |
| Text span | 6,108.5 ms | 4,274 ms |
| SDK duration | 8,487 ms | 6,699.5 ms |
| Overall throughput | 38.1 t/s | 48.2 t/s |

Pair consecutive rows (1–2, 3–4, 5–6, 7–8), always comparing Standard to Fast. With identical text and first chunks, the ratio of text spans measures relative speed without treating deltas as tokens. The four ratios `Standard span / Fast span` were 1.443, 1.434, 1.425, 1.409. For duration savings, take the median of `1 − Fast SDK ms / Standard SDK ms` across pairs, not the ratio of group medians.

### When to repeat

[Other Pi users](https://github.com/nijaru/pi-fast-mode/issues/1) have reported similar parameter behavior. [A separate OAuth comparison](https://github.com/james-6-23/codex2api/issues/494) observed higher throughput, while [another account](https://github.com/openai/codex/issues/65696) saw little improvement. These reports are not part of the sample above.

After an auth, model or adapter change, first run the [offline tests](../tests/extension.test.ts) and inspect the raw report. Repeat the live comparison only with permission to spend quota. Check for failed requests, retries, cache hits, unequal output and nonzero reasoning before comparing spans. If a provider adds a reliable execution signal, verify success, fallback and missing fields on that exact route before changing the UI.
