import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { isMode, type Mode } from "./models.ts";
import { record } from "./processing.ts";

type Config = { defaultMode?: Mode; show?: boolean };
export type Change = { defaultMode: Mode } | { show: boolean };

function readConfig(file: string): Config {
  if (!lstatSync(file, { throwIfNoEntry: false })) return {};
  if (!statSync(file).isFile()) throw new Error("Not a regular settings file");
  const data: unknown = JSON.parse(readFileSync(file, "utf8"));
  // Ignoring an unknown restriction could silently expand a paid default.
  if (!record(data) || Object.keys(data).some(key => key !== "defaultMode" && key !== "show") ||
      (data.defaultMode !== undefined && !isMode(data.defaultMode)) ||
      (data.show !== undefined && typeof data.show !== "boolean")) {
    throw new SyntaxError("Invalid preferences");
  }
  return data;
}

export function loadDefaults(agentDir: string) {
  try {
    const config = readConfig(join(agentDir, "extensions", "pace.json"));
    return { mode: config.defaultMode ?? "standard", show: config.show ?? true };
  } catch {
    return undefined;
  }
}

// The exclusive staging file doubles as a lock. Read only after acquiring it:
// another CLI or Web session may have just saved the other preference.
async function acquire(temp: string): Promise<number | undefined> {
  for (let attempt = 0; ; attempt++) {
    try {
      return openSync(temp, "wx", 0o600);
    } catch (error) {
      if (!record(error) || error.code !== "EEXIST") throw error;
      if (attempt === 10) return undefined;
      await delay(15);
    }
  }
}

export async function saveDefault(agentDir: string, change: Change): Promise<string | undefined> {
  const dir = join(agentDir, "extensions");
  const file = join(dir, "pace.json");
  const temp = file + ".tmp";
  let owned = false;
  try {
    mkdirSync(dir, { recursive: true });
    const fd = await acquire(temp);
    if (fd === undefined) return "pace.json.tmp is busy; retry after the other save finishes";
    owned = true;
    try {
      // Atomic rename would replace a dotfiles symlink instead of updating its target.
      const existing = lstatSync(file, { throwIfNoEntry: false });
      if (existing && !existing.isFile()) return "pace.json is not a regular file; edit it manually";
      const next = { ...readConfig(file), ...change };
      writeFileSync(fd, JSON.stringify(next, null, 2) + "\n");
    } finally {
      closeSync(fd);
    }
    renameSync(temp, file);
    owned = false;
  } catch (error) {
    return error instanceof SyntaxError ? "invalid pace.json; fix it before saving" : "cannot read or write settings; check permissions";
  } finally {
    if (owned) {
      try { unlinkSync(temp); } catch { /* Never remove a lock we failed to acquire. */ }
    }
  }
}
