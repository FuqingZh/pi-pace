import test from "node:test";
import assert from "node:assert/strict";
import { openSession } from "./session.ts";

// Synthetic Responses SSE drives Pi's actual API-key request builder and event loop.
function responseStream(model: string): Response {
  const item = { id: "msg_test", role: "assistant", status: "completed", type: "message",
    content: [{ type: "output_text", text: "hello" }] };
  const events = [
    { type: "response.created", response: { id: "resp_test", model } },
    { type: "response.output_item.added", output_index: 0, item: { ...item, content: [], status: "in_progress" } },
    { type: "response.content_part.added", output_index: 0, content_index: 0, part: { type: "output_text", text: "" } },
    { type: "response.output_text.delta", output_index: 0, content_index: 0, delta: "hello" },
    { type: "response.output_item.done", output_index: 0, item },
    { type: "response.completed", response: {
      id: "resp_test", model, service_tier: "default", status: "completed", output: [item],
      usage: { input_tokens: 12, output_tokens: 7, total_tokens: 19, output_tokens_details: { reasoning_tokens: 5 } },
    } },
  ];
  const sse = events.map(e => "event: " + e.type + "\ndata: " + JSON.stringify(e) + "\n\n");
  return new Response(sse.join(""), { headers: { "content-type": "text/event-stream" } });
}

test("real SDK: offline wire tier, UI, retries, model changes, reload", async t => {
  const sent: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    sent.push(body.service_tier);
    return responseStream(body.model);
  });
  const { session, ui, errors, runtime, close, initialModel: original } = await openSession();
  t.after(close);
  const commands = () => session.extensionRunner.getRegisteredCommands().map(c => c.name);
  assert.deepEqual(commands(), ["pace"]);
  const send = (arg: string) => session.prompt("/pace " + arg);
  const request = (fields = {}) => session.extensionRunner.emitBeforeProviderRequest({
    model: original.id, ...fields,
  });
  await send("fast");
  assert.equal(ui.status, "⚡··· t/s");
  await session.prompt("offline");
  assert.deepEqual(sent, ["fast"]);
  assert.match(ui.status, /^⚡Ø \d+\.\d t\/s$/);
  await send("");
  assert.match(ui.notice, /Injected: fast/);
  assert.match(ui.notice, /Reported service tier: default$/m);
  assert.doesNotMatch(ui.notice, /OAuth/);
  assert.match(ui.notice, /Output: 7 .*reasoning: 5/);
  assert.match(ui.notice, /First delta: \d+ ms/);

  await send("hide");
  assert.equal(ui.status, "");
  await session.prompt("second");
  assert.deepEqual(sent, ["fast", "fast"]);
  assert.equal(ui.status, "");
  await send("show");
  assert.match(ui.status, /^⚡Ø \d+\.\d t\/s$/);
  await request({ service_tier: "flex" });
  assert.equal(ui.status, "⚡•·· t/s");
  await send("");
  assert.match(ui.notice, /Existing tier preserved/);
  assert.match(ui.notice, /Reported service tier: unknown/);
  await send("ultrafast");
  assert.match(ui.notice, /mode unchanged/);
  await send("bad");
  assert.match(ui.notice, /standard, fast, ultrafast, show, hide/);

  const other = runtime.getModel("openai", "gpt-4.1");
  assert.ok(other);
  await session.setModel(other);
  assert.match(ui.notice, /reset to standard/);
  assert.equal(ui.status, "··· t/s");
  await send("ultrafast");
  assert.doesNotMatch(ui.notice, /use `\/pace fast`/);
  await session.setModel(original);
  assert.deepEqual(await request(), { model: original.id });
  await send("fast");
  const clears = ui.clears;
  await session.reload();
  assert.deepEqual(commands(), ["pace"]);
  assert.equal(ui.clears, clears + 1);
  assert.deepEqual(await request(), { model: original.id });
  assert.deepEqual(errors, []);
});

