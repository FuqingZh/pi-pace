import { isMode, type Mode } from "./models.ts";
import type { Scope } from "./settings.ts";

const actions = {
  standard: "Stop requesting acceleration",
  fast: "Request Fast processing",
  ultrafast: "Request Ultrafast with an eligible OpenAI API key",
  show: "Show throughput",
  hide: "Hide throughput",
  inherit: "Follow defaults or remove a scoped rule",
  stats: "Compare recent responses by model and requested tier",
};
const scopes = { provider: "Current provider", model: "Current model" };
export const help = "/pace standard|fast|ultrafast [default [provider|model]] · show|hide [default] · inherit [default provider|model] · stats";

export function completions(prefix: string) {
  const parts = prefix.trimStart().toLowerCase().split(/\s+/);
  const partial = parts.pop() ?? "";
  const [action, suffix] = parts;
  let options: Record<string, string>;
  if (!parts.length) options = actions;
  else if (parts.length === 1 && (isMode(action) || action === "show" || action === "hide" || action === "inherit")) {
    options = { default: action === "inherit" ? "Choose a rule to remove" : "Save as default for new sessions" };
  } else if (parts.length === 2 && suffix === "default" && (isMode(action) || action === "inherit")) {
    options = scopes;
  } else return null;
  // Pi replaces the entire argument prefix and consumes Enter for an open menu.
  if (Object.hasOwn(options, partial)) return null;
  const items = Object.entries(options).filter(([word]) => word.startsWith(partial))
    .map(([label, description]) => ({ value: [...parts, label].join(" "), label, description }));
  return items.length ? items : null;
}

type Selection = { action: Mode | "inherit"; persist: boolean; scope?: Scope }
  | { show: boolean; persist: boolean };

export function parseAction(args: string): Selection | undefined {
  const [action, suffix, scope, extra] = args.trim().toLowerCase().split(/\s+/);
  if (extra !== undefined || (suffix !== undefined && suffix !== "default")) return;
  if (scope !== undefined && scope !== "provider" && scope !== "model") return;
  const persist = suffix === "default";
  if ((action === "show" || action === "hide") && !scope) return { persist, show: action === "show" };
  if (isMode(action) || (action === "inherit" && (!persist || scope))) return { action, persist, scope };
}
