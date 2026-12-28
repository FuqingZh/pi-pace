import { isMode } from "./models.ts";
import type { Change } from "./settings.ts";

const actions = {
  standard: "Stop requesting acceleration",
  fast: "Request Fast processing",
  ultrafast: "Request Ultrafast with an eligible OpenAI API key",
  show: "Show throughput",
  hide: "Hide throughput",
};
export const help = "use `/pace <action> [default]` with " + Object.keys(actions).join(", ");

export function completions(prefix: string) {
  const parts = prefix.trimStart().toLowerCase().split(/\s+/);
  const partial = parts.pop() ?? "";
  const action = parts[0];
  if (parts.length > 1 || (action !== undefined && !Object.hasOwn(actions, action))) return null;
  const options = action ? { default: "Save as default for new sessions" } : actions;
  // Pi replaces the entire argument prefix and consumes Enter for an open menu.
  if (Object.hasOwn(options, partial)) return null;
  const items = Object.entries(options).filter(([word]) => word.startsWith(partial))
    .map(([label, description]) => ({ value: [...parts, label].join(" "), label, description }));
  return items.length ? items : null;
}

export function parseAction(args: string): { persist: boolean; change: Change } | undefined {
  const [action, suffix, extra] = args.trim().toLowerCase().split(/\s+/);
  if (extra !== undefined || (suffix !== undefined && suffix !== "default")) return;
  const persist = suffix === "default";
  if (isMode(action)) return { persist, change: { defaultMode: action } };
  if (action === "show" || action === "hide") return { persist, change: { show: action === "show" } };
}
