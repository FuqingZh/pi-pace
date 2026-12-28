import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { completions, parseAction } from "../src/commands.ts";
import { Meter } from "../src/metrics.ts";
import { priceReference } from "../src/prices.ts";
import { defaults, loadConfig, saveDefault } from "../src/settings.ts";
import { SessionStats } from "../src/stats.ts";
import { sandbox } from "./sandbox.ts";
import { openSession } from "./session.ts";

test("scope completion replaces the full prefix and rejects partial and excess arguments", () => {
  for (const action of ["standard", "fast", "ultrafast", "inherit"]) {
    const prefix = action + " default ";
    assert.deepEqual(completions(prefix)?.map(x => x.label), ["provider", "model"]);
    for (const scope of ["model", "provider"]) {
      assert.equal(completions(prefix + scope[0])?.[0]?.value, prefix + scope);
      assert.equal(completions(prefix + scope), null);
      assert.deepEqual(parseAction(prefix + scope), { action, persist: true, scope });
    }
  }
  for (const args of ["fast default m", "hide default provider", "inherit default", "show default model",
    "stats default", "fast default provider extra", "fast model"]) assert.equal(parseAction(args), undefined);
  assert.equal(completions("stats "), null);
  assert.equal(completions("hide default m"), null);
});

test("legacy settings are read-only and only a successful save migrates the original fields", async t => {
  const { session, ui, close } = await openSession();
  t.after(close);
  const dir = join(process.env.PI_CODING_AGENT_DIR!, "extensions");
  const legacy = join(dir, "speed.json");
  const current = join(dir, "pace.json");
  const old = '{"defaultMode":"fast","show":false,"providers":{"openai":"standard"}}';
  writeFileSync(legacy, old);
  await session.reload();
  assert.equal(ui.status, "");
  await session.prompt("/pace show");
  assert.equal(ui.status, "⚡··· t/s");
  assert.equal(existsSync(current), false);
  await session.prompt("/pace standard default model");
  assert.deepEqual(JSON.parse(readFileSync(current, "utf8")), {
    defaultMode: "fast", show: false, models: { "openai/gpt-6.3-astra": "standard" },
  });
  assert.equal(readFileSync(legacy, "utf8"), old);
  for (const bad of ["{", '{"providers":[]}', '{"models":{"x":"auto"}}', '{"providers":null}']) {
    writeFileSync(current, bad);
    await session.reload();
    assert.equal(ui.status, "··· t/s");
    await session.prompt("/pace fast default provider");
    assert.match(ui.notice, /invalid pace.json/);
    assert.equal(readFileSync(current, "utf8"), bad);
  }
});

test("scoped rules survive concurrent writes; an empty current file never revives legacy Fast", async t => {
  const { agentDir, cleanup } = sandbox();
  t.after(cleanup);
  const legacy = join(agentDir, "extensions", "speed.json");
  writeFileSync(legacy, "{");
  assert.match(await saveDefault(agentDir, { show: false }) ?? "", /invalid speed.json/);
  const file = join(agentDir, "extensions", "pace.json");
  assert.equal(existsSync(file), false);
  writeFileSync(legacy, '{"defaultMode":"fast"}');
  writeFileSync(file, "{}");
  const model = { provider: "openai", id: "gpt-6-astra" };
  assert.equal(defaults(loadConfig(agentDir)!, model).mode, "standard");
  const errors = await Promise.all([
    saveDefault(agentDir, { scope: "model", key: "openai/gpt-6-astra", mode: "ultrafast" }),
    saveDefault(agentDir, { scope: "model", key: "openai/gpt-6.3-astra", mode: "standard" }),
    saveDefault(agentDir, { scope: "provider", key: "openai", mode: "fast" }),
  ]);
  assert.deepEqual(errors, [undefined, undefined, undefined]);
  const config = loadConfig(agentDir)!;
  assert.equal(defaults(config, model).mode, "ultrafast");
  assert.equal(defaults(config, { ...model, id: "gpt-6.3-astra" }).mode, "standard");
  assert.equal(defaults(config, { ...model, id: "gpt-6.2-astra" }).mode, "fast");
  assert.equal(defaults(config, { ...model, provider: "anthropic" }).mode, "standard");
});

