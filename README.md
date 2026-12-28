# <img src="https://raw.githubusercontent.com/FuqingZh/pi-pace/main/assets/pace.svg" width="42" height="42" alt=""> Pi Pace

[简体中文](README.zh-CN.md)

**Set the pace. See the speed.**

See how fast Pi generates text and tool arguments in its native footer. Choose a processing tier with `/pace` or compare models and tiers with `/pace stats`. By default, only the meter is on.

```text
··· t/s           Standard
⚡··· t/s         Fast
⚡⚡··· t/s       Ultrafast
⚡~ 72.5 t/s
⚡Ø 66.1 t/s
```

## Install

**Choose one source.** npm installs the latest release. GitHub tracks `main` unless you pin a tag.

| Action | [npm](https://www.npmjs.com/package/pi-pace) | [GitHub](https://github.com/FuqingZh/pi-pace) |
| --- | --- | --- |
| Install | `pi install npm:pi-pace` | `pi install git:github.com/FuqingZh/pi-pace` |
| Pin 0.3.0 | `pi install npm:pi-pace@0.3.0` | `pi install git:github.com/FuqingZh/pi-pace@v0.3.0` |
| Try once | `pi -e npm:pi-pace` | `pi -e git:github.com/FuqingZh/pi-pace` |
| Remove | `pi remove npm:pi-pace` | `pi remove git:github.com/FuqingZh/pi-pace` |

Run `/reload` in an existing session. In Pi Web, use the same agent directory and start a new session. If the initial reading is missing, run `/pace show`. To remove a pinned version, include the original version or tag in `pi remove`.

**Upgrading:** look up the old source with `pi list`, then run `pi remove` with that exact source (including any pin) before installing. Since 0.3 the only command is `/pace`, with no `/speed` alias. The npm package `pi-speed` is unrelated. Ignore the npm instructions in older archives.

## Commands

| Command | Effect |
| --- | --- |
| `/pace` | Show the selection, any difference from defaults and the last request. |
| `/pace fast` · `/pace ultrafast` | Temporarily request acceleration where eligible. |
| `/pace standard` | Stop injecting a tier without removing settings from other sources. |
| `/pace show` · `/pace hide` | Show or hide the meter without changing the tier. |
| `/pace inherit` | Drop the temporary tier and follow the current model's default. |
| `/pace stats` | Compare recent responses by model and requested mode without calling a model. |

Append `default` to a tier or display command to save it across projects. To save Fast for just this model, use `/pace fast default model`.

**Fast and Ultrafast can cost more or consume more subscription quota.** Changes apply to subsequent requests, not the one in flight. The extension never lowers reasoning effort. An unsupported selection leaves the previous mode in place. If that mode becomes ineligible, Pi Pace returns to Standard instead of choosing another paid tier.

## Compatibility

- **Pi CLI / SDK:** supported baseline 1.11.0, tested on 1.11.0 and 1.12.0. **Node.js:** 22.19.0 or newer for npm-based hosts. Pi supplies the extension API. No additional runtime dependencies, telemetry, model probes or tokenizer.
- **Pi Web:** the original meter was browser-tested on 0.26.0. The new commands were tested through its embedded Pi SDK 1.12.0, not in the browser.
- **Meter:** no model version floor. Live estimates require streamed text or tool arguments. Final averages require usable output counts and timing.
- **Tier selection:** the earliest listed OpenAI models are GPT-5.6 Sol for Fast and GPT-6 Astra for Ultrafast. Anthropic Fast starts at Claude Opus 5. **Only these exact IDs match**, not every later release or alias.

| Provider | Mode | Model IDs |
| --- | --- | --- |
| OpenAI | Fast | `gpt-5.6-sol`, `gpt-6-astra`, `gpt-6-sol`, `gpt-6-luna`, `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6.2-astra`, `gpt-6.2-sol`, `gpt-6.3-astra` |
| OpenAI | Ultrafast | `gpt-6-astra`, `gpt-6.1-sol`, `gpt-6.2-astra`, `gpt-6.2-sol` |
| Anthropic | Fast | `claude-opus-5`, `claude-opus-5-5`, `claude-fable-5-2`, `claude-mythos-5-2` |

Direct OpenAI Responses uses `fast` for API keys and `priority` for ChatGPT OAuth. Legacy `openai-codex` requires OAuth. Direct Anthropic Messages uses `speed: fast`. Account eligibility still applies. Proxy endpoints, model mismatches, existing `service_tier` or `speed` fields and experimental persistent reasoning are not overridden.

In [eight matched requests](https://github.com/FuqingZh/pi-pace/blob/main/docs/fast-mode.md#live-comparison-gpt-63-astra) on one GPT-6.3 Astra account with ChatGPT OAuth, Fast generated identical text **1.43× as fast** and cut total duration by **20.8%** (paired medians). All eight responses reported `default`. This short copying task had no reasoning tokens and does not predict other workloads or billing.

## Reading the meter

| Example | Meaning |
| --- | --- |
| `··· t/s` | Idle. While waiting for a sample, one dot lights up every 300 ms. |
| `⚡~ 72.5 t/s` | Fast selected. Estimated from streamed text or tool arguments. |
| `⚡⚡~ 72.5 t/s` | Ultrafast selected. The `~` still marks a live estimate. |
| `72.5 t/s` | Measured from fresh, matched Google GenerateContent candidate counts. |
| `⚡Ø 66.1 t/s` | Average for the last model response, not the whole agent run. |

Numbers are examples. Bolts show the selected tier, not fulfillment. `Injected` records what this extension added. `Reported service tier` reads the terminal OpenAI `response.service_tier` or streamed Anthropic `usage.speed`, otherwise `unknown`. A ChatGPT OAuth `priority` request followed by `default` proves neither a downgrade nor acceleration.

Live estimates skip the first chunk of each content block, sample at intervals of at least 500 ms and smooth the result. Code generated for Codemode, Write, Edit and Bash counts; tool execution, tool results and reasoning summaries do not. A single chunk has no measurable interval. Stale or ambiguous counts fall back to estimation.

`Ø` uses the final output count (which may include reasoning and tool arguments) divided by the whole response duration, including initial latency. Local elapsed time is used if Pi provides no duration. Errors, aborts, pending or deferred messages and missing final data return to static dots.

## Comparing speeds

- In `/pace`, text span sums first-to-last chunk intervals within each text block. Text rate estimates the matching deltas, excluding each first chunk, reasoning and tool arguments. It is `n/a` for less than 500 ms of text, incomplete sampling or unfinished responses. Compare it with the all-output average (`Ø`).
- `/pace stats` keeps the last 256 ended or superseded attempts in memory until reload, without content or tool arguments. It shows median and P95 first-text latency, median and peak response averages, and valid averages/requests per group. Usage totals include reported counts only; reasoning is not added twice. Skipped injections are grouped separately. Different workloads are not a controlled benchmark.
- Selected direct API-key requests show a text price reference from [models.dev](https://models.dev/) on 2026-12-28 when input and output ratios agree. This excludes cache prices, discounts and subscription quotas. It neither changes Pi's cost records nor predicts the bill.

## Saved defaults

Precedence: **temporary session tier > model > provider > global > Standard**. Saving a tier or deleting a rule clears the temporary tier and reapplies precedence. A more specific rule still wins. Removing a rule can expose a paid parent default.

| Example | Effect |
| --- | --- |
| `/pace standard default` | Set the global default to Standard. |
| `/pace fast default provider` | Request Fast by default for this provider. |
| `/pace standard default model` | Make an exception for just this model. |
| `/pace inherit default model` | Remove this model's rule. |
| `/pace inherit default provider` | Remove this provider's rule without deleting model rules. |
| `/pace hide default` · `/pace show default` | Save global visibility separately. |

All three tiers accept `default`, `default provider` or `default model`. In Pi CLI type `/pace fast d` or `/pace fast default m` and press Tab. In Pi Web type the full command. A temporary tier follows model changes until ineligible, then resets to Standard. Use `/pace inherit` to follow defaults again.

Settings live in `~/.pi/agent/extensions/pace.json` or `$PI_CODING_AGENT_DIR/extensions/pace.json`. Example (enables Fast for other eligible OpenAI models):

```json
{
  "defaultMode": "standard",
  "show": true,
  "providers": { "openai": "fast" },
  "models": { "openai/gpt-6.3-astra": "standard" }
}
```

Only when the new file is absent does Pi Pace read `defaultMode` and `show` from the old `speed.json` beside it. The first save creates the new file and leaves the old one untouched. Use `{}` rather than deleting the new file to reset without restoring legacy preferences. Sessions sharing an agent directory load defaults on start or `/reload`, not on live updates. Failed saves leave the selection unchanged. Invalid settings and symlinks are not overwritten.

## Development

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run check:pack
node benchmarks/usage.ts
```

The SDK tests use temporary agent directories, fake credentials and simulated streams. Releases use [SemVer](https://semver.org/) with Git tags such as `v0.3.0`.

[Maintenance and releases](https://github.com/FuqingZh/pi-pace/blob/main/docs/maintenance.md) · [Tier reports and live measurements](https://github.com/FuqingZh/pi-pace/blob/main/docs/fast-mode.md) · [Estimate accuracy](https://github.com/FuqingZh/pi-pace/blob/main/docs/estimation.md) · [Extension overhead](https://github.com/FuqingZh/pi-pace/blob/main/docs/benchmarks.md) · [Design decisions](https://github.com/FuqingZh/pi-pace/tree/main/docs/adr)
