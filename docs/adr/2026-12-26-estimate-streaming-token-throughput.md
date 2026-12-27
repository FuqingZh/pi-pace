# Match each throughput reading to its time interval

Accepted 2026-12-26

A model can generate a tool call in two seconds and then spend a minute waiting for the tool. Timing the whole turn would make the model appear slower when the tool slows down. Conversely, dividing all output tokens by just the visible text interval can make the model appear faster when it reasons longer.

Use two readings. The live reading describes one stream segment. The final average describes one model response. Neither tries to summarize a multi-request agent run.

## During generation

Count new text and generated tool arguments, including code sent to a tool. Exclude tool execution, results and reasoning summaries. Each new content block needs a fresh timing baseline. Its first chunk starts the clock; counting it would assign tokens generated before the clock started to the following interval. A one-chunk response has no live rate.

Use a provider count only when two fresh cumulative observations can be paired with the same response and a matching interval. Otherwise show a character estimate with `~`. Do not count deltas as tokens. The [adapter replays](../estimation.md#streaming-usage) show why reading the latest partial usage or adding successive cumulative counts can be wrong.

The [Jcode timing](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/crates/jcode-tui/src/tui/app/misc_ui.rs#L49-L90) and [tool boundaries](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/crates/jcode-tui/src/tui/app/remote/server_events.rs#L403-L447) informed this distinction. Its [correction tests](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/crates/jcode-tui/src/tui/app/tests/usage_snapshot_corrections.rs#L34-L71) illustrate why a later receipt cannot fill a gap in another request. We reviewed the source, not Jcode's runtime performance.

## At completion

Use the final output count once, including any reasoning already counted by the provider, over the full response duration. Prefer Pi's duration. If it is missing, use elapsed time from the request hook and identify the local clock in the details. The result (`Ø`) includes initial latency and may cover tokens the live meter never saw. It is not a correction to the last live estimate. Incomplete accounting is a reason to withhold the average, not to substitute estimated totals.

Each request hook starts a new sample. Retries below that hook may share a timing window. Filter conflicting response IDs, including the known ID of an unfinished response just replaced. The hook has no universal request ID: missing, reused or not-yet-bound IDs can still make late events ambiguous. Retaining a history of messages would not give those events an identity.

## Why a small estimator?

A tokenizer would add a vocabulary and maintenance cost without guaranteeing a match to the deployed model. A learned scale factor improved some homogeneous streams, but on [mixed inputs](../estimation.md) the average improvement was small and tail error increased. Hidden output can also corrupt calibration. Fixed weights need neither stored text nor past conversations.

A completion-only display like [pi-speedometer](https://github.com/cpepper96/pi-speedometer/blob/34442defb466cfd768790bb145550f49442ca5b4/extensions/pi-speedometer.ts) cannot show progress during a long tool call. A separate timeline like [pi-tps](https://github.com/summertime-wu/pi-tps/blob/0e1b4e2b274fb2170c980a6e87f9a4baebac4737/extensions/pi-tps.ts) uses more space than a phone footer allows. Our prototype waveform often looked full at steady rates after smoothing and peak normalization. A number and a waiting indicator work without a historical scale.

Revisit this choice when Pi supplies reliable in-stream counts, or when a candidate estimator improves both average and tail error across languages and tools using comparable labels. Require an attributable count and duration before adding a multi-request total.
