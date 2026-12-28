// All wire events and counts are synthetic. No tools are executed by this replay.
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { openSession } from "../tests/session.ts";
import { candidateSnapshot } from "../src/usage.ts";

const { runtime, close, initialModel } = await openSession({ enabled: false });

const originalFetch = globalThis.fetch;
type Frame = { type?: string; [key: string]: unknown };
async function replay(provider: string, id: string, frames: Frame[], burst = false) {
  const model = runtime.getModel(provider, id);
  assert.ok(model);
  const deltas: number[] = [];
  const raw: unknown[] = [];
  const seen: number[] = [];
  let tool = "";
  let final: number | undefined;
  // Pi 0.99.0's Google adapter only uses global fetch. Replays run serially in this process.
  globalThis.fetch = async () => {
    const body = frames.map(f => (f.type ? `event: ${f.type}\n` : "") + `data: ${JSON.stringify(f)}\n\n`);
    let i = 0;
    const paced = () => new ReadableStream<Uint8Array>({
      async pull(controller) {
        await tick();
        if (i === body.length) controller.close();
        else controller.enqueue(new TextEncoder().encode(body[i++]));
      },
    });
    return new Response(burst ? body.join("") : paced(), { headers: { "content-type": "text/event-stream" } });
  };
  const events = runtime.streamSimple(model, {
    messages: [{ role: "user", content: "replay", timestamp: 0 }],
  }, {
    apiKey: "offline-fixture", maxRetries: 0,
    onProviderStreamEvent: data => { raw.push(data); },
  });
  for await (const event of events) {
    if (event.type === "error") throw new Error(event.error.errorMessage);
    if (event.type === "done") final = event.message.usage.output;
    if (event.type === "toolcall_delta") tool += event.delta;
    if (event.type === "text_delta" || event.type === "toolcall_delta") {
      seen.push(raw.length);
      deltas.push(event.partial.usage.output);
    }
  }
  console.log({ provider, burst, raw: raw.length, seen, deltas, final, tool });
  assert.ok(raw.length && deltas.length);
  return { raw, seen, deltas, final, tool };
}

try {
  const model = initialModel.id;
  const item = { id: "msg_test", role: "assistant", type: "message", content: [] };
  const call = { id: "ctc_x", call_id: "call_x", name: "codemode", type: "custom_tool_call" };
  const input = 'const s = "sample";\nreturn s.length';
  const events: Frame[] = [
    { type: "response.created", response: { id: "resp_x", model, usage: null } },
    { type: "response.output_item.added", output_index: 0, item },
    { type: "response.content_part.added", output_index: 0, part: { type: "output_text", text: "" } },
    { type: "response.output_text.delta", output_index: 0, delta: "test" },
    { type: "response.output_item.done", output_index: 0, item },
    { type: "response.output_item.added", output_index: 1, item: { ...call, input: "" } },
    ...[input.slice(0, 15), input.slice(15)].map(delta => ({
      type: "response.custom_tool_call_input.delta", output_index: 1, delta,
    })),
    { type: "response.output_item.done", output_index: 1, item: { ...call, input } },
    { type: "response.completed", response: { id: "resp_x", model, status: "completed", output: [],
      usage: { input_tokens: 7, output_tokens: 30, total_tokens: 37, output_tokens_details: { reasoning_tokens: 9 } } } },
  ];
  const normal = await replay("openai", model, events);
  assert.ok(normal.deltas.every(n => n === 0));
  assert.equal(normal.final, 30);
  assert.equal(normal.tool, JSON.stringify({ input }));
  // A queued partial may already reference the terminal message's mutable usage.
  const burst = await replay("openai", model, events, true);
  assert.ok(burst.deltas.every((n, i) => n === 0 || (n === 30 && burst.seen[i] === events.length)));
  // Counterfactual: a proxy provides a count in an in-progress envelope.
  const progress = { type: "response.in_progress", response: { id: "resp_x", model, usage: { output_tokens: 5 } } };
  const extra = await replay("openai", model, events.toSpliced(4, 0, progress));
  assert.ok(extra.raw.some(data => JSON.stringify(data) === JSON.stringify(progress)));
  assert.deepEqual(extra.deltas, normal.deltas);

  const claude = "claude-opus-5";
  const anthropic = await replay("anthropic", claude, [
    { type: "message_start", message: { id: "msg_x", model: claude, usage: { input_tokens: 5, output_tokens: 1 } } },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    ...["hello", " world"].map(text => ({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } })),
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 21 } },
    { type: "message_stop" },
  ]);
  assert.deepEqual(anthropic.deltas, [1, 1]);
  assert.equal(anthropic.final, 21);
  assert.ok(anthropic.raw.every(frame => candidateSnapshot(frame, 0) === undefined));

  const google = await replay("google", "gemini-2.5-flash", [3, 8, 14].map((n, i) => ({
    responseId: "google-test", candidates: [{ content: { role: "model", parts: [{ text: "test" }] }, ...(i === 2 && { finishReason: "STOP" }) }],
    usageMetadata: { promptTokenCount: 5, candidatesTokenCount: n, thoughtsTokenCount: 2, totalTokenCount: n + 7 },
  })));
  assert.deepEqual(google.deltas, [5, 10, 16]);
  assert.equal(google.final, 16);
  assert.deepEqual(google.raw.map((frame, i) => candidateSnapshot(frame, i * 500)?.output), [3, 8, undefined]);
} finally {
  globalThis.fetch = originalFetch;
  await close();
}
