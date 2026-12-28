// Linux: one SDK session per process, not a simulation of the Pi Web worker pool.
import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { openSession } from "../tests/session.ts";

async function worker(group: string, slot: number) {
  const show = group === "show";
  const { session, ui, errors, close } = await openSession({ enabled: group !== "base", baseline: true,
    config: JSON.stringify({ show }) });
  const model = "gpt-6.3-astra";
  const partial = {
    role: "assistant" as const, model, provider: "openai", api: "openai-responses",
    content: [], timestamp: 0, stopReason: "stop" as const,
    usage: { input: 0, output: 50 + slot, cacheRead: 0, cacheWrite: 0, totalTokens: 50 + slot,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  };
  const runner = session.extensionRunner;
  async function cycle() {
    await runner.emitBeforeProviderRequest({ model });
    for (let i = 0; i < 100; i++) {
      await runner.emit({ type: "message_update", message: partial, assistantMessageEvent: {
        type: i < 50 ? "text_delta" : "toolcall_delta", delta: "abc中文", contentIndex: i < 50 ? 0 : 1, partial,
      } });
    }
    await runner.emitMessageEnd({ type: "message_end", message: { ...partial, durationMs: 1000 } });
    assert.equal(ui.status, show ? `Ø ${50 + slot}.0 t/s` : "");
    assert.deepEqual(errors, []);
  }
  try {
    for (let i = 0; i < 25; i++) await cycle();
    let requests = 25;
    while (process.connected) {
      if (group !== "base") {
        await session.prompt("/pace stats");
        assert.ok(ui.notice.includes(`last ${Math.min(requests, 256)} of ${requests} requests`));
        assert.deepEqual(errors, []);
      }
      global.gc?.();
      const message = once(process, "message");
      process.send?.("ready");
      const [seconds] = await message;
      if (!seconds) break;
      for (let i = 0; i < seconds * 4; i++) {
        await cycle();
        requests++;
        await sleep(250);
      }
    }
  } finally {
    await close();
    if (process.connected) process.disconnect();
  }
}

function ready(child: ChildProcess) {
  return new Promise<void>((resolve, reject) => {
    const failed = () => reject(new Error(`Worker ${child.pid} exited before sampling`));
    child.once("exit", failed);
    child.once("message", () => {
      child.off("exit", failed);
      resolve();
    });
  });
}

async function measure(group: string, count: number, seconds: number) {
  const children: ChildProcess[] = [];
  function sample(label: string) {
    const pssKiB = children.map(child => {
      const match = /^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${child.pid}/smaps_rollup`, "utf8"));
      assert.ok(match);
      return Number(match[1]);
    });
    console.log(JSON.stringify({ group, label, pssKiB, totalKiB: pssKiB.reduce((a, b) => a + b, 0) }));
  }
  try {
    for (let i = 0; i < count; i++) {
      const child = fork(import.meta.filename, [group, String(i)], { execArgv: ["--expose-gc"] });
      children.push(child);
      await ready(child);
      if (!i) sample("one");
    }
    sample("start");
    for (let i = 1; i <= 2; i++) {
      await Promise.all(children.map(child => {
        const done = ready(child);
        child.send(seconds);
        return done;
      }));
      sample(`${i * seconds}s`);
    }
  } finally {
    await Promise.all(children.map(async child => {
      if (child.connected) {
        const exited = once(child, "exit");
        child.send(0);
        const [code] = await exited;
        assert.equal(code, 0);
      }
    }));
  }
}

if (process.send) {
  await worker(String(process.argv[2]), Number(process.argv[3]));
} else {
  const count = Number(process.argv[2] ?? 3);
  const seconds = Number(process.argv[3] ?? 30);
  assert.ok(Number.isSafeInteger(count) && count >= 2 && count <= 10);
  assert.ok(Number.isSafeInteger(seconds) && seconds >= 1);
  for (const group of ["base", "hide", "show"]) await measure(group, count, seconds);
}
