import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Meter } from "./src/metrics.ts";
import { candidateSnapshot, type Snapshot } from "./src/usage.ts";
import { isMode, type Mode } from "./src/models.ts";
import { decide, record, reportedTier, rewrite, type Decision, type Tier } from "./src/processing.ts";
import { loadDefaults, saveDefault } from "./src/settings.ts";

const actions = {
  standard: "Stop requesting acceleration",
  fast: "Request Fast processing",
  ultrafast: "Request Ultrafast with an eligible OpenAI API key",
  show: "Show throughput",
  hide: "Hide throughput",
};
const help = "/speed [standard|fast|ultrafast|show|hide] [default]";

function completions(prefix: string) {
  const [action = "", suffix, extra] = prefix.trimStart().toLowerCase().split(/\s+/);
  // Pi replaces the entire argument prefix and consumes Enter for an open menu.
  if (suffix !== undefined) {
    if (extra !== undefined || !Object.hasOwn(actions, action) || suffix === "default" || !"default".startsWith(suffix)) return null;
    return [{ value: action + " default", label: "default", description: "Save as default for new sessions" }];
  }
  if (Object.hasOwn(actions, action)) return null;
  const items = Object.entries(actions).filter(([value]) => value.startsWith(action))
    .map(([value, description]) => ({ value, label: value, description }));
  return items.length ? items : null;
}

interface Sample {
  meter: Meter;
  model: string;
  api?: string;
  responseId?: string;
  supersededId?: string;
  pending?: Snapshot;
  ambiguousStream?: boolean;
  injected?: Tier;
  skipped?: string;
  reported?: string;
}

interface State {
  mode: Mode;
  show: boolean;
  last?: string;
  sample?: Sample;
  scan?: { timer: NodeJS.Timeout; frame: number };
}

// Pi does not attach a universal request ID to the before-request hook.
// Reject identifiable stale events without retaining a history of requests.
function matchesResponse(sample: Sample, id: unknown): boolean {
  if (typeof id !== "string" || !id) return true;
  if (sample.responseId) return sample.responseId === id;
  if (sample.supersededId === id) return false;
  sample.responseId = id;
  return true;
}

function eligibility(ctx: ExtensionContext, mode: Mode): Decision {
  const model = ctx.model;
  let oauth: boolean | undefined;
  if (model && mode !== "standard") {
    try {
      if (ctx.modelRegistry.hasConfiguredAuth(model)) oauth = ctx.modelRegistry.isUsingOAuth(model);
    } catch {
      // A failed auth lookup is not evidence of API-key access.
    }
  }
  return decide(mode, model, oauth);
}

function validate(ctx: ExtensionContext, state: State): Decision {
  const decision = eligibility(ctx, state.mode);
  if (state.mode !== "standard" && "reason" in decision) {
    state.mode = "standard";
    if (ctx.hasUI) ctx.ui.notify("Speed reset to standard: " + decision.reason, "warning");
  }
  return decision;
}

const marks = { standard: "", fast: "⚡", ultrafast: "⚡⚡" };

const dots = "···";

export function formatStatus(mode: Mode, meter?: Meter, theme?: Pick<ExtensionContext["ui"]["theme"], "fg">, frame = 0) {
  const fg = (color: "accent" | "dim" | "text", text: string) =>
    theme && text ? theme.fg(color, text) : text;
  let value = fg("accent", marks[mode]);
  const reading = meter?.reading;
  if (meter?.waitingForSample) {
    const active = fg("accent", "·");
    // Keep the same width when RPC or a monochrome theme can't highlight a dot.
    const highlight = active === fg("dim", "·") ? fg("accent", "•") : active;
    value += fg("dim", dots.slice(0, frame)) + highlight + fg("dim", dots.slice(frame + 1));
  } else if (reading) {
    if (meter?.finished) value += fg("dim", "Ø");
    else if (reading.estimated) value += fg("accent", "~");
    if (value) value += " ";
    value += fg("text", reading.value);
  } else {
    value += fg("dim", dots);
  }
  return value + " " + fg("dim", "t/s");
}

function stopScan(state?: State): void {
  if (!state?.scan) return;
  clearInterval(state.scan.timer);
  state.scan = undefined;
}

