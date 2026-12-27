import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { sandbox, entry } from "../tests/sandbox.ts";

const binary = process.env.PI_BIN || "pi";
const box = sandbox();
const baseline = process.argv.includes("--baseline");
const startMarker = box.cwd + "/before.ts";
const endMarker = box.cwd + "/after.ts";
async function run(enabled: boolean) {
  const args = ["--offline", "--mode", "rpc", "--no-session", "--no-extensions", "--no-mcp",
    "--no-skills", "--no-context-files", "--no-prompt-templates", "--no-themes"];
  if (baseline) args.push("-e", startMarker);
  if (enabled) args.push("-e", entry);
  if (baseline) args.push("-e", endMarker);
  const start = performance.now();
  const child = spawn(binary, args, {
    cwd: box.cwd, env: box.env, stdio: ["pipe", "pipe", "inherit"], timeout: 20000,
  });
  const exit = once(child, "close");
  try {
    const lines = createInterface({ input: child.stdout });
    child.stdin.write('{"type":"get_commands","id":"probe"}\n');
    for await (const line of lines) {
      const reply = JSON.parse(line);
      if (reply.id !== "probe") continue;
      const ms = performance.now() - start;
      assert.ok(reply.success);
      const commands: { name: string; description: string }[] = reply.data.commands;
      assert.equal(commands.filter(c => c.name === "speed").length, Number(enabled));
      assert.ok(!commands.some(c => c.name === "fast"));
      let rssKiB: number | undefined;
      if (process.platform === "linux") {
        const status = readFileSync("/proc/" + child.pid + "/status", "utf8");
        rssKiB = Number(status.match(/VmRSS:\s+(\d+)/)?.[1]);
      }
      const marker = commands.find(c => c.name === "perfmarker");
      const loadMs = marker ? Number(marker.description) : undefined;
      if (baseline) assert.ok(loadMs !== undefined && Number.isFinite(loadMs) && loadMs >= 0);
      return { ms: +ms.toFixed(1), rssKiB, loadMs };
    }
    throw new Error("Pi did not reply to get_commands");
  } finally {
    child.stdin.end();
    const [code] = await exit;
    assert.equal(code, 0);
  }
}

try {
  if (baseline) {
    writeFileSync(startMarker, 'export default function begin(){process.env.SPEED_PROBE=String(performance.now())}');
    writeFileSync(endMarker, `export default function end(pi){
      const ms = performance.now() - Number(process.env.SPEED_PROBE);
      pi.registerCommand("perfmarker",{description:ms.toFixed(3),handler:async()=>{}});
    }`);
  }
  const runs = Number(process.argv.slice(2).find(arg => arg !== "--baseline") ?? 5);
  assert.ok(Number.isSafeInteger(runs) && runs > 0);
  console.log("First pair", { base: await run(false), speed: await run(true) });
  const pairs = [];
  for (let i = 0; i < runs; i++) {
    const a = await run(i % 2 === 1);
    const b = await run(i % 2 === 0);
    pairs.push(i % 2 === 0 ? { base: a, speed: b } : { base: b, speed: a });
  }
  console.log(JSON.stringify(pairs));
  const differences = pairs.map(p => p.speed.ms - p.base.ms).sort((a, b) => a - b);
  const low = differences[Math.floor((runs - 1) / 2)] ?? 0;
  const high = differences[Math.floor(runs / 2)] ?? 0;
  console.log("Paired median change, ms:", +((low + high) / 2).toFixed(1));
} finally {
  box.cleanup();
}
