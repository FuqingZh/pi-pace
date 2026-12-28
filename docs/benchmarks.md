# What the extension costs

These measurements cover Pi CLI startup, synthetic streams, process memory and reloads. They do not measure a model. For the separate, live Standard/Fast comparison see [Fast mode](fast-mode.md). For errors in the `~` reading see [estimation](estimation.md).

The original measurements below predate the rename. For a 0.3.0 development check on 2026-12-28, `node benchmarks/sessions.ts 2 60` ran two isolated SDK 1.11.0 processes per group. At 120 seconds combined PSS was 229.5 MiB for the baseline, 252.0 MiB hidden and 250.1 MiB visible. The groups ran sequentially under variable host memory pressure. This short run exercises the bounded statistics window; it does not establish day-long memory stability. For a longer Linux run, dispatch the optional **Session soak** workflow or use `node benchmarks/sessions.ts 2 1800` for an hour per group. The probe checks that completed requests roll through the 256-entry window without accumulating older results.

The reference environment was Linux x86-64, 2 vCPUs, about 3.8 GiB RAM, Node 26.15.1 and pi-speed 0.1.0 (2026-12-27). Each comparison is a local sample, not a performance guarantee. Run `npm ci --ignore-scripts` in a checkout before using the scripts below. They use disposable sessions, not the operator's model account. The development SDK is pinned to 1.11.0; results marked 1.12.0 used a separate checkout with that SDK.

## Starting Pi CLI

```sh
npm run bench:cli -- 7 --baseline
npm run bench:cli -- 5
```

Use `PI_BIN` to select the CLI executable if `pi` is not on PATH. [The CLI probe](../benchmarks/cli.ts) starts a fresh offline RPC process per observation. It checks command registration, reports the first pair separately, then alternates launch order. Each difference is time with pi-speed minus time without it, within a pair.

| Pi CLI 1.12.0 | Pairs | Median change in module-load interval | Median change to RPC `get_commands` |
| --- | ---: | ---: | ---: |
| Two TypeScript marker extensions already enabled | 7 | +6.76 ms | −33.9 ms |
| No other extensions | 5 | Not instrumented | +178.5 ms |