test("session > model > provider > global; inherit removes only one rule", async t => {
  const { session, runtime, ui, close, errors } = await openSession({ oauth: true });
  t.after(close);
  const original = session.model!;
  const other = runtime.getModel("openai", "gpt-6.2-astra")!;
  const run = (args: string) => session.prompt("/pace " + args);
  const config = () => loadConfig(process.env.PI_CODING_AGENT_DIR!);
  await run("fast default provider");
  await run("standard default model");
  await run("fast default");
  assert.equal(ui.status, "··· t/s");
  assert.match(ui.notice, /Current: standard.*model/);
  await run("standard default");
  await session.setModel(other);
  assert.equal(ui.status, "⚡··· t/s");
  await run("standard");
  await session.setModel(original);
  await session.setModel(other);
  assert.equal(ui.status, "··· t/s");
  await run("inherit");
  assert.equal(ui.status, "⚡··· t/s");
  await session.setModel(original);
  await session.reload();
  assert.equal(ui.status, "··· t/s");
  await run("ultrafast default model");
  assert.match(ui.notice, /unchanged/);
  assert.equal(config()?.models?.["openai/gpt-6.3-astra"], "standard");
  await run("inherit default model");
  assert.equal(ui.status, "⚡··· t/s");
  assert.match(ui.notice, /quota/);
  await run("inherit default provider");
  assert.equal(ui.status, "··· t/s");
  assert.deepEqual(config(), { defaultMode: "standard" });
  // A different client added a specific opt-out after this session started.
  await saveDefault(process.env.PI_CODING_AGENT_DIR!, { scope: "model", key: "openai/gpt-6.3-astra", mode: "standard" });
  await run("fast default provider");
  assert.equal(ui.status, "··· t/s");
  assert.match(ui.notice, /Current: standard.*model/);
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
  await request();
  await start("old", "standard");
  await start("new", "fast");
  await start("old", "standard");
  await session.prompt("/pace");
  assert.match(ui.notice, /Reported service tier: fast/);
  assert.match(ui.notice, /API price reference: 2×/);
  const cost = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, total: 2 };
  const message = { role: "assistant" as const, content: [], provider: model.provider, model: model.id,
    api: model.api, responseId: "new", timestamp: 0, durationMs: 2000, stopReason: "stop" as const,
    usage: { input: 100, output: 80, cacheRead: 0, cacheWrite: 0, totalTokens: 180, cost } };
  await runner.emitMessageEnd({ type: "message_end", message });
  await runner.emitMessageEnd({ type: "message_end", message });
  assert.equal(cost.total, 2);
  await session.prompt("/pace stats");
  assert.match(ui.notice, /last 2 of 2/);
  assert.match(ui.notice, /anthropic\/claude-opus-5 · fast \(1\/2\): 40.0 t\/s/);
  await request();
  await start("third", "unexpected");
  await session.prompt("/pace");
  assert.match(ui.notice, /Reported service tier: unknown/);
  await emit({ type: "message_delta", usage: { speed: "standard" } });
  await session.prompt("/pace");
  assert.match(ui.notice, /Reported service tier: standard/);
  await session.reload();
  await session.prompt("/pace stats");
  assert.match(ui.notice, /No requests/);
  assert.deepEqual(errors, []);
});

test("estimated text rate excludes each first chunk, tools, hidden reasoning and inter-block waits", () => {
  const m = new Meter(0);
  m.delta("thinking_delta", "private", 50);
  m.delta("text_delta", "first", 200);
  m.delta("text_delta", "a".repeat(50), 700);
  m.delta("toolcall_delta", "a".repeat(400), 1000);
  m.delta("toolcall_delta", "b".repeat(500), 2100);
  m.delta("text_delta", "new", 4000, true, 2);
  m.delta("text_delta", "b".repeat(50), 4500, true, 2);
  m.finish({ stopReason: "stop", usage: { output: 400, reasoning: 100 } }, 5000);
  assert.equal(m.textMs, 1000);
  assert.equal(m.textRate?.toFixed(1), "28.0");
  assert.equal(m.average, 80);
  for (const [duration, visible] of [[100, true], [700, false]] as const) {
    const short = new Meter(0);
    short.delta("text_delta", "first", 0);
    short.delta("text_delta", "more", duration, visible);
    short.finish({ stopReason: "stop", usage: { output: 45 } }, 1200);
    assert.equal(short.textRate, undefined);
  }
});

test("stats bound storage, group by mode, and exclude failures from percentiles", () => {
  const stats = new SessionStats();
  const add = (id: string, tokens: number, stopReason: string) => {
    const m = new Meter(0);
    m.delta("text_delta", "never retain this", tokens);
    m.finish({ stopReason, durationMs: 1000, usage: { output: tokens, reasoning: 1 } }, 1000);
    stats.add(id, tokens === 1 ? "standard" : "fast", m);
  };
  add("evicted", 1100, "stop");
  for (let i = 1; i <= 254; i++) add("current", i, "stop");
  add("other", 2000, "aborted");
  add("other", 2200, "error");
  const report = stats.report();
  assert.doesNotMatch(report, /evicted|never retain/);
  assert.match(report, /last 256 of 257/);
  assert.match(report, /Completed: 254 · aborted: 1 · errors: 1/);
  assert.match(report, /median 128 ms · P95 242 ms/);
  assert.match(report, /median 127.5 t\/s · peak 254.0 t\/s/);
  assert.match(report, /current · standard \(1\/1\): 1.0/);
  assert.match(report, /current · fast \(253\/253\): 128.0/);
});

test("price hints are reviewed API-only references, never inferred for subscriptions or missing tiers", () => {
  assert.equal(priceReference("gpt-6-astra", "ultrafast", false), 6);
  assert.equal(priceReference("gpt-6.2-astra", "ultrafast", false), undefined);
  assert.equal(priceReference("gpt-6.3-astra", "priority", true), undefined);
  assert.equal(priceReference("claude-opus-5", "anthropic-fast", true), undefined);
  assert.equal(priceReference("future", "fast", false), undefined);
});
