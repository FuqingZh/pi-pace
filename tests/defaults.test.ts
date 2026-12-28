import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { saveDefault } from "../src/settings.ts";
import { sandbox } from "./sandbox.ts";
import { openSession } from "./session.ts";

test("Pi completes the full argument prefix without consuming Enter on exact matches", async t => {
  const { session, close } = await openSession();
  t.after(close);
  const complete = session.extensionRunner.getCommand("pace")?.getArgumentCompletions;
  assert.ok(complete);
  const names = ["standard", "fast", "ultrafast", "show", "hide"];
  assert.deepEqual((await complete(""))?.map(item => item.value), names);
  assert.deepEqual(await complete("hi"), [{ value: "hide", label: "hide", description: "Hide throughput" }]);
  for (const name of names) {
    assert.equal(await complete(name), null);
    assert.equal(await complete(name + " default"), null);
    for (const prefix of [name + " ", name + " d", name + "  def"]) {
      assert.deepEqual(await complete(prefix), [{ value: name + " default", label: "default",
        description: "Save as default for new sessions" }]);
    }
  }
  for (const invalid of ["unknown d", "fast x", "fast default d", "fast default ", "fast default m",
    "standard default p", "stats", "inherit ", "default", "constructor d"]) {
    assert.equal(await complete(invalid), null);
  }
});

test("saving a mode or visibility applies it now and persists only that field across reloads", async t => {
  const { session, ui, close, errors, initialModel } = await openSession({ oauth: true });
  t.after(close);
  const file = join(process.env.PI_CODING_AGENT_DIR!, "extensions", "pace.json");
  const saved = () => JSON.parse(readFileSync(file, "utf8"));
  const send = (args = "") => session.prompt(("/pace " + args).trim());
  await send("hide");
  await send("fast");
  assert.equal(existsSync(file), false);
  await send();
  assert.match(ui.notice, /^Default: standard · display on$/m);
  await send("fast default");
  assert.match(ui.notice, /across projects.*quota/);
  assert.deepEqual(saved(), { defaultMode: "fast" });
  assert.equal(ui.status, "");
  await session.reload();
  assert.equal(ui.status, "⚡··· t/s");
  await send();
  assert.doesNotMatch(ui.notice, /Default:/);
  await send("standard");
  await send("hide default");
  assert.equal(ui.status, "");
  assert.deepEqual(saved(), { defaultMode: "fast", show: false });
  await session.reload();
  await send("show default");
  assert.equal(ui.status, "⚡··· t/s");
  assert.deepEqual(saved(), { defaultMode: "fast", show: true });
  const model = initialModel.id;
  assert.deepEqual(await session.extensionRunner.emitBeforeProviderRequest({ model }), { model, service_tier: "priority" });
  await send("STANDARD  DEFAULT");
  assert.deepEqual(saved(), { defaultMode: "standard", show: true });
  assert.deepEqual(await session.extensionRunner.emitBeforeProviderRequest({ model }), { model });
  assert.deepEqual(errors, []);
});

test("Ultrafast requires an eligible route even when saving and survives an ineligible session", async t => {
  const { session, ui, runtime, close, errors } = await openSession();
  t.after(close);
  const path = join(process.env.PI_CODING_AGENT_DIR!, "extensions", "pace.json");
  const eligible = runtime.getModel("openai", "gpt-6-astra");
  const other = session.model;
  assert.ok(eligible && other);
  await session.setModel(eligible);
  await session.prompt("/pace ultrafast default");
  assert.equal(ui.status, "⚡⚡··· t/s");
  const model = eligible.id;
  assert.deepEqual(await session.extensionRunner.emitBeforeProviderRequest({ model }), { model, service_tier: "ultrafast" });
  await session.setModel(other);
  assert.equal(ui.status, "··· t/s");
  await session.setModel(eligible);
  assert.equal(ui.status, "··· t/s");
  await session.setModel(other);
  await session.reload();
  assert.equal(ui.status, "··· t/s");
  await session.prompt("/pace");
  assert.match(ui.notice, /^Default: ultrafast · display on$/m);
  assert.equal(JSON.parse(readFileSync(path, "utf8")).defaultMode, "ultrafast");
  await session.setModel(eligible);
  assert.equal(ui.status, "··· t/s");
  await session.reload();
  assert.equal(ui.status, "⚡⚡··· t/s");
  assert.deepEqual(errors, []);
});

