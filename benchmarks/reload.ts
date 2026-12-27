// Reload changed TS from a disposable copy. Check both the entry point and an imported module.
import assert from "node:assert/strict";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setImmediate as tick } from "node:timers/promises";
import { entry, sandbox } from "../tests/sandbox.ts";
import { openSession } from "../tests/session.ts";

const copy = sandbox();
const extensionPath = join(copy.cwd, "index.ts");
const metricsPath = join(copy.cwd, "src/metrics.ts");
const runs = Number(process.argv[2] ?? 100);

async function memory() {
  await tick();
  global.gc?.();
  await tick();
  global.gc?.();
  const { heapUsed, rss } = process.memoryUsage();
  return { heapUsed, rss };
}

try {
  assert.ok(global.gc && Number.isSafeInteger(runs) && runs > 0, "Use node --expose-gc benchmarks/reload.ts [runs]");
  cpSync(join(dirname(entry), "src"), join(copy.cwd, "src"), { recursive: true });
  const source = readFileSync(entry, "utf8");
  const metrics = readFileSync(metricsPath, "utf8");
  writeFileSync(extensionPath, source);
  const { session, errors, ui, close } = await openSession({ extensionPath });
  try {
    const times: number[] = [];
    const before = await memory();
    for (let i = 1; i <= runs; i++) {
      writeFileSync(extensionPath, source.replace("Last request:", `Request ${i}:`));
      writeFileSync(metricsPath, metrics.replace('return "wait";', `return "wait-${i}";`));
      const start = performance.now();
      await session.reload();
      times.push(performance.now() - start);
      const runner = session.extensionRunner;
      assert.deepEqual(runner.getRegisteredCommands().map(command => command.name), ["speed"]);
      assert.equal(ui.clears, i);
      assert.equal(ui.status, "··· t/s");
      await runner.emitBeforeProviderRequest({ model: "gpt-6.3-astra" });
      await session.prompt("/speed");
      assert.ok(ui.notice.includes(`Request ${i}:`), `Stale entry at reload ${i}`);
      assert.ok(ui.notice.includes(`[wait-${i}]`), `Stale metrics at reload ${i}`);
      assert.deepEqual(errors, []);
    }
    await session.extensionRunner.emit({ type: "agent_end", messages: [] });
    times.sort((a, b) => a - b);
    const percentile = (p: number) => times[Math.ceil(times.length * p) - 1];
    console.log({ runs, before, after: await memory(), p50: percentile(0.5), p95: percentile(0.95), clears: ui.clears });
  } finally {
    await close();
  }
} finally {
  copy.cleanup();
}