function render(ctx: ExtensionContext, state: State): void {
  const meter = state.sample?.meter;
  if (!ctx.hasUI || !state.show || !meter?.waitingForSample) {
    stopScan(state);
  } else if (!state.scan) {
    const timer = setInterval(() => {
      if (state.scan?.timer !== timer) return;
      state.scan.frame = (state.scan.frame + 1) % dots.length;
      try {
        render(ctx, state);
      } catch {
        // SDK hosts can invalidate the context on dispose without session_shutdown.
        stopScan(state);
      }
    }, 300);
    timer.unref();
    state.scan = { timer, frame: 0 };
  }
  if (!ctx.hasUI) return;
  // The terminal understands Pi's theme escapes; RPC clients style their own text.
  const theme = ctx.mode === "tui" ? ctx.ui.theme : undefined;
  const label = state.show ? formatStatus(state.mode, meter, theme, state.scan?.frame) : undefined;
  if (state.last === label) return;
  state.last = label;
  ctx.ui.setStatus("pi-speed", label);
}

function selection({ mode, show }: State) {
  return mode + " · display " + (show ? "on" : "off");
}

function details(ctx: ExtensionContext, state: State): string {
  const lines = ["Speed: " + selection(state)];
  const saved = loadDefaults(getAgentDir());
  if (!saved) lines.push("Default: unavailable (check speed.json)");
  else if (saved.mode !== state.mode || saved.show !== state.show) lines.push("Default: " + selection(saved));
  lines.push("Selected: " + (ctx.model ? ctx.model.provider + "/" + ctx.model.id : "none"));
  const sample = state.sample;
  if (!sample) return [...lines, "No response measured yet."].join("\n");
  const m = sample.meter;
  // Only the two ChatGPT OAuth routes inject priority. Keep this tied to
  // the sampled request, even if the user has since changed modes.
  const note = sample.injected === "priority" && sample.reported === "default"
    ? " (OAuth: Fast unverified)" : "";
  const ms = (value?: number) => value !== undefined && Number.isFinite(value)
    ? Math.round(value) + " ms" : "n/a";
  return [...lines,
    "Last request: " + sample.model,
    "Injected: " + (sample.injected ?? "none") + (sample.skipped ? " (" + sample.skipped + ")" : ""),
    "Reported service tier: " + (sample.reported ?? "unknown") + note,
    "First delta: " + ms(m.firstDeltaMs) + " · first text: " + ms(m.firstTextMs),
    "Duration: " + ms(m.elapsedMs) + (m.localDuration ? " (local)" : ""),
    "Output: " + (m.output ?? "n/a") + " · reasoning: " + (m.reasoning ?? "n/a"),
    "Rate: " + [`[${m.status}]`, m.rate].filter(Boolean).join(" "),
  ].join("\n");
}

function setDisplay(ctx: ExtensionContext, state: State, show: boolean, persist: boolean) {
  state.show = show;
  // A new Web client may have missed the initial status notification.
  if (show) state.last = undefined;
  else if (state.sample) {
    state.sample.pending = undefined;
    state.sample.meter.resetWindow();
  }
  render(ctx, state);
  const label = persist ? "Default speed display: " : "Speed display ";
  ctx.ui.notify(label + (show ? "on" : "off"), "info");
}

function parseAction(args: string) {
  const [action, suffix, extra] = args.toLowerCase().split(/\s+/);
  if (extra !== undefined || (suffix !== undefined && suffix !== "default")) return;
  const persist = suffix === "default";
  if (isMode(action)) return { persist, change: { defaultMode: action } };
  if (action === "show" || action === "hide") return { persist, change: { show: action === "show" } };
}

async function runCommand(args: string, ctx: ExtensionContext, state: State) {
  if (!args.trim()) return ctx.ui.notify(details(ctx, state), "info");
  const parsed = parseAction(args.trim());
  if (!parsed) return ctx.ui.notify(help, "warning");
  const { change, persist } = parsed;
  const mode = change.defaultMode;
  if (mode && mode !== "standard") {
    const decision = eligibility(ctx, mode);
    if ("reason" in decision) return ctx.ui.notify(decision.reason + "; mode unchanged", "warning");
  }
  if (persist) {
    const error = await saveDefault(getAgentDir(), change);
    if (error) return ctx.ui.notify("No changes: " + error, "error");
  }
  if (change.show !== undefined) return setDisplay(ctx, state, change.show, persist);
  state.mode = change.defaultMode;
  render(ctx, state);
  const label = persist ? "Default speed: " : "Speed: ";
  if (mode === "standard") return ctx.ui.notify(label + "standard (no tier override)", "info");
  const scope = persist ? " for eligible sessions across projects" : " requested";
  ctx.ui.notify(label + mode + scope + ". May increase cost or quota usage.", "warning");
}

