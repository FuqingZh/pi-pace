// Reload changed TS from a disposable copy. Check both the entry point and an imported module.
import assert from "node:assert/strict";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setImmediate as tick, setTimeout as sleep } from "node:timers/promises";
import { entry, sandbox } from "../tests/sandbox.ts";
import { openSession } from "../tests/session.ts";

const copy = sandbox();
const extensionPath = join(copy.cwd, "index.ts");
const metricsPath = join(copy.cwd, "src/metrics.ts");
const runs = Number(process.argv[2] ?? 100);
const variant = process.argv[3] ?? "unique";
const idleSeconds = Number(process.argv[4] ?? 0);

// Sample before forcing GC as well: released heap pages can remain resident for a while.
function sample() {
  const { heapUsed, heapTotal, rss, external } = process.memoryUsage();
  return { heapUsed, heapTotal, rss, external };
}

async function memory() {
  await tick();
  global.gc?.();
  await tick();
  global.gc?.();
  return sample();
}

try {
  assert.ok(global.gc && Number.isSafeInteger(runs) && runs > 0, "Use node --expose-gc benchmarks/reload.ts [runs] [unique|same|alternate|stub] [idleSeconds]");
  assert.ok(["unique", "same", "alternate", "stub"].includes(variant), "Unknown variant");
  assert.ok(Number.isSafeInteger(idleSeconds) && idleSeconds >= 0 && idleSeconds <= 3600);
  cpSync(join(dirname(entry), "src"), join(copy.cwd, "src"), { recursive: true });
  const source = readFileSync(entry, "utf8");
  const metrics = readFileSync(metricsPath, "utf8");
  function writeVersion(version: number) {
    if (variant === "stub") {
      writeFileSync(extensionPath, `export default function stub(pi: any) {
        pi.registerCommand("pace", {handler(_args, ctx) {ctx.ui.notify("Request ${version}:", "info");}});
      }`);
      return;
    }
    writeFileSync(extensionPath, source.replace("Last request:", `Request ${version}:`));
    writeFileSync(metricsPath, metrics.replace('return "wait";', `return "wait-${version}";`));
  }
  writeVersion(0);
  const { session, errors, ui, close, initialModel } = await openSession({ extensionPath });
  try {
    const times: number[] = [];
    const before = await memory();
    for (let i = 1; i <= runs; i++) {
      const version = variant === "same" ? 0 : variant === "alternate" ? i % 2 : i;
      writeVersion(version);
      const start = performance.now();
      await session.reload();
      times.push(performance.now() - start);
      const runner = session.extensionRunner;
      assert.deepEqual(runner.getRegisteredCommands().map(command => command.name), ["pace"]);
      if (variant !== "stub") {
        assert.equal(ui.clears, i);
        assert.equal(ui.status, "··· t/s");
        await runner.emitBeforeProviderRequest({ model: initialModel.id });
      }
      ui.notice = "";
      await session.prompt("/pace");
      assert.ok(ui.notice.includes(`Request ${version}:`), `Stale entry at reload ${i}`);
      if (variant !== "stub") assert.ok(ui.notice.includes(`[wait-${version}]`), `Stale metrics at reload ${i}`);
      assert.deepEqual(errors, []);
    }
    await session.extensionRunner.emit({ type: "agent_end", messages: [] });
    times.sort((a, b) => a - b);
    const percentile = (p: number) => times[Math.ceil(times.length * p) - 1];
    const after = await memory();
    const idle = [];
    for (let elapsed = 0; elapsed < idleSeconds;) {
      const step = Math.min(5, idleSeconds - elapsed);
      await sleep(step * 1000);
      elapsed += step;
      idle.push({ seconds: elapsed, ...sample() });
    }
    const rested = idleSeconds ? await memory() : undefined;
    console.log({ runs, variant, before, after, idle, rested, p50: percentile(0.5), p95: percentile(0.95), clears: ui.clears });
  } finally {
    await close();
  }
} finally {
  copy.cleanup();
}
