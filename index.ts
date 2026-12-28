import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Meter } from "./src/metrics.ts";
import { diagnose } from "./src/diagnostics.ts";
import { candidateSnapshot, type Snapshot } from "./src/usage.ts";
import type { Mode } from "./src/models.ts";
import { anthropicSpeed, decide, record, reportedTier, rewrite, type Decision, type Tier } from "./src/processing.ts";
import { loadDefaults, saveDefault } from "./src/settings.ts";
import { completions, help, parseAction } from "./src/commands.ts";

interface Sample {
  meter: Meter;
  model: string;
  requested: Mode;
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
  pendingDefault?: Mode;
  show: boolean;
  last?: string;
  sample?: Sample;
  scan?: { timer: NodeJS.Timeout; frame: number };
}

// Pi does not attach a universal request ID to the before-request hook.
// Reject identifiable stale events without retaining a history of requests.
function conflicts(sample: Sample, id: string): boolean {
  return id === sample.supersededId || (sample.responseId !== undefined && id !== sample.responseId);
}

function matchesResponse(sample: Sample, id: unknown): boolean {
  if (typeof id !== "string" || !id) return true;
  if (conflicts(sample, id)) return false;
  sample.responseId ??= id;
  return true;
}

function usingOAuth(ctx: ExtensionContext): boolean | undefined {
  const model = ctx.model;
  if (model) {
    try {
      if (ctx.modelRegistry.hasConfiguredAuth(model)) return ctx.modelRegistry.isUsingOAuth(model);
    } catch {
      // A failed auth lookup is not evidence of API-key access.
    }
  }
}

function eligibility(ctx: ExtensionContext, mode: Mode): Decision {
  return decide(mode, ctx.model, mode === "standard" ? undefined : usingOAuth(ctx));
}

function unavailable(ctx: ExtensionContext, mode: Mode, reason: string, reset: boolean) {
  const model = ctx.model;
  let help: string | undefined;
  if (!model) help = "select a model first";
  else if (mode === "ultrafast" && "tier" in eligibility(ctx, "fast")) help = "use `/pace fast` instead";
  diagnose(ctx, "warning", {
    message: `${mode} is unavailable; ${reset ? "reset to standard" : "mode unchanged"}`,
    location: model && `${model.provider}/${model.id}`,
    note: reason, help,
  });
}

function validate(ctx: ExtensionContext, state: State): Decision {
  if (ctx.model && state.pendingDefault) {
    state.mode = state.pendingDefault;
    state.pendingDefault = undefined;
  }
  const decision = eligibility(ctx, state.mode);
  if (state.mode !== "standard" && "reason" in decision) {
    const mode = state.mode;
    state.mode = "standard";
    unavailable(ctx, mode, decision.reason, true);
  }
  return decision;
}

const marks = { standard: "", fast: "⚡", ultrafast: "⚡⚡" };

const dots = "···";