The second comparison includes activating the first extension loader. In the first, two marker extensions bracket the additional load. Whole-process startup is noisy: the negative RPC difference does not establish a speedup. Neither result measures time until the terminal accepts input. That needs a [screen and input probe](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/scripts/bench_startup_visible_ready.py#L199-L247).

## Streaming and unchanged reloads

```sh
npm run bench -- --baseline --warm
```

[The SDK probe](../benchmarks/sdk.ts) runs each group in a new process with a no-op TypeScript listener. A separate process warms the Jiti file cache. After 10,000 warmup events it measures five batches of 50,000 `中ab.` text deltas, checks the final status against 250 output tokens over two seconds, then reloads unchanged source 100 times. The reload median excludes the first five. Heap values are bytes after explicit GC.

| SDK 1.11.0 | Median µs/event | Median reload | Heap before → after | Status clears |
| --- | ---: | ---: | ---: | ---: |
| Listener only | 6.20 | 1.26 ms | 40,162,000 → 40,988,768 | 0 |
| Meter hidden | 7.14 | 5.89 ms | 40,385,568 → 41,355,640 | 100 |
| Meter visible | 7.23 | 7.20 ms | 40,422,072 → 41,392,088 | 100 |

The visible meter added about 1.02 µs per event, using unrounded medians. Its heap difference from the listener was 0.25 MiB before reloads and 0.38 MiB after. The UI is a status sink: these times exclude terminal painting, browser layout and steady animation. Omit `--warm` to include compilation; omit `--baseline` as well to compare against a host without the control extension.

## Reloading edited source

An immediate RSS reading after a burst of edits substantially overstated what stayed resident in this test. Even with explicit GC, RSS for 100 unique edits on SDK 1.12.0 was 295.81 MiB immediately afterward and 148.64 MiB with the **same session still open** 35 seconds later.

```sh
node --expose-gc benchmarks/reload.ts 100 same
node --expose-gc benchmarks/reload.ts 100 stub
node --expose-gc benchmarks/reload.ts 100 alternate
node --expose-gc benchmarks/reload.ts 100 unique 35
node --expose-gc benchmarks/reload.ts 500 unique 35
```

[The reload probe](../benchmarks/reload.ts) edits a disposable copy. `same` rewrites identical content, `stub` changes a command-only extension, `alternate` switches between two versions, and `unique` creates a different version on every reload. Each iteration verifies one `/pace` command (`/speed` in the original benchmark) and its current entry marker. The full extension variants also check an imported module's marker and one status clear per reload.

Each row is a separate process. RSS and heap changes are in MiB. The probe requests GC before the run, immediately afterward and after the optional idle period. Between the last two it samples every five seconds **without** requesting GC. Dashes mean no idle period was requested.

| SDK | Reloads | Variant | Initial RSS | Immediate RSS | RSS at 35 s | Heap change: immediate / rested |
| --- | ---: | --- | ---: | ---: | ---: | ---: |
| 1.12.0 | 100 | same | 196.84 | 205.62 | — | +0.94 / — |
| 1.12.0 | 100 | stub | 166.07 | 213.95 | — | +2.58 / — |
| 1.12.0 | 100 | alternate | 194.18 | 311.45 | — | +4.41 / — |
| 1.12.0 | 100 | unique | 194.31 | 295.81 | 148.64 | +9.53 / +4.65 |
| 1.12.0 | 500 | unique | 207.93 | 338.91 | 164.50 | +9.79 / +5.54 |
| 1.11.0 | 100 | unique | 193.57 | 298.87 | 147.55 | +9.47 / +4.67 |

Both 100-edit runs with idle sampling released most of the extra RSS between 15 and 20 seconds. The 500-edit run did so between 5 and 10 seconds. All 500 version and cleanup checks passed; reload P50/P95 was 88.0/161.8 ms. Initial RSS also includes compiler startup, so a lower final RSS does not imply zero retained cost. These runs cannot establish a per-reload leak rate.

Three additional observations came from temporary instrumentation on SDK 1.12.0, not from the checked-in probe:

- With the full imports but a factory that returned after registering a dummy command, 100 edits still added 8.33 MiB of live heap and 86.74 MiB of immediate RSS. That control bypassed the meter, UI and event handlers; it differs from the small `stub` above.
- Weak references after 100 and 200 edits found only the current factory, session state, meter and timer among the tracked instances. After `agent_end` no tracked meter or timer remained.
- Comparing V8 snapshots after one and 100 edits, the largest new array was the backing table of Babel Traverse's `path` WeakMap (about 2 MiB). Table capacity is not a count of live keys. A JS heap snapshot cannot account for all resident memory.

These observations implicate compilation and delayed memory reclamation, not a specific proven leak. If the loader or Node version changes, rerun the controls and compare idle recovery before changing the [extension architecture](adr/2026-12-26-use-native-pi-extension-apis.md).

## Multiple sessions on Linux

```sh
node benchmarks/sessions.ts 3 30
```

[The session probe](../benchmarks/sessions.ts) starts one SDK process, then two more. Each has a control extension, 25 warmup responses and a distinct expected final count. Every cycle sends 50 synthetic text deltas, 50 tool argument deltas and a final message, then sleeps for 250 ms. Each timed phase contains 120 cycles. Times below count scheduled sleep, excluding work. After GC, the parent sums the children's proportional set sizes (PSS) from `/proc/<pid>/smaps_rollup`, excluding itself.

| SDK 1.11.0, KiB | One child | Three at start | Three at 30 s | Three at 60 s |
| --- | ---: | ---: | ---: | ---: |
| Listener only | 129470 | 382109 | 270004 | 309497 |
| Meter hidden | 169629 | 499040 | 277508 | 329711 |
| Meter visible | 173067 | 503430 | 291648 | 324319 |

At the last sample the visible group exceeded the control by `(324319 − 309497) / 3 / 1024 = 4.82 MiB` per process. The much larger initial difference matters for concurrent startup. PSS apportions shared pages; the [isolated process approach](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/scripts/bench_session_pss.py#L135-L150) avoids summing unrelated processes. This short run says little about long-lived Pi Web workers or the marginal cost of a session in a shared heap.

## Pi Web and package checks

Both Pi CLI versions (1.11.0 and 1.12.0) registered exactly one `speed` command from the locally installed release tarball. A separate Pi Web 0.26.0 instance with SDK 1.12.0 used a temporary agent directory, dummy credentials and a local Responses SSE fixture (ten text chunks about 200 ms apart). These browser checks were manual experiments, not part of `npm test`.

Chromium at 1280×800 and Android-style touch emulation at 390×780 and 320×780 showed waiting, estimated and final readings without horizontal overflow. A mixed Chinese/Latin draft survived streaming. Hide/show restored the status; on mobile the Send button submitted commands. Tier switching was checked without paid inference. After a client reconnects, check `/pace show` even if the meter was already visible. Repeat these checks after changes to the composer or Pi's status API. Emulation does not cover a physical Android keyboard, device fonts or every animation frame.
