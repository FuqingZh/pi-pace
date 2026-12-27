# pi-speed

[简体中文](README.zh-CN.md)

See how fast Pi generates text **and tool arguments** without replacing its footer. Use `/speed` to switch processing tiers for one session or save a default. By default, only the meter is on.

```text
··· t/s           Standard
⚡··· t/s         Fast
⚡⚡··· t/s       Ultrafast
⚡~ 72.5 t/s
⚡Ø 66.1 t/s
```

## Install

**Choose one source.** npm installs the latest release. GitHub installs the default branch.

| Action | [npm](https://www.npmjs.com/package/pi-speed) | [GitHub](https://github.com/FuqingZh/pi-speed) |
| --- | --- | --- |
| Install | `pi install npm:pi-speed` | `pi install git:github.com/FuqingZh/pi-speed` |
| Pin 0.2.0 | `pi install npm:pi-speed@0.2.0` | `pi install git:github.com/FuqingZh/pi-speed@v0.2.0` |
| Try once | `pi -e npm:pi-speed` | `pi -e git:github.com/FuqingZh/pi-speed` |
| Remove | `pi remove npm:pi-speed` | `pi remove git:github.com/FuqingZh/pi-speed` |

Run `/reload` in an existing Pi session. In Pi Web, use the same agent directory and start a new session. The status appears below the composer. If the initial status is missing, run `/speed show`.

To remove a pinned version, pass the exact source you installed, including the version, to `pi remove`. For a local checkout use `pi -e ./index.ts`. Disable other extensions that register `/speed` or modify the same tier.

## Commands

A command changes only this session unless you append `default`. For example, `/speed fast` is temporary. `/speed fast default` turns on Fast now **and** saves it for eligible sessions across projects.

| Command | Effect |
| --- | --- |
| `/speed` | Show the current selection, last request, reported tier, first delta and first text latency, usage and throughput. |
| `/speed fast [default]` | Request Fast on eligible models. |
| `/speed ultrafast [default]` | Request Ultrafast on eligible OpenAI API-key models only. |
| `/speed standard [default]` | Stop adding a tier. Leave other request settings intact. |
| `/speed hide [default]` · `/speed show [default]` | Hide or restore the meter without changing the tier. |

**Fast and Ultrafast can cost more or consume more subscription quota.** Changes apply to subsequent requests, not the one in flight. The extension never lowers reasoning effort. An unsupported selection leaves the previous mode in place. If that mode becomes ineligible, Pi Speed returns to Standard instead of choosing another paid tier.

## Compatibility

- **Pi CLI / SDK:** supported baseline 1.11.0, tested on 1.11.0 and 1.12.0. **Node.js:** 22.19.0 or newer for npm-based hosts. Pi supplies the extension API. No additional runtime dependencies, telemetry, model probes or tokenizer.
- **Pi Web:** browser-tested with 0.26.0 (Pi SDK 1.12.0). The embedded SDK matters, not the version of a separate CLI on the same machine.
- **Meter:** no model version floor. Live estimates require streamed text or tool arguments. Final averages require usable output counts and timing.
- **Tier selection:** the earliest listed OpenAI models are GPT-5.6 Sol for Fast and GPT-6 Astra for Ultrafast. Anthropic Fast starts at Claude Opus 5. **Only these exact IDs match**, not every later release or alias.

| Provider | Mode | Model IDs |
| --- | --- | --- |
| OpenAI | Fast | `gpt-5.6-sol`, `gpt-6-astra`, `gpt-6-sol`, `gpt-6-luna`, `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6.2-astra`, `gpt-6.2-sol`, `gpt-6.3-astra` |
| OpenAI | Ultrafast | `gpt-6-astra`, `gpt-6.1-sol`, `gpt-6.2-astra`, `gpt-6.2-sol` |
| Anthropic | Fast | `claude-opus-5`, `claude-opus-5-5`, `claude-fable-5-2`, `claude-mythos-5-2` |

Direct OpenAI Responses uses `fast` for API keys and `priority` for ChatGPT OAuth. Legacy `openai-codex` requires OAuth. Direct Anthropic Messages uses `speed: fast`. Account eligibility still applies. Proxy endpoints, model mismatches, existing `service_tier` or `speed` fields and experimental persistent reasoning are not overridden.

In [eight matched requests](https://github.com/FuqingZh/pi-speed/blob/main/docs/fast-mode.md#live-comparison-gpt-63-astra) on one GPT-6.3 Astra account with ChatGPT OAuth, Fast generated identical text **1.43× as fast** and cut total duration by **20.8%** (paired medians). All eight responses reported `default`. This short copying task had no reasoning tokens and does not predict other workloads or billing.

## Reading the meter

| Example | Meaning |
| --- | --- |
| `··· t/s` | Idle. While waiting for a sample, one dot lights up every 300 ms. |
| `⚡~ 72.5 t/s` | Fast selected. Estimated from streamed text or tool arguments. |
| `⚡⚡~ 72.5 t/s` | Ultrafast selected. The `~` still marks a live estimate. |
| `72.5 t/s` | Measured from fresh, matched Google GenerateContent candidate counts. |
| `⚡Ø 66.1 t/s` | Average for the last model response, not the whole agent run. |

The numbers are examples. One bolt means Fast is selected; two mean Ultrafast. **A bolt is not confirmation.** `Injected` records what this extension added. `Reported service tier` is the terminal OpenAI response field, or `unknown` if absent. Anthropic's `usage.speed` is not interpreted yet. With ChatGPT OAuth, `priority` followed by `default (OAuth: Fast unverified)` proves neither a downgrade nor acceleration. Neither the tier label nor throughput is a bill.

Live estimates skip the first chunk of each content block, sample at intervals of at least 500 ms and smooth the result. Code generated for Codemode, Write, Edit and Bash counts; tool execution, tool results and reasoning summaries do not. A single chunk has no measurable interval. Stale or ambiguous counts fall back to estimation.

`Ø` uses the final output count (which may include reasoning and tool arguments) divided by the whole response duration, including initial latency. Local elapsed time is used if Pi provides no duration. Errors, aborts, pending or deferred messages and missing final data return to static dots.

## Saved defaults

The tier and the display are independent. For example:

```text
/speed hide
/speed fast default
```

This session stays hidden. Future sessions start in Fast where eligible, with the previous display default. Use `/speed hide default` to save visibility separately, or `/speed standard default` to stop requesting acceleration by default.

- Pi CLI: type `/speed fast d` and press Tab to complete `default`. In Pi Web you can type the full command.
- Sessions sharing an agent directory read defaults on start or `/reload`. Other open sessions keep their settings. `/speed` shows a `Default:` line if the saved settings differ.
- An unsupported tier cannot be saved. If a saved tier is unavailable on startup, that session uses Standard without erasing the default.

Saving creates or updates `~/.pi/agent/extensions/speed.json` (or `$PI_CODING_AGENT_DIR/extensions/speed.json`). You can also edit it manually. Missing fields use these defaults:

```json
{
  "defaultMode": "standard",
  "show": true
}
```

If saving fails, the current setting stays unchanged. Fix invalid JSON before retrying. If `speed.json` is a symlink, edit its target directly; the command will not replace the link.

## Development

```sh
npm ci --ignore-scripts
npm run check
npm test
node benchmarks/usage.ts
```

The SDK tests use temporary agent directories, fake credentials and simulated streams. Releases use [SemVer](https://semver.org/) with matching npm versions and Git tags (`0.2.0` → `v0.2.0`).

[Tier reports and live measurements](https://github.com/FuqingZh/pi-speed/blob/main/docs/fast-mode.md) · [Estimate accuracy](https://github.com/FuqingZh/pi-speed/blob/main/docs/estimation.md) · [Extension overhead](https://github.com/FuqingZh/pi-speed/blob/main/docs/benchmarks.md) · [Design decisions](https://github.com/FuqingZh/pi-speed/tree/main/docs/adr)
