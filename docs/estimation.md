# How accurate is the live estimate?

The `~` reading is approximate. In a mixed replay, its mean absolute percentage error was **18.23%** against one reference vocabulary and **19.87%** against another. Neither vocabulary is known to match a particular deployed model. These numbers do not measure billing accuracy, the final `Ø` average or Fast mode.

## The comparison

[The benchmark](../benchmarks/accuracy.py) uses 200 fixed excerpts, 20 in each of ten categories. It reads public translations, code and the pinned Pi SDK. Write, Edit and shell inputs use compact JSON. For Codemode the reference tokenizes the JavaScript, while the estimator sees Pi-style JSON wrapping and escapes. In this experiment arguments are replayed as separate text streams through the same meter; [extension tests](../tests/extension.test.ts) exercise the actual tool events.

- **A** is the shipping [character estimator](../src/metrics.ts): 0.28 per ASCII character, 0.65 per basic Han character and 0.8 otherwise.
- **C** multiplies A by a factor initially set to 1. After each response it applies `k += 0.1 × (reference total / estimated total − k)`. It cannot use the current answer to predict itself. **C_split** keeps a separate factor for text and tools. Both are offline comparisons only.
- Whole-sample error compares character totals to the full reference count. Live error compares smoothed rates over aligned windows. Each sample is tokenized once. The first chunk (about four tokens) starts the clock. Subsequent windows deliver about 24 tokens every 500 ms, extending a split UTF-8 character to its boundary. A short final window contributes no rate. Both series use exponential smoothing with weight 0.35 on the new rate.
- For each vocabulary the same samples are shuffled ten times (seeds 42–51). These are not 2,000 independent documents. Each valid window has equal weight, so longer documents contribute more. One pass contains 35,842 tokens / 1,368 windows for o200k_base and 36,447 / 1,388 for cl100k_base.

The tables report absolute percentage error, `100 × abs(estimate / reference − 1)`. Lower is better. P95 is an error percentile, not a confidence interval.

| Reference | Method | Whole mean | Live mean | Live median | Live P95 |
| --- | --- | ---: | ---: | ---: | ---: |
| o200k_base | A | 15.88% | 18.23% | 16.06% | 41.17% |
| o200k_base | C | 16.41% | 18.00% | 15.02% | 44.12% |
| o200k_base | C_split | 15.72% | 17.22% | 14.25% | 43.39% |
| cl100k_base | A | 17.44% | 19.87% | 17.72% | 42.60% |
| cl100k_base | C | 17.98% | 19.71% | 17.30% | 47.51% |
| cl100k_base | C_split | 17.64% | 19.36% | 16.88% | 46.81% |

| Input, o200k_base | A live mean | C live mean | C_split live mean |
| --- | ---: | ---: | ---: |
| Chinese | 23.60% | 19.96% | 22.65% |
| English | 18.12% | 24.59% | 19.76% |
| Chinese and code | 16.52% | 14.14% | 16.19% |
| Markdown | 23.06% | 31.52% | 25.38% |
| Write (TypeScript) | 15.28% | 12.43% | 11.69% |
| Write (Python) | 18.78% | 25.17% | 28.29% |
| Write (Rust) | 11.04% | 10.13% | 10.78% |
| Shell JSON | 26.98% | 22.54% | 20.72% |
| Edit JSON | 16.06% | 12.47% | 11.25% |
| Codemode | 17.78% | 13.96% | 13.04% |

Grouping similar requests reduced C's live mean error to 14.17% on o200k_base. Resetting every eight requests gave 18.07%; calibrating only every fourth request gave 18.05%. Inflating calibration totals by 50% to simulate unrelated output raised error to 49.41%. That last case is a stress input, not a measured reasoning fraction. The [measurement decision](adr/2026-12-26-estimate-streaming-token-throughput.md) explains why the extension keeps A.

The replay omits real network jitter, reasoning pauses, retries and tool execution. Recheck the corpus and window alignment when the estimator or tool serialization changes. Changing the pinned SDK can also change the corpus.

## Streaming usage

[The fixture](../benchmarks/usage.ts) feeds synthetic SSE through Pi's real `ModelRuntime.streamSimple()`. It compares raw callbacks, normalized partial messages and the final receipt. Pi SDK 1.11.0 and 1.12.0 passed the same assertions. The following are fixture observations or documented limitations, not promises about production event frequency.

