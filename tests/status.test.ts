import test from "node:test";
import assert from "node:assert/strict";
import { formatStatus } from "../index.ts";
import { Meter } from "../src/metrics.ts";

const theme = { fg: (token: string, value: string) => `<${token}>${value}` };

test("idle stays visible in every mode, waiting changes only the active dot", () => {
  assert.equal(formatStatus("standard"), "··· t/s");
  assert.equal(formatStatus("fast"), "⚡··· t/s");
  assert.equal(formatStatus("ultrafast"), "⚡⚡··· t/s");
  assert.equal(formatStatus("standard", undefined, theme), "<dim>··· <dim>t/s");
  const m = new Meter(0);
  const mono = { fg: (_: string, value: string) => value };
  const frames = ["<accent>·<dim>··", "<dim>·<accent>·<dim>·", "<dim>··<accent>·"];
  for (const [i, dots] of frames.entries()) {
    const label = formatStatus("fast", m.readingAt(0), theme, i);
    assert.equal(label, "<accent>⚡" + dots + " <dim>t/s");
    assert.equal(label.replace(/<\w+>/g, ""), "⚡··· t/s");
    const plain = ["•··", "·•·", "··•"][i] + " t/s";
    assert.equal(formatStatus("standard", m.readingAt(0), undefined, i), plain);
    assert.equal(formatStatus("standard", m.readingAt(0), mono, i), plain);
  }
});

test("estimate and final average have a single space before the digits", () => {
  const m = new Meter(0);
  m.delta("thinking_delta", "summary", 100);
  assert.equal(formatStatus("fast", m.readingAt(100)), "⚡•·· t/s");
  m.delta("text_delta", "first", 200);
  assert.equal(formatStatus("standard", m.readingAt(200)), "•·· t/s");
  m.delta("text_delta", "abcd", 700);
  assert.equal(formatStatus("fast", m.readingAt(700)), "⚡~ 2.2 t/s");
  assert.equal(formatStatus("standard", m.readingAt(700), theme), "<accent>~ <text>2.2 <dim>t/s");
  m.delta("toolcall_delta", "{}", 800);
  assert.equal(formatStatus("fast", m.readingAt(800)), "⚡•·· t/s");
  m.finish({ stopReason: "toolUse", usage: { output: 150 } }, 1000);
  assert.equal(formatStatus("standard", m.readingAt(1000)), "Ø 150.0 t/s");
  assert.equal(formatStatus("fast", m.readingAt(1000), theme), "<accent>⚡<dim>Ø <text>150.0 <dim>t/s");
});

test("intermediate usage is neither an estimate nor a final receipt", () => {
  const m = new Meter(0);
  m.delta("text_delta", "first", 500, true, 0, { id: "a", output: 10, at: 500 });
  m.delta("text_delta", "text", 1000, true, 0, { id: "a", output: 40, at: 1000 });
  assert.equal(formatStatus("standard", m.readingAt(1000)), "60.0 t/s");
  assert.equal(formatStatus("fast", m.readingAt(1000)), "⚡ 60.0 t/s");
  m.finish({ stopReason: "stop", usage: { output: 120 } }, 2000);
  assert.equal(formatStatus("standard", m.readingAt(2000)), "Ø 60.0 t/s");
});

test("failed and incomplete responses return to static dots", () => {
  for (const stopReason of ["stop", "aborted", "error"]) {
    const m = new Meter(0);
    m.delta("text_delta", "a", 100);
    m.delta("text_delta", "b", 600);
    m.finish({ stopReason }, 700);
    assert.equal(formatStatus("standard", m.readingAt(700)), "··· t/s");
    assert.equal(formatStatus("fast", m.readingAt(700)), "⚡··· t/s");
  }
});
