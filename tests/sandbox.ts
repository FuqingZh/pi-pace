import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const entry = fileURLToPath(new URL("../index.ts", import.meta.url));

export function sandbox() {
  const cwd = mkdtempSync(join(tmpdir(), "pi-speed-"));
  const agentDir = join(cwd, "agent");
  mkdirSync(join(agentDir, "extensions"), { recursive: true });
  const env = {
    HOME: cwd, TMPDIR: cwd, PATH: process.env.PATH, PI_CODING_AGENT_DIR: agentDir,
    PI_OFFLINE: "1", PI_TELEMETRY: "0", NO_COLOR: "1", JITI_FS_CACHE: join(cwd, "jiti"),
  };
  return { cwd, agentDir, env, cleanup: () => rmSync(cwd, { recursive: true, force: true }) };
}