test("scan advances once per tick and stops across SDK lifecycle events", async t => {
  const { session, ui, errors, close, initialModel } = await openSession();
  t.after(close);
  t.mock.timers.enable({ apis: ["setInterval"] });
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const tick = (ms: number) => {
    now += ms;
    t.mock.timers.tick(ms);
  };
  const model = initialModel.id;
  const request = () => session.extensionRunner.emitBeforeProviderRequest({ model });
  const partial = {
    role: "assistant" as const, model, provider: "openai", api: "openai-responses",
    content: [], timestamp: Date.now(), stopReason: "stop" as const,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  };
  const delta = () => session.extensionRunner.emit({
    type: "message_update", message: partial,
    assistantMessageEvent: { type: "text_delta", delta: "abcd", contentIndex: 0, partial },
  });
  function assertStopped(expected: string) {
    const writes = ui.writes;
    tick(1200);
    assert.equal(ui.status, expected);
    assert.equal(ui.writes, writes);
  }

  assertStopped("··· t/s");
  ui.status = ""; // The client connected after session_start.
  await session.prompt("/pace show");
  assert.equal(ui.status, "··· t/s");
  await request();
  assert.equal(ui.status, "•·· t/s");
  for (const frame of ["·•· t/s", "··• t/s", "•·· t/s"]) {
    tick(300);
    assert.equal(ui.status, frame);
  }
  await request();
  const writes = ui.writes;
  tick(300);
  assert.equal(ui.writes, writes + 1);
  await session.prompt("/pace hide");
  assertStopped("");
  await session.prompt("/pace show");
  tick(300);
  assert.equal(ui.status, "·•· t/s");
  await delta();
  tick(500);
  await delta();
  assertStopped("~ 2.2 t/s");
  const completed = { ...partial, durationMs: 2000, usage: { ...partial.usage, output: 250 } };
  await session.extensionRunner.emitMessageEnd({ type: "message_end", message: completed });
  assertStopped("Ø 125.0 t/s");

  const raw = (type: string, id: string, service_tier?: string) => session.extensionRunner.emit({
    type: "provider_stream_event", provider: partial.provider, model, api: partial.api,
    data: { type, response: { id, service_tier } },
  });
  const end = (responseId: string) => {
    const message = { ...partial, responseId, durationMs: 1000, usage: { ...partial.usage, output: 42 } };
    return session.extensionRunner.emitMessageEnd({ type: "message_end", message });
  };
  await request();
  await raw("response.created", "old");
  await request();
  await end("old");
  assert.equal(ui.status, "•·· t/s");
  await raw("response.created", "new");
  const late = { ...partial, responseId: "old" };
  for (let i = 0; i < 2; i++) {
    await session.extensionRunner.emit({ type: "message_update", message: late,
      assistantMessageEvent: { type: "text_delta", partial: late, delta: "late", contentIndex: 0 } });
    tick(600);
  }
  assert.doesNotMatch(ui.status, /~/);
  await raw("response.completed", "new", "priority");
  await raw("response.completed", "old", "default");
  await end("new");
  assertStopped("Ø 42.0 t/s");
  await session.prompt("/pace");
  assert.match(ui.notice, /Reported service tier: priority/);
  for (const stopReason of ["aborted", "error"] as const) {
    await request();
    await session.extensionRunner.emitMessageEnd({ type: "message_end", message: { ...partial, stopReason } });
    assertStopped("··· t/s");
    await session.prompt("/pace");
    assert.ok(ui.notice.includes("Rate: [" + stopReason + "]"));
  }
  await request();
  await session.extensionRunner.emit({ type: "agent_end", messages: [] });
  assertStopped("··· t/s");
  await request();
  await session.reload();
  assertStopped("··· t/s");
  await request();
  await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
  assertStopped("");
  assert.deepEqual(errors, []);
});

