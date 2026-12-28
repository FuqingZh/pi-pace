// Build once, inspect the actual archive, then load that installed copy in Pi.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { sandbox } from "../tests/sandbox.ts";
import { openSession } from "../tests/session.ts";

function json(file) {
  try { return JSON.parse(readFileSync(file, "utf8")); }
  catch (error) { throw new Error(`Cannot parse ${file}`, { cause: error }); }
}
const pkg = json("package.json");
const lock = json("package-lock.json");
assert.equal(pkg.name, "pi-pace");
assert.equal(pkg.repository.url, "git+https://github.com/FuqingZh/pi-pace.git");
assert.deepEqual(pkg.pi.extensions, ["./index.ts"]);
assert.equal(pkg.dependencies, undefined);
assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
for (const root of [lock, lock.packages[""]]) {
  assert.equal(root.name, pkg.name);
  assert.equal(root.version, pkg.version);
}
if (process.env.GITHUB_REF_TYPE === "tag") assert.equal(process.env.GITHUB_REF_NAME, "v" + pkg.version);
for (const file of ["README.md", "README.zh-CN.md"]) {
  const readme = readFileSync(file, "utf8");
  assert.ok(readme.includes("pi install git:github.com/FuqingZh/pi-pace"));
  assert.ok(readme.includes("pi install npm:pi-pace"));
  assert.ok(readme.includes("/pace standard default"));
  assert.doesNotMatch(readme, /(?:install|remove|-e) npm:pi-speed/);
}
const box = sandbox();
try {
  const out = process.argv[2] ? resolve(process.argv[2]) : box.cwd;
  mkdirSync(out, { recursive: true });
  const archive = `${pkg.name}-${pkg.version}.tgz`;
  const path = join(out, archive);
  execFileSync("npm", ["pack", "--offline", "--ignore-scripts", "--pack-destination", out], { env: box.env, stdio: "pipe" });
  const files = ["CHANGELOG.md", "LICENSE", "README.md", "README.zh-CN.md", "package.json", "index.ts",
    "assets/pace.svg", "assets/pace-mono.svg", ...readdirSync("src").filter(f => f.endsWith(".ts")).map(f => "src/" + f)];
  const packed = execFileSync("tar", ["-tzf", path], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(packed.sort(), files.map(f => "package/" + f).sort());
  execFileSync("npm", ["install", "--prefix", box.cwd, "--offline", "--ignore-scripts", "--no-audit", "--no-fund", path],
    { cwd: box.cwd, env: box.env });
  const modules = join(box.cwd, "node_modules");
  assert.deepEqual(readdirSync(modules).filter(f => !f.startsWith(".")), [pkg.name]);
  const installed = join(modules, pkg.name);
  for (const file of files) assert.deepEqual(readFileSync(join(installed, file)), readFileSync(file));
  const { session, ui, errors, close } = await openSession({ extensionPath: join(installed, "index.ts") });
  try {
    assert.deepEqual(session.extensionRunner.getRegisteredCommands().map(c => c.name), ["pace"]);
    await session.prompt("/pace fast default");
    await session.reload();
    assert.equal(ui.status, "⚡··· t/s");
    await session.prompt("/pace standard default");
    assert.equal(ui.status, "··· t/s");
    await session.reload();
    await session.prompt("/pace");
    assert.match(ui.notice, /^Pace: standard · display on/m);
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
  const checksum = createHash("sha256").update(readFileSync(path)).digest("hex");
  writeFileSync(join(out, "SHA256SUMS"), `${checksum}  ${archive}\n`);
  console.log(`${archive}: ${packed.length} files, offline install and SDK smoke test passed. SHA-256 ${checksum}`);
} finally {
  box.cleanup();
}
