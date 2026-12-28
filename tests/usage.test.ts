import assert from "node:assert/strict";
import test from "node:test";
import { candidateSnapshot, UsageWindow } from "../src/usage.ts";
import { openSession } from "./session.ts";

function chunk(output: number, responseId = "one", finishReason?: string) {
  return {
    responseId,
    candidates: [{ finishReason, content: { parts: [{ text: "abcd" }] } }],
    usageMetadata: { candidatesTokenCount: output, thoughtsTokenCount: 80 },
  };
}

test("only an identified nonterminal single-candidate text chunk can supply usage", () => {
  assert.deepEqual(candidateSnapshot(chunk(3), 100), { id: "one", at: 100, output: 3 });
  const multi = chunk(3);
  multi.candidates.push(...multi.candidates);
  for (const invalid of [null, {}, multi, chunk(1, ""), chunk(1, "id", "STOP"),
    ...[0, -1, NaN, Infinity, 0.5, Number.MAX_SAFE_INTEGER + 1].map(n => chunk(n)),
    ...[{ text: "" }, { text: "think", thought: true }, { functionCall: {} }].map(part => ({
      ...chunk(4), candidates: [{ content: { parts: [part] } }],
    })),
  ]) assert.equal(candidateSnapshot(invalid, 100), undefined);
});

test("difference uses a real interval; duplicates cannot extend freshness or bridge a gap", () => {
  const window = new UsageWindow();
  const push = (at: number, output: number, id = "a") => window.observe({ at, output, id });
  push(1000, 10);
  push(1200, 20);
  push(1499, 20);
  assert.equal(window.at(1499), undefined);
  push(1500, 35);
  assert.equal(window.at(1500), 50);
  push(2300, 35);
  assert.equal(window.at(2501), undefined);
  push(2700, 45);
  assert.equal(window.at(2700), undefined);
  push(3200, 55);
  assert.equal(window.at(3200), 20);
  push(3300, 5);
  assert.equal(window.at(3300), undefined);
  push(3800, 25);
  assert.equal(window.at(3800), 40);
  push(4300, 35, "b");
  assert.equal(window.at(4300), undefined);
});

test("SDK: a stale initial count and terminal backfill cannot displace tool or text estimates", async t => {
  const { session, ui, runtime, close, errors, initialModel } = await openSession();
  t.after(close);
  let now = 0;
  t.mock.method(performance, "now", () => now);
  async function select(provider: string, id: string) {
    const model = runtime.getModel(provider, id);
    assert.ok(model);
    await runtime.setRuntimeApiKey(provider, "offline-fixture");
    await session.setModel(model);
    await session.extensionRunner.emitBeforeProviderRequest({ model: id });
  }
  let activeId = "one";
  async function delta(type: "text_delta" | "toolcall_delta", output: number, index = 0) {
    const model = session.model;
    assert.ok(model);
    const partial = {
      role: "assistant" as const, model: model.id, provider: model.provider, api: model.api,
      content: [], responseId: activeId, timestamp: 0, stopReason: "pending" as const,
      usage: { input: 0, output, cacheRead: 0, cacheWrite: 0, totalTokens: output,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    };
    await session.extensionRunner.emit({ type: "message_update", message: partial,
      assistantMessageEvent: { type, delta: "a".repeat(50), contentIndex: index, partial } });
  }
  await select("anthropic", "claude-opus-5");
  now = 1000;
  await delta("text_delta", 1);
  now += 500;
  await delta("text_delta", 1);
  assert.equal(ui.status, "~ 28.0 t/s");

  await select("openai", initialModel.id);
  await delta("toolcall_delta", 0);
  now += 500;
  await delta("toolcall_delta", 30);
  assert.equal(ui.status, "~ 28.0 t/s");
  now += 500;
  await delta("toolcall_delta", 80, 1);
  assert.equal(ui.status, "•·· t/s");
  await session.prompt("/pace hide");
  now += 500;
  await delta("toolcall_delta", 200, 1);
  assert.equal(ui.status, "");
  await session.prompt("/pace show");
  assert.equal(ui.status, "•·· t/s");

  const model = "gemini-2.5-flash";
  await select("google", model);
  async function google(output: number, responseId = activeId, finish?: string) {
    now += 500;
    await session.extensionRunner.emit({ type: "provider_stream_event", provider: "google",
      api: "google-generative-ai", model, data: chunk(output, responseId, finish) });
    await delta("text_delta", output + 80);
  }
  await google(15);
  await google(25);
  assert.equal(ui.status, "20.0 t/s");
  await google(25);
  await google(25);
  await google(25);
  assert.equal(ui.status, "~ 28.0 t/s");
  await google(4);
  await google(19);
  assert.equal(ui.status, "30.0 t/s");
  await google(100, "other");
  assert.equal(ui.status, "~ 28.0 t/s");
  await google(110);
  await google(115);
  assert.equal(ui.status, "10.0 t/s");
  await google(900, "one", "STOP");
  assert.equal(ui.status, "~ 28.0 t/s");
  await google(910);
  await session.extensionRunner.emitBeforeProviderRequest({ model });
  activeId = "two";
  const raw = (id: string, output: number) => session.extensionRunner.emit({
    type: "provider_stream_event", provider: "google", api: "google-generative-ai",
    model, data: chunk(output, id),
  });
  await raw("one", 915); // Superseded response, before the new ID is bound.
  await google(920);
  assert.equal(ui.status, "•·· t/s");
  await raw("foreign", 1000);
  await google(930);
  assert.equal(ui.status, "20.0 t/s");
  now += 500;
  await raw("two", 940);
  await raw("one", 999); // Must not evict a valid pending count.
  await delta("text_delta", 1020);
  assert.equal(ui.status, "20.0 t/s");
  // Two callbacks are queued before the next normalized delta. Neither
  // snapshot can be paired by responseId alone.
  await raw(activeId, 945);
  await google(950);
  await google(960);
  assert.equal(ui.status, "~ 28.0 t/s");
  await session.extensionRunner.emit({ type: "agent_end", messages: [] });
  assert.deepEqual(errors, []);
});
