import test from "node:test";
import assert from "node:assert/strict";
import { Meter, textUnits } from "../src/metrics.ts";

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

test("exclude initial burst; use elapsed interval and EMA, not event count", () => {
  const m = new Meter(10);
  m.delta("text_delta", "x".repeat(10000), 100);
  m.delta("text_delta", "abcd", 599);
  assert.equal(m.live, undefined);
  m.delta("text_delta", "abcd", 600);
  assert.equal(m.rateAt(600), "~4.5 t/s");
  m.delta("text_delta", "中文", 1600);
  assert.equal(m.rateAt(1600), "~3.4 t/s");
  assert.ok(textUnits("中文") > textUnits("ab"));
});

test("separate first delta, visible text and final all-output average", () => {
  const m = new Meter(100);
  m.delta("thinking_delta", "", 120);
  m.delta("thinking_delta", "summary", 900);
  m.delta("text_delta", "answer", 4100);
  m.delta("text_delta", "rest", 10100);
  assert.equal(m.firstDeltaMs, 800);
  assert.equal(m.firstTextMs, 4000);
  m.finish({ stopReason: "stop", durationMs: 10200, usage: { output: 1380, reasoning: 480 } }, 20000);
  assert.equal(m.rateAt(20000), "135.3 t/s");
  assert.equal(m.reasoning, 480);
  assert.equal(m.localDuration, false);
  m.delta("text_delta", "late", 22000);
  assert.equal(m.rateAt(22000), "135.3 t/s");
});

test("tool parameters use A without counting the first chunk, text or execution time", () => {
  const m = new Meter(0);
  m.delta("toolcall_delta", "x".repeat(1000), 100, true, 1);
  m.delta("toolcall_delta", "中文", 600, true, 1);
  assert.equal(m.rateAt(600), "~2.6 t/s");
  assert.equal(m.firstTextMs, undefined);
  m.delta("toolcall_delta", "next tool", 650, true, 2);
  assert.equal(m.rateAt(650), undefined);
  m.delta("toolcall_delta", "abcd", 1150, true, 2);
  assert.equal(m.rateAt(1150), "~2.2 t/s");
  m.delta("text_delta", "first", 1300);
  assert.equal(m.rateAt(1300), undefined);
  assert.equal(m.firstTextMs, 1300);
  m.finish({ stopReason: "toolUse", usage: { output: 5 }, durationMs: 2000 }, 6000);
  assert.equal(m.rateAt(6000), "2.5 t/s");
});

test("final usage wins, including a correction below the intermediate count", () => {
  const m = new Meter(0);
  m.delta("text_delta", "x", 500, true, 0, { id: "a", output: 80, at: 500 });
  m.finish({ stopReason: "toolUse", usage: { output: 5 } }, 1000);
  assert.equal(m.rateAt(1000), "5.0 t/s");
  assert.ok(m.localDuration);
});

test("a valid raw interval need not wait for a delayed first UI chunk", () => {
  const m = new Meter(0);
  m.delta("text_delta", "a", 800, true, 0, { id: "a", output: 10, at: 500 });
  assert.ok(m.delta("text_delta", "b", 1100, true, 0, { id: "a", output: 20, at: 1000 }));
  assert.equal(m.rateAt(1100), "20.0 t/s");
  assert.equal(m.rateAt(2000), "20.0 t/s");
  assert.equal(m.readingAt(2001), "waiting");
});

test("no estimate for reasoning, hidden display or a single tool chunk", () => {
  const m = new Meter(0);
  m.delta("thinking_delta", "hidden", 100);
  m.delta("toolcall_delta", "tool", 1000);
  assert.equal(m.firstTextMs, undefined);
  assert.equal(m.live, undefined);
  m.delta("text_delta", "text", 1500, false);
  m.delta("text_delta", "text", 2500, false);
  assert.equal(m.live, undefined);
  m.delta("text_delta", "back", 3000);
  m.delta("text_delta", "back", 3600);
  assert.ok(m.live);
  m.delta("toolcall_delta", "{}", 3800);
  assert.equal(m.live, undefined);
  m.finish({ stopReason: "toolUse", durationMs: 4000, usage: { output: 20 } }, 14000);
  assert.equal(m.rateAt(14000), "5.0 t/s");
});

test("only final response counts can become averages", () => {
  for (const stopReason of ["pending", "deferred", "unknown", "length"]) {
    const m = new Meter(0);
    m.delta("text_delta", "first", 100);
    m.delta("text_delta", "second", 600);
    m.finish({ stopReason, usage: { output: 80 } }, 1000);
    assert.ok(m.finished);
    assert.equal(m.output, stopReason === "length" ? 80 : undefined);
    assert.equal(m.rateAt(1000), stopReason === "length" ? "80.0 t/s" : undefined);
  }
});

test("don't invent throughput from absent receipts, invalid durations or failures", () => {
  for (const result of [
    { stopReason: "stop" }, { stopReason: "stop", durationMs: 0, usage: { output: 80 } },
    { stopReason: "stop", usage: { output: -7 } }, { stopReason: "aborted", usage: { output: 80 } },
    { stopReason: "error", usage: { output: 80 } },
  ]) {
    const m = new Meter(0);
    m.delta("text_delta", "x", 20, true, 0, { id: "a", output: 50, at: 20 });
    m.finish(result, 500);
    assert.equal(m.average, undefined);
  }
});
