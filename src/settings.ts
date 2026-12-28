import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Diagnostic } from "./diagnostics.ts";
import { isMode, type Mode } from "./models.ts";
import { record } from "./processing.ts";

type Config = { defaultMode?: Mode; show?: boolean };
export type Change = { defaultMode: Mode } | { show: boolean };

function fileProblem(error: unknown, location: string): Diagnostic {
  const code = record(error) ? error.code : undefined;
  if (code === "EACCES" || code === "EPERM" || code === "ERR_ACCESS_DENIED") {
    return { message: "permission denied", location, help: "check file and directory permissions" };
  }
  if (code === "EROFS") return { message: "read-only file system", location };
  if (code === "ENOSPC") return { message: "no space left on device", location };
  return { message: "cannot access settings", location, help: "check the file and its parent directory" };
}

function readConfig(location: string, operation: "load" | "save"): Config | Diagnostic {
  const existing = lstatSync(location, { throwIfNoEntry: false });
  if (!existing) return {};
  if (existing.isSymbolicLink() && operation === "save") {
    return { message: "cannot replace a symbolic link", location, help: "edit the target file directly" };
  }
  const target = existing.isSymbolicLink() ? statSync(location) : existing;
  if (!target.isFile()) return { message: "expected a regular file", location };
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(location, "utf8"));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    // Parser messages can quote private configuration values. Only expose coordinates.
    const pos = /\(line (\d+) column (\d+)\)$/.exec(error.message);
    return { message: "invalid JSON", location: pos ? `${location}:${pos[1]}:${pos[2]}` : location,
      help: "fix the JSON syntax or replace the file contents with {}" };
  }
  if (!record(data)) return { message: "invalid configuration", location, help: "expected a JSON object" };
  // Ignoring an unknown restriction could silently expand a paid default.
  if (Object.keys(data).some(key => key !== "defaultMode" && key !== "show")) {
    return { message: "unknown configuration field", location, help: "only `defaultMode` and `show` are supported" };
  }
  if (data.defaultMode !== undefined && !isMode(data.defaultMode)) {
    return { message: "invalid value for `defaultMode`", location, help: "expected `standard`, `fast`, or `ultrafast`" };
  }
  if (data.show !== undefined && typeof data.show !== "boolean") {
    return { message: "invalid value for `show`", location, help: "expected `true` or `false`" };
  }
  return data;
}

export function loadDefaults(agentDir: string): { mode: Mode; show: boolean } | Diagnostic {
  const file = resolve(agentDir, "extensions", "pace.json");
  try {
    const config = readConfig(file, "load");
    if ("message" in config) return config;
    return { mode: config.defaultMode ?? "standard", show: config.show ?? true };
  } catch (error) {
    return fileProblem(error, file);
  }
}

// Age changes the advice, never ownership: a paused writer may still resume.
function busy(location: string): Diagnostic {
  const lock = lstatSync(location, { throwIfNoEntry: false });
  if (lock && !lock.isFile()) return { message: "expected a regular lock file", location };
  if (lock && Date.now() - lock.mtimeMs > 30_000) {
    return { message: "could not save settings", location, note: "the lock file may be stale",
      help: "only if no Pi session is saving settings, remove this lock file and retry" };
  }
  return { message: "settings are busy", location, help: "wait a moment and retry" };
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

export async function saveDefault(agentDir: string, change: Change): Promise<Diagnostic | undefined> {
  const dir = resolve(agentDir, "extensions");
  const file = resolve(dir, "pace.json");
  const temp = file + ".tmp";
  let owned = false;
  try {
    mkdirSync(dir, { recursive: true });
    const fd = await acquire(temp);
    if (fd === undefined) return busy(temp);
    owned = true;
    try {
      const config = readConfig(file, "save");
      if ("message" in config) return config;
      writeFileSync(fd, JSON.stringify({ ...config, ...change }, null, 2) + "\n");
    } finally {
      closeSync(fd);
    }
    renameSync(temp, file);
    owned = false;
  } catch (error) {
    return fileProblem(error, file);
  } finally {
    if (owned) {
      try { unlinkSync(temp); } catch { /* Preserve the original save error. */ }
    }
  }
}