test("bad arguments, unsupported tiers and failed saves change neither defaults nor session", async t => {
  const { session, ui, close, errors } = await openSession({ oauth: true });
  t.after(close);
  const file = join(process.env.PI_CODING_AGENT_DIR!, "extensions", "pace.json");
  for (const args of ["default fast", "fast def", "fast default extra", "hide default default", "show now", "unknown default",
    "inherit", "inherit default provider", "stats", "fast default model", "fast default provider"]) {
    await session.prompt("/pace " + args);
    assert.match(ui.notice, /^invalid arguments\n   = help: .*\/pace .*default/);
  }
  await session.prompt("/pace ultrafast default");
  assert.match(ui.notice, /mode unchanged/);
  assert.equal(ui.level, "warning");
  assert.match(ui.notice, /\n  --> openai\/gpt-.*\n   \|\n   = note: ultrafast requires/);
  assert.match(ui.notice, /= help: use `\/pace fast` instead/);
  assert.equal(existsSync(file), false);
  for (const invalid of ["{", "[]", "null", '{"defaultMode":"FAST"}', '{"show":0}']) {
    writeFileSync(file, invalid);
    for (const command of ["fast", "hide"]) {
      await session.prompt(`/pace ${command} default`);
      assert.match(ui.notice, /^invalid (JSON|configuration|value for)/);
      assert.ok(ui.notice.includes("  --> " + file));
      assert.equal(ui.level, "error");
      assert.equal(ui.status, "··· t/s");
      assert.equal(readFileSync(file, "utf8"), invalid);
      assert.equal(existsSync(file + ".tmp"), false);
    }
  }
  writeFileSync(file, "{}");
  writeFileSync(file + ".tmp", "another writer");
  await session.prompt("/pace fast default");
  assert.match(ui.notice, /busy/);
  assert.ok(ui.notice.includes("  --> " + file + ".tmp"));
  assert.doesNotMatch(ui.notice, /remove|stale/);
  utimesSync(file + ".tmp", 1, 1);
  await session.prompt("/pace fast default");
  assert.match(ui.notice, /= note: the lock file may be stale/);
  assert.match(ui.notice, /= help: only if no Pi session is saving settings, remove this lock file/);
  assert.equal(ui.status, "··· t/s");
  assert.equal(readFileSync(file + ".tmp", "utf8"), "another writer");
  assert.equal(readFileSync(file, "utf8"), "{}");
  assert.deepEqual(errors, []);
});

test("unknown fields reject the entire file, even when it contains a valid paid default", async t => {
  const { session, ui, close, errors, initialModel } = await openSession();
  t.after(close);
  const file = join(process.env.PI_CODING_AGENT_DIR!, "extensions", "pace.json");
  const model = initialModel.id;
  for (const field of ["providers", "models", "future", "__proto__"]) {
    const data = JSON.stringify({ defaultMode: "fast", show: false, [field]: { openai: "standard" } });
    writeFileSync(file, data);
    await session.reload();
    assert.equal(ui.status, "··· t/s");
    assert.equal(ui.level, "warning");
    assert.match(ui.notice, /unknown configuration field/);
    assert.match(ui.notice, /using standard with the meter enabled/);
    await session.prompt("/pace");
    assert.match(ui.notice, /Default: unavailable/);
    await session.prompt("/pace fast default");
    assert.match(ui.notice, /unknown configuration field/);
    assert.equal(ui.status, "··· t/s");
    assert.equal(readFileSync(file, "utf8"), data);
    assert.equal(existsSync(file + ".tmp"), false);
    assert.deepEqual(await session.extensionRunner.emitBeforeProviderRequest({ model }), { model });
  }
  assert.deepEqual(errors, []);
});

test("only pace.json supplies defaults; saving never imports other preferences", async t => {
  const { session, ui, close } = await openSession();
  t.after(close);
  const dir = join(process.env.PI_CODING_AGENT_DIR!, "extensions");
  const other = join(dir, "speed.json");
  const data = '{"defaultMode":"fast","show":false}';
  writeFileSync(other, data);
  await session.reload();
  assert.equal(ui.status, "··· t/s");
  assert.equal(existsSync(join(dir, "pace.json")), false);
  await session.prompt("/pace show default");
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "pace.json"), "utf8")), { show: true });
  assert.equal(readFileSync(other, "utf8"), data);
});