export default function speed(pi: ExtensionAPI): void {
  const sessions = new WeakMap<object, State>();
  function stateFor(ctx: ExtensionContext): State {
    let state = sessions.get(ctx.sessionManager);
    if (!state) {
      state = { mode: "standard", show: true };
      sessions.set(ctx.sessionManager, state);
    }
    return state;
  }

  pi.on("session_start", (_, ctx) => {
    stopScan(sessions.get(ctx.sessionManager));
    const state: State = loadDefaults(getAgentDir()) ?? { mode: "standard", show: true };
    sessions.set(ctx.sessionManager, state);
    validate(ctx, state);
    render(ctx, state);
  });

  pi.on("session_shutdown", (_, ctx) => {
    stopScan(sessions.get(ctx.sessionManager));
    sessions.delete(ctx.sessionManager);
    if (ctx.hasUI) ctx.ui.setStatus("pi-speed", undefined);
  });

  pi.on("model_select", (_, ctx) => {
    const state = stateFor(ctx);
    state.sample = undefined;
    validate(ctx, state);
    render(ctx, state);
  });

  pi.registerCommand("speed", {
    description: "Processing tier and token throughput · append 'default' to save",
    getArgumentCompletions: completions,
    handler: (args, ctx) => runCommand(args, ctx, stateFor(ctx)),
  });

  pi.on("before_provider_request", ({ payload }, ctx) => {
    const state = stateFor(ctx);
    const sample: Sample = {
      meter: new Meter(performance.now()),
      api: ctx.model?.api,
      supersededId: state.sample?.meter.finished ? undefined : state.sample?.responseId,
      model: ctx.model ? ctx.model.provider + "/" + ctx.model.id : "unknown",
    };
    stopScan(state);
    state.sample = sample;
    const decision = validate(ctx, state);
    if ("tier" in decision && ctx.model) {
      const result = rewrite(payload, ctx.model.id, decision.tier);
      if ("payload" in result) {
        sample.injected = decision.tier;
        render(ctx, state);
        return result.payload;
      }
      sample.skipped = result.reason;
    }
    render(ctx, state);
  });

  pi.on("provider_stream_event", (event, ctx) => {
    const state = stateFor(ctx);
    const sample = state.sample;
    if (!sample || sample.meter.finished || event.api !== sample.api ||
        sample.model !== event.provider + "/" + event.model) return;
    if (event.api === "google-generative-ai" || event.api === "google-vertex") {
      if (!state.show || !ctx.hasUI || sample.ambiguousStream) return;
      // Two raw events before consuming the first make pairing ambiguous:
      // responseId identifies the response, not individual chunks.
      if (sample.pending) {
        sample.ambiguousStream = true;
        sample.pending = undefined;
      } else {
        sample.pending = candidateSnapshot(event.data, performance.now());
      }
      return;
    }
    const data = event.data;
    if (!record(data) || !record(data.response)) return;
    if (data.type === "response.created") {
      matchesResponse(sample, data.response.id);
      return;
    }
    const tier = reportedTier(data);
    if (tier && matchesResponse(sample, data.response.id)) sample.reported = tier;
  });

  pi.on("message_update", (event, ctx) => {
    const delta = event.assistantMessageEvent;
    if (delta.type !== "text_delta" && delta.type !== "thinking_delta" && delta.type !== "toolcall_delta") return;
    const state = stateFor(ctx);
    const sample = state.sample;
    if (!sample || sample.meter.finished) return;
    if (sample.api !== delta.partial.api || sample.model !== delta.partial.provider + "/" + delta.partial.model) return;
    if (!matchesResponse(sample, delta.partial.responseId)) return;
    const pending = sample.pending;
    if (pending) sample.pending = undefined;
    const point = pending?.id === delta.partial.responseId ? pending : undefined;
    if (sample.meter.delta(delta.type, delta.delta, performance.now(), state.show && ctx.hasUI,
        delta.contentIndex, point)) {
      render(ctx, state);
    }
  });

  pi.on("agent_end", (_, ctx) => {
    // A cancelled turn may end without a matching assistant message.
    const state = stateFor(ctx);
    if (!state.sample || state.sample.meter.finished) return;
    state.sample = undefined;
    render(ctx, state);
  });

  pi.on("message_end", ({ message }, ctx) => {
    if (message.role !== "assistant") return;
    const state = stateFor(ctx);
    const sample = state.sample;
    if (!sample || sample.api !== message.api || sample.model !== message.provider + "/" + message.model) return;
    if (sample.meter.finished || !matchesResponse(sample, message.responseId)) return;
    sample.pending = undefined;
    sample.meter.finish(message, performance.now());
    render(ctx, state);
  });
}
