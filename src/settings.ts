import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { isMode, type Mode } from "./models.ts";
import { record } from "./processing.ts";

type Model = { provider: string; id: string };
type Rules = Record<string, Mode>;
export type Config = { defaultMode?: Mode; show?: boolean; providers?: Rules; models?: Rules };
export type Scope = "provider" | "model";
export type Change = { defaultMode: Mode } | { show: boolean } | { scope: Scope; key: string; mode: Mode | "inherit" };

export function keyFor(model: Model, scope: Scope): string {
  return scope === "model" ? model.provider + "/" + model.id : model.provider;
}

export function defaults(config: Config, model?: Model) {
  for (const source of ["model", "provider"] as const) {
    if (!model) break;
    const rules = source === "model" ? config.models : config.providers;
    const key = keyFor(model, source);
    if (rules && Object.hasOwn(rules, key)) return { mode: rules[key]!, source, show: config.show ?? true };
  }
  return { mode: config.defaultMode ?? "standard", source: "global", show: config.show ?? true };
}

function validRules(value: unknown): boolean {
  return value === undefined || (record(value) && Object.values(value).every(isMode));
}

function readConfig(dir: string): Config {
  // Only fall back on absence. A broken new file must never revive an old paid default.
  const current = join(dir, "pace.json");
  const legacy = !lstatSync(current, { throwIfNoEntry: false });
  const file = legacy ? join(dir, "speed.json") : current;
  if (legacy && !lstatSync(file, { throwIfNoEntry: false })) return {};
  if (!statSync(file).isFile()) throw new Error("Not a regular settings file");
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  if (!record(data) || (data.defaultMode !== undefined && !isMode(data.defaultMode)) ||
      (data.show !== undefined && typeof data.show !== "boolean") ||
      (!legacy && (!validRules(data.providers) || !validRules(data.models)))) {
    throw new SyntaxError(legacy ? "invalid speed.json" : "invalid pace.json");
  }
  // Only the two original preferences were defined in speed.json.
  if (legacy) return { defaultMode: data.defaultMode as Mode | undefined, show: data.show as boolean | undefined };
  return data;
}

export function loadConfig(agentDir: string): Config | undefined {
  try {
    return readConfig(join(agentDir, "extensions"));
  } catch {
    return undefined;
  }
}

function updated(config: Config, change: Change): Config {
  if (!("scope" in change)) return { ...config, ...change };
  const group = change.scope === "model" ? "models" : "providers";
  const next = { ...config };
  const rules: Rules = change.mode === "inherit" ? { ...config[group] } : { ...config[group], [change.key]: change.mode };
  if (change.mode === "inherit") delete rules[change.key];
  if (Object.keys(rules).length) next[group] = rules;
  else delete next[group];
  return next;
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

async function commit(agentDir: string, change: Change): Promise<string | Config> {
  const dir = join(agentDir, "extensions");
  const file = join(dir, "pace.json");
  const temp = file + ".tmp";
  let owned = false;
  try {
    mkdirSync(dir, { recursive: true });
    const fd = await acquire(temp);
    if (fd === undefined) return "pace.json.tmp is busy; retry after the other save finishes";
    owned = true;
    let next: Config;
    try {
      // Atomic rename would replace a dotfiles symlink instead of updating its target.
      const existing = lstatSync(file, { throwIfNoEntry: false });
      if (existing && !existing.isFile()) return "pace.json is not a regular file; edit it manually";
      next = updated(readConfig(dir), change);
      writeFileSync(fd, JSON.stringify(next, null, 2) + "\n");
    } finally {
      closeSync(fd);
    }
    renameSync(temp, file);
    owned = false;
    return next;
  } catch (error) {
    return error instanceof SyntaxError ? error.message + "; fix it before saving" : "cannot read or write settings; check permissions";
  } finally {
    if (owned) {
      try { unlinkSync(temp); } catch { /* Never remove a lock we failed to acquire. */ }
    }
  }
}

export async function saveDefault(agentDir: string, change: Change, sessionConfig?: Config): Promise<string | undefined> {
  const result = await commit(agentDir, change);
  if (typeof result === "string") return result;
  if (!sessionConfig || "show" in change) return;
  // Resolve a saved tier against the exact snapshot committed under the lock.
  sessionConfig.defaultMode = result.defaultMode;
  sessionConfig.models = result.models;
  sessionConfig.providers = result.providers;
}
