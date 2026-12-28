import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { formatDiagnostic } from "../src/diagnostics.ts";
import { loadDefaults } from "../src/settings.ts";
import { sandbox } from "./sandbox.ts";
import { openSession } from "./session.ts";

test("diagnostics leave severity and color to Pi and escape controls in locations", () => {
  const message = "could not save settings";
  const location = "/tmp/my agent/pace.json.tmp";
  assert.equal(formatDiagnostic({ message }), message);
  assert.equal(formatDiagnostic({ message, location }), message + "\n  --> " + location);
  assert.equal(formatDiagnostic({ message, location, note: "lock may be stale", help: "check the lock" }),
    "could not save settings\n  --> /tmp/my agent/pace.json.tmp\n   |\n   = note: lock may be stale\n   = help: check the lock");
  assert.equal(formatDiagnostic({ message, location: "a\n\x1b[31m\u009b" }),
    message + "\n  --> a\\u000a\\u001b[31m\\u009b");
});

test("syntax and field errors never quote settings or unknown keys", t => {
  const box = sandbox();
  t.after(box.cleanup);
  const file = join(box.agentDir, "extensions", "pace.json");
  for (const [data, message] of [
    ['{"private": "sensitive",}', "invalid JSON"],
    ['{"private":"sensitive"}', "unknown configuration field"],
    ['{"show":"sensitive"}', "invalid value for `show`"],
    ['{"defaultMode":"sensitive"}', "invalid value for `defaultMode`"],
  ] as const) {
    writeFileSync(file, data);
    const error = loadDefaults(box.agentDir);
    assert.ok("message" in error);
    assert.equal(error.message, message);
    assert.ok(error.location?.startsWith(file));
    assert.doesNotMatch(formatDiagnostic(error), /private|sensitive/);
  }
});

test("Claude OAuth cannot opt into Fast but still receives usage reports", async t => {
  const { session, runtime, ui, errors, close } = await openSession({ oauth: true });
  t.after(close);
  const model = runtime.getModel("anthropic", "claude-opus-5")!;
  await session.setModel(model);
  await session.prompt("/pace fast default");
  assert.equal(ui.level, "warning");
  assert.match(ui.notice, /fast requires an Anthropic API key/);
  assert.equal(ui.status, "··· t/s");
  const runner = session.extensionRunner;
  const payload = { model: model.id };
  assert.deepEqual(await runner.emitBeforeProviderRequest(payload), payload);
  await runner.emit({ type: "provider_stream_event", provider: model.provider, api: model.api, model: model.id,
    data: { type: "message_start", message: { id: "first", usage: { speed: "standard" } } } });
  await session.prompt("/pace");
  assert.match(ui.notice, /Injected: none\nReported service tier: standard/);
  assert.deepEqual(errors, []);
});