test("a missing startup model defers the saved tier only until the first decision", async t => {
  const { session, ui, runtime, close, errors, initialModel } = await openSession({ config: '{"defaultMode":"fast"}' });
  t.after(close);
  await assert.rejects(openSession(), /isolated process/);
  let current: typeof session.model;
  t.mock.getter(session, "model", () => current);
  const runner = session.extensionRunner;
  const request = () => runner.emitBeforeProviderRequest({ model: initialModel.id });
  const start = async () => {
    current = undefined;
    await runner.emit({ type: "session_start", reason: "startup" });
    assert.equal(ui.status, "··· t/s");
  };
  const select = (model: typeof initialModel) => {
    current = model;
    return runner.emit({ type: "model_select", model, previousModel: undefined, source: "set" });
  };
  await start();
  assert.deepEqual(await request(), { model: initialModel.id });
  await session.prompt("/pace hide");
  await session.prompt("/pace show");
  await select(initialModel);
  assert.equal(ui.status, "⚡··· t/s");
  assert.deepEqual(await request(), { model: initialModel.id, service_tier: "fast" });

  await start();
  current = initialModel; // Some hosts expose a model only when the request starts.
  assert.deepEqual(await request(), { model: initialModel.id, service_tier: "fast" });
  await start();
  await session.prompt("/pace standard");
  await select(initialModel);
  assert.deepEqual(await request(), { model: initialModel.id });
  await start();
  await select(runtime.getModel("openai", "gpt-4.1")!);
  assert.match(ui.notice, /reset to standard/);
  await select(initialModel);
  assert.deepEqual(await request(), { model: initialModel.id });
  assert.deepEqual(errors, []);
});

test("temporary choices survive eligible switches; Standard persists across models and reloads", async t => {
  const { session, ui, runtime, close, errors, initialModel: initial } = await openSession({ config: '{"defaultMode":"fast"}' });
  t.after(close);
  const other = runtime.getModel("openai", "gpt-6-astra");
  assert.ok(other);
  await session.prompt("/pace standard");
  await session.setModel(other);
  assert.equal(ui.status, "··· t/s");
  await session.reload();
  assert.equal(ui.status, "⚡··· t/s");
  await session.prompt("/pace standard default");
  await session.setModel(initial);
  assert.equal(ui.status, "··· t/s");
  await session.prompt("/pace fast");
  await session.setModel(other);
  assert.equal(ui.status, "⚡··· t/s");
  await session.reload();
  assert.equal(ui.status, "··· t/s");
  const model = other.id;
  assert.deepEqual(await session.extensionRunner.emitBeforeProviderRequest({ model }), { model });
  assert.deepEqual(errors, []);
});

test("saves merge the latest file without applying another session's choices", async t => {
  const { session, ui, close } = await openSession();
  t.after(close);
  const dir = process.env.PI_CODING_AGENT_DIR!;
  const file = join(dir, "extensions", "pace.json");
  writeFileSync(file, '{"show":false}');
  await session.prompt("/pace fast default");
  assert.equal(ui.status, "⚡··· t/s");
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { show: false, defaultMode: "fast" });
  await session.prompt("/pace");
  assert.match(ui.notice, /^Default: fast · display off$/m);
  assert.equal(await saveDefault(dir, { defaultMode: "standard" }), undefined);
  await session.prompt("/pace");
  assert.match(ui.notice, /^Pace: fast · display on\nDefault: standard · display off/m);
});

test("two simultaneous writers serialize creation and leave no staging file", async t => {
  const box = sandbox();
  t.after(box.cleanup);
  const dir = join(box.cwd, "new-agent");
  assert.deepEqual(await Promise.all([saveDefault(dir, { show: false }), saveDefault(dir, { defaultMode: "fast" })]),
    [undefined, undefined]);
  const file = join(dir, "extensions", "pace.json");
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { defaultMode: "fast", show: false });
  assert.deepEqual(readdirSync(join(dir, "extensions")), ["pace.json"]);
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o077, 0);
});

test("saving refuses a non-file destination without leaving a lock", async t => {
  const box = sandbox();
  t.after(box.cleanup);
  const file = join(box.agentDir, "extensions", "pace.json");
  mkdirSync(file);
  assert.match((await saveDefault(box.agentDir, { show: false }))?.message ?? "", /regular file/);
  assert.equal(statSync(file).isDirectory(), true);
  assert.equal(existsSync(file + ".tmp"), false);
});

test("saving does not replace a dotfiles symlink", async t => {
  if (process.platform === "win32" || process.permission?.has("fs.write") === false) {
    return t.skip("Creating a symlink fixture requires unrestricted filesystem permissions");
  }
  const box = sandbox();
  t.after(box.cleanup);
  const target = join(box.cwd, "shared.json");
  const file = join(box.agentDir, "extensions", "pace.json");
  writeFileSync(target, "{}");
  symlinkSync(target, file);
  const error = await saveDefault(box.agentDir, { show: false });
  assert.equal(error?.message, "cannot replace a symbolic link");
  assert.equal(error?.location, file);
  assert.match(error?.help ?? "", /target file/);
  writeFileSync(target, '{"show":true}');
  assert.equal(readFileSync(file, "utf8"), '{"show":true}');
});