| API | What the meter can rely on |
| --- | --- |
| [OpenAI Responses](https://developers.openai.com/api/reference/resources/responses/streaming-events) | Spaced deltas exposed output counts of 0, 0, 0, 0 before a final 30. Adding 5 to an in-progress frame made it visible to the raw callback but not to normalized deltas. With batched frames, the last partial already showed 30. A mutable partial can reflect the future terminal receipt. |
| [Codex Responses](https://github.com/earendil-works/pi/blob/v1.12.0/packages/ai/src/api/openai-codex-responses.ts) and [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) | Source and protocol review only. Codex shares terminal parsing. Chat Completions' `include_usage` can add a final usage chunk, not periodic counters. |
| [Anthropic Messages](https://platform.claude.com/docs/en/build-with-claude/streaming) | Both text deltas still showed the initial 1 before a final 21. Dividing the initial value by elapsed time once produced 1 t/s instead of the estimated 28 t/s. The [regression test](../tests/usage.test.ts) covers this case. |
| [Google GenerateContent](https://ai.google.dev/api/generate-content) | Candidate totals 3, 8, 14 plus two cumulative thought tokens yielded SDK totals 5, 10, 16. Only the raw candidate counts isolate the desired output here. This does not establish that every Google model emits usable snapshots. |

[Snapshot selection](../src/usage.ts) is restricted to GenerateContent and Vertex. A nonterminal frame must identify one candidate with one nonempty text part and no thought or function call. Match it to a normalized delta from the same API, provider, model and response. A response ID alone cannot disambiguate multiple pending frames.

For two increasing candidate counts 500–1,000 ms apart, use the difference divided by elapsed local receive time. Duplicates do not extend freshness. Regressions reset the baseline. Ambiguous or stale observations fall back to estimates on subsequent updates; there is no polling loop. Revalidate this pairing after changes to [Pi's adapters](https://github.com/earendil-works/pi/tree/v1.12.0/packages/ai/src/api) or [event forwarding](https://github.com/earendil-works/pi/blob/v1.12.0/packages/coding-agent/src/core/sdk.ts).

## Reproduction

From a development checkout run `npm ci --ignore-scripts`, then `node benchmarks/usage.ts` for the SDK replay. That needs no Python or vocabulary.

For the accuracy comparison, the following uses Python 3, uv, curl and a temporary environment. It downloads public inputs and two reference vocabularies, never user sessions or model credentials. Tested with Node 26.15.1, Python 3.13.5 and Pi SDK 1.11.0. The script rejects a changed corpus rather than silently comparing different inputs. None of these development tools or data files ships in the runtime package.

```sh
python3 - <<'PY'
from subprocess import run
from tempfile import TemporaryDirectory

with TemporaryDirectory() as folder:
    run(["sh", "-ec", r'''
d=$1
export UV_CACHE_DIR="$d/cache" TIKTOKEN_CACHE_DIR="$d/bpe" POLARS_MAX_THREADS=2
uv venv --python 3.13 "$d/.venv"
py="$d/.venv/bin/python"
uv pip install --python "$py" --only-binary=:all: tiktoken==0.12.0 polars==1.35.2
"$py" -c 'import tiktoken as t; [t.get_encoding(n) for n in ("o200k_base", "cl100k_base")]'
base=https://raw.githubusercontent.com
zh=$base/python/python-docs-zh-cn/c15f8db678b08afb8e0506b7ca2c18bec9348d8f/tutorial
curl -fsSL "$zh/introduction.po" -o "$d/zh.po"
curl -fsSL "$zh/controlflow.po" -o "$d/more.po"
curl -fsSL "$base/python/cpython/v3.13.5/Lib/textwrap.py" -o "$d/py.txt"
curl -fsSL "$base/rust-lang/rust/1.85.0/library/core/src/str/iter.rs" -o "$d/rust.txt"
curl -fsSL "$base/git/git/v2.48.1/git-submodule.sh" -o "$d/sh.txt"
"$py" benchmarks/accuracy.py "$d"
''', "accuracy", folder], check=True)
PY
```
