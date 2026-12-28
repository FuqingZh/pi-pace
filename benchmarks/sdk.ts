import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { setImmediate as tick } from "node:timers/promises";
import { openSession } from "../tests/session.ts";

async function memory() {
  await tick();
  global.gc?.();
  await tick();
  global.gc?.();
  const { heapUsed, rss, external } = process.memoryUsage();
  return { heapUsed, rss, external };
}

function median(values: number[]) {
  const sorted = values.toSorted((a,b) => a - b);
  const first = sorted[Math.floor((values.length - 1) / 2)] ?? 0;
  const last = sorted[Math.floor(values.length / 2)] ?? 0;
  return +((first + last) / 2).toFixed(3);
}

async function measure(group: string) {
  const enabled = group !== "base";
  const show = group === "show";
  const baseline = process.argv.includes("--baseline");
  const warm = process.argv.includes("--warm");
  const { session, ui, errors, close, initialModel } = await openSession({ enabled, config: JSON.stringify({ show }), baseline, warm });
  try {
    const model = initialModel.id;
    const partial = {
      role: "assistant" as const, model, provider: "openai", api: "openai-responses",
      content: [], timestamp: Date.now(), stopReason: "stop" as const,
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    };
    const delta = { type: "message_update" as const, message: partial,
      assistantMessageEvent: { type: "text_delta" as const, delta: "中ab.", contentIndex: 0, partial } };
    const message = { ...partial, durationMs: 2000, usage: { ...partial.usage, output: 250 } };
    async function stream(count: number) {
      const r = session.extensionRunner;
      assert.equal(r.getRegisteredCommands().filter(c => c.name === "pace").length, Number(enabled));
      await r.emitBeforeProviderRequest({ model });
      const start = performance.now();
      for (let i = 0; i < count; i++) await r.emit(delta);
      const ms = performance.now() - start;
      await r.emitMessageEnd({ type: "message_end", message });
      assert.equal(ui.status, show ? "Ø 125.0 t/s" : "");
      assert.deepEqual(errors, []);
      return ms;
    }
    const timings = [];
    const reloads = [];
    await stream(10000);
    for (let i = 0; i < 5; i++) timings.push(await stream(50000));
    const before = await memory();
    const clears = ui.clears;
    for (let i = 0; i < 100; i++) {
      const start = performance.now();
      await session.reload();
      reloads.push(performance.now() - start);
      await stream(10);
    }
    assert.equal(ui.clears - clears, enabled ? 100 : 0);
    const after = await memory();
    console.log(JSON.stringify({ group, baseline, warm, before, after, usPerEvent: median(timings) / 50,
      reloadMs: median(reloads.slice(5)), writes: ui.writes, clears: ui.clears }));
  } finally {
    await close();
  }
}

const group = process.argv.slice(2).find(arg => !arg.startsWith("--"));
if (group) {
  assert.ok(global.gc, "Run with --expose-gc");
  await measure(group);
} else {
  for (const name of ["base", "hide", "show"]) {
    const result = spawnSync(process.execPath, ["--expose-gc", import.meta.filename, name, ...process.argv.slice(2)],
      { stdio: "inherit", timeout: 90000 });
    assert.equal(result.status, 0);
  }
}
