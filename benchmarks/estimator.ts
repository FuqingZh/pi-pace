// Offline driver: the Python benchmark supplies reference-aligned text windows.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Meter, textUnits } from "../src/metrics.ts";

type Sample = { full: string; chunks: string[]; tokens: number };
let samples: Sample[];
try {
  samples = JSON.parse(readFileSync(0, "utf8"));
} catch (cause) {
  throw new Error("Expected a fixture batch from accuracy.py on stdin", { cause });
}
const estimates = samples.map(({ full, chunks }) => {
  const meter = new Meter(0);
  // Isolate the shared estimator; SDK tests cover text/tool transitions.
  const live: number[] = [];
  chunks.forEach((chunk, i) => {
    meter.delta("text_delta", chunk, 500 * i);
    if (i) {
      assert.ok(meter.live !== undefined);
      live.push(meter.live);
    }
  });
  return { units: textUnits(full), live };
});

// Exercise one response at a time. The receipt becomes available only after prediction.
const workload = samples.map(({ full, tokens }) => ({
  chunks: Array.from(full.matchAll(/[\s\S]{1,24}/gu), m => m[0]), tokens,
}));
let checksum = 0;
function run(adapt: boolean) {
  let factor = 1;
  for (const { chunks, tokens } of workload) {
    let units = 0;
    for (const chunk of chunks) {
      const value = textUnits(chunk);
      units += value;
      checksum += value * factor;
    }
    if (adapt) factor += 0.1 * (tokens / units - factor);
  }
}
for (let i = 0; i < 16; i++) run(i % 2 === 0);
const times = [[], []] as [number[], number[]];
const count = workload.reduce((n, w) => n + w.chunks.length, 0);
for (let i = 0; i < 21; i++) {
  for (const adapt of [i % 2 === 0, i % 2 !== 0]) {
    const start = performance.now();
    for (let repeat = 0; repeat < 10; repeat++) run(adapt);
    times[adapt ? 1 : 0].push((performance.now() - start) * 1000 / (10 * count));
  }
}
assert.ok(checksum > 0);
console.log(JSON.stringify({ estimates, count, us: times.map(t => t.sort((a, b) => a - b)[10]) }));