test("ChatGPT OAuth asks for priority without claiming the provider granted it", async t => {
  const tiers: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    tiers.push(body.service_tier);
    return responseStream(body.model);
  });
  const { session, ui, errors, close } = await openSession({ oauth: true });
  t.after(close);
  await session.prompt("/pace fast");
  await session.prompt("mock OAuth request");
  await session.prompt("/pace");
  assert.deepEqual(tiers, ["priority"]);
  assert.match(ui.notice, /Reported service tier: default \(OAuth: Fast unverified\)/);
  assert.match(ui.status, /^⚡Ø /);
  await session.prompt("/pace standard");
  await session.prompt("/pace");
  assert.match(ui.notice, /OAuth: Fast unverified/);
  await session.prompt("mock standard request");
  await session.prompt("/pace");
  assert.deepEqual(tiers, ["priority", undefined]);
  assert.match(ui.notice, /Reported service tier: default$/m);
  assert.doesNotMatch(ui.notice, /Fast unverified/);
  assert.deepEqual(errors, []);
});

test("Claude raw speed belongs to the matched message and never changes SDK cost", async t => {
  const { session, runtime, ui, close, errors } = await openSession();
  t.after(close);
  await runtime.setRuntimeApiKey("anthropic", "offline");
  const model = runtime.getModel("anthropic", "claude-opus-5")!;
  await session.setModel(model);
  await session.prompt("/pace fast");
  const runner = session.extensionRunner;
  const emit = (data: unknown) => runner.emit({ type: "provider_stream_event", data,
    provider: model.provider, model: model.id, api: model.api });
  const request = () => runner.emitBeforeProviderRequest({ model: model.id });
  const start = (id: string, speed?: string) => emit({ type: "message_start", message: { id, usage: { speed } } });
  await request();
  await start("old", "standard");
  await session.prompt("/pace");
  assert.match(ui.notice, /Reported service tier: standard/);
  await request();
  await start("old", "standard");
  await start("new");
  await emit({ type: "message_delta", usage: { speed: "standard" } });
  await emit({ type: "message_delta", id: "old", usage: { speed: "standard" } });
  await session.prompt("/pace");
  assert.match(ui.notice, /Reported service tier: unknown/);
  await emit({ type: "message_delta", id: "new", usage: { speed: "fast" } });
  await start("old", "standard");
  await session.prompt("/pace");
  assert.match(ui.notice, /Reported service tier: fast/);
  const cost = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, total: 2 };
  const message = { role: "assistant" as const, content: [], provider: model.provider, model: model.id,
    api: model.api, responseId: "new", timestamp: 0, durationMs: 2000, stopReason: "stop" as const,
    usage: { input: 100, output: 80, cacheRead: 0, cacheWrite: 0, totalTokens: 180, cost } };
  await runner.emitMessageEnd({ type: "message_end", message });
  await runner.emitMessageEnd({ type: "message_end", message });
  assert.equal(cost.total, 2);
  await session.prompt("/pace");
  assert.match(ui.notice, /Input: 100 · Output: 80/);
  assert.match(ui.notice, /40\.0 t\/s/);
  await request();
  await start("third", "unexpected");
  await session.prompt("/pace");
  assert.match(ui.notice, /Reported service tier: unknown/);
  await emit({ type: "message_delta", usage: { speed: "standard" } });
  await session.prompt("/pace");
  assert.match(ui.notice, /Reported service tier: standard/);
  await session.reload();
  await session.prompt("/pace");
  assert.match(ui.notice, /No response measured yet/);
  assert.deepEqual(errors, []);
});

test("config loads per session, malformed options fail closed and standard is idempotent", async t => {
  const { session, ui, errors, close, initialModel } = await openSession({ config: '{"defaultMode":"fast","show":false}' });
  t.after(close);
  const model = initialModel.id;
  const request = () => session.extensionRunner.emitBeforeProviderRequest({ model });
  assert.deepEqual(await request(), { model, service_tier: "fast" });
  assert.equal(ui.status, "");
  await session.prompt("/pace standard");
  await session.prompt("/pace standard");
  assert.deepEqual(await request(), { model });
  const { writeFileSync } = await import("node:fs");
  const file = process.env.PI_CODING_AGENT_DIR + "/extensions/pace.json";
  for (const invalid of ["{", '{"defaultMode":"fast","show":0}', '{"defaultMode":"FAST"}']) {
    writeFileSync(file, invalid);
    await session.reload();
    assert.deepEqual(await request(), { model });
  }
  assert.deepEqual(errors, []);
});