export function formatStatus(mode: Mode, reading?: ReturnType<Meter["readingAt"]>,
    theme?: Pick<ExtensionContext["ui"]["theme"], "fg">, frame = 0) {
  const fg = (color: "accent" | "dim" | "text", text: string) =>
    theme && text ? theme.fg(color, text) : text;
  let value = fg("accent", marks[mode]);
  if (reading === "waiting") {
    const active = fg("accent", "·");
    // Keep the same width when RPC or a monochrome theme can't highlight a dot.
    const highlight = active === fg("dim", "·") ? fg("accent", "•") : active;
    value += fg("dim", dots.slice(0, frame)) + highlight + fg("dim", dots.slice(frame + 1));
  } else if (reading) {
    if (reading.finished) value += fg("dim", "Ø");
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

function render(ctx: ExtensionContext, state: State, now = performance.now()): void {
  const reading = ctx.hasUI && state.show ? state.sample?.meter.readingAt(now) : undefined;
  if (reading !== "waiting") {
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
  const label = state.show ? formatStatus(state.mode, reading, theme, state.scan?.frame) : undefined;
  if (state.last === label) return;
  state.last = label;
  ctx.ui.setStatus("pi-pace", label);
}

function selection({ mode, show }: Pick<State, "mode" | "show">) {
  return mode + " · display " + (show ? "on" : "off");
}

function details(ctx: ExtensionContext, state: State): string {
  const lines = ["Pace: " + selection(state)];
  const saved = loadDefaults(getAgentDir());
  if ("message" in saved) lines.push("Default: unavailable (check pace.json)");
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
    "Requested: " + sample.requested,
    "Injected: " + (sample.injected ?? "none") + (sample.skipped ? " (" + sample.skipped + ")" : ""),
    "Reported service tier: " + (sample.reported ?? "unknown") + note,
    "First delta: " + ms(m.firstDeltaMs) + " · first text: " + ms(m.firstTextMs),
    "Duration: " + ms(m.elapsedMs) + (m.localDuration ? " (local)" : ""),
    "Text span: " + ms(m.firstTextMs === undefined ? undefined : m.textMs) +
      " · text rate: " + (m.textRate === undefined ? "n/a" : "~ " + m.textRate.toFixed(1) + " t/s"),
    "Input: " + (m.input ?? "n/a") + " · Output: " + (m.output ?? "n/a") + " · reasoning: " + (m.reasoning ?? "n/a"),
    "Rate: " + [`[${m.status}]`, m.rateAt(performance.now())].filter(Boolean).join(" "),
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
  const label = persist ? "Default display: " : "Pace display ";
  ctx.ui.notify(label + (show ? "on" : "off"), "info");
}

async function runCommand(args: string, ctx: ExtensionContext, state: State) {
  if (!args.trim()) return ctx.ui.notify(details(ctx, state), "info");
  const parsed = parseAction(args);
  if (!parsed) return diagnose(ctx, "warning", { message: "invalid arguments", help });
  const { change, persist } = parsed;
  if ("defaultMode" in change && change.defaultMode !== "standard") {
    const decision = eligibility(ctx, change.defaultMode);
    if ("reason" in decision) return unavailable(ctx, change.defaultMode, decision.reason, false);
  }
  if (persist) {
    const error = await saveDefault(getAgentDir(), change);
    if (error) return diagnose(ctx, "error", error);
  }
  if ("show" in change) return setDisplay(ctx, state, change.show, persist);
  state.pendingDefault = undefined;
  state.mode = change.defaultMode;
  render(ctx, state);
  const paid = state.mode !== "standard";
  const label = persist ? "Default across projects: " : "Pace: ";
  const active = paid ? state.mode + " requested. May increase cost or quota usage." : "standard (no tier override)";
  ctx.ui.notify(label + active, paid ? "warning" : "info");
}

function newState(ctx: ExtensionContext): State {
  const saved = loadDefaults(getAgentDir());
  if ("message" in saved) {
    diagnose(ctx, "warning", { ...saved, note: "using standard with the meter enabled" });
    return { mode: "standard", show: true };
  }
  // A host can bind the first model after startup. Never show a paid tier before validation.
  if (!ctx.model && saved.mode !== "standard") {
    return { mode: "standard", show: saved.show, pendingDefault: saved.mode };
  }
  return saved;
}

export default function pace(pi: ExtensionAPI): void {
  const sessions = new WeakMap<object, State>();
  function stateFor(ctx: ExtensionContext): State {
    let state = sessions.get(ctx.sessionManager);
    if (!state) {
      state = newState(ctx);
      sessions.set(ctx.sessionManager, state);
    }
    return state;
  }

  pi.on("session_start", (_, ctx) => {
    stopScan(sessions.get(ctx.sessionManager));
    const state = newState(ctx);
    sessions.set(ctx.sessionManager, state);
    validate(ctx, state);
    render(ctx, state);
  });

  pi.on("session_shutdown", (_, ctx) => {
    stopScan(sessions.get(ctx.sessionManager));
    sessions.delete(ctx.sessionManager);
    if (ctx.hasUI) ctx.ui.setStatus("pi-pace", undefined);
  });

  pi.on("model_select", (_, ctx) => {
    const state = stateFor(ctx);
    state.sample = undefined;
    validate(ctx, state);
    render(ctx, state);
  });

  pi.registerCommand("pace", {
    description: "Processing tier and token throughput · append 'default' to save",
    getArgumentCompletions: completions,
    handler: (args, ctx) => runCommand(args, ctx, stateFor(ctx)),
  });

  pi.on("before_provider_request", ({ payload }, ctx) => {
    const state = stateFor(ctx);
    const decision = validate(ctx, state);
    const now = performance.now();
    const sample: Sample = {
      requested: state.mode,
      meter: new Meter(now),
      api: ctx.model?.api,
      supersededId: state.sample?.meter.finished ? undefined : state.sample?.responseId,
      model: ctx.model ? ctx.model.provider + "/" + ctx.model.id : "unknown",
    };
    stopScan(state);
    state.sample = sample;
    if ("tier" in decision && ctx.model) {
      const result = rewrite(payload, ctx.model.id, decision.tier);
      if ("payload" in result) {
        sample.injected = decision.tier;
        render(ctx, state, now);
        return result.payload;
      }
      sample.skipped = result.reason;
    }
    render(ctx, state, now);
  });

  pi.on("provider_stream_event", (event, ctx) => {
    const state = stateFor(ctx);
    const sample = state.sample;
    if (!sample || sample.meter.finished || event.api !== sample.api ||
        sample.model !== event.provider + "/" + event.model) return;
    if (event.api === "google-generative-ai" || event.api === "google-vertex") {
      if (!state.show || !ctx.hasUI || sample.ambiguousStream) return;
      // Filter known conflicts without letting a raw frame bind the new response ID.
      const id = record(event.data) ? event.data.responseId : undefined;
      if (typeof id === "string" && id && conflicts(sample, id)) return;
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
    if (!record(data)) return;
    if (event.api === "anthropic-messages") {
      if (data.type === "message_start" && record(data.message) && matchesResponse(sample, data.message.id)) {
        sample.reported = anthropicSpeed(data.message.usage);
      } else if (data.type === "message_delta" && sample.responseId) {
        // An untagged delta after a retry could still belong to the replaced response.
        if (data.id == null ? sample.supersededId : data.id !== sample.responseId) return;
        sample.reported = anthropicSpeed(data.usage) ?? sample.reported;
      }
      return;
    }
    if (!record(data.response)) return;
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
    const now = performance.now();
    if (sample.meter.delta(delta.type, delta.delta, now, state.show && ctx.hasUI, delta.contentIndex, point)) {
      render(ctx, state, now);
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
    const now = performance.now();
    sample.meter.finish(message, now);
    render(ctx, state, now);
  });
}
