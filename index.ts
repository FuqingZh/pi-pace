import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Meter } from "./src/metrics.ts";
import { candidateSnapshot, type Snapshot } from "./src/usage.ts";
import type { Mode } from "./src/models.ts";
import { anthropicSpeed, decide, record, reportedTier, rewrite, type Decision, type Tier } from "./src/processing.ts";
import { defaults, keyFor, loadConfig, saveDefault, type Change, type Config } from "./src/settings.ts";
import { completions, help, parseAction } from "./src/commands.ts";
import { priceReference } from "./src/prices.ts";
import { SessionStats } from "./src/stats.ts";

interface Sample {
  meter: Meter;
  model: string;
  requested: Mode;
  price?: number;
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
  config: Config;
  override?: Mode;
  stats: SessionStats;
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

function validate(ctx: ExtensionContext, state: State): Decision {
  const decision = eligibility(ctx, state.mode);
  if (state.mode !== "standard" && "reason" in decision) {
    state.mode = "standard";
    if (state.override) state.override = "standard";
    if (ctx.hasUI) ctx.ui.notify("Pace reset to standard: " + decision.reason, "warning");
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
  ctx.ui.setStatus("pi-pace", label);
}

function selection({ mode, show }: Pick<State, "mode" | "show">) {
  return mode + " · display " + (show ? "on" : "off");
}

function details(ctx: ExtensionContext, state: State): string {
  const lines = ["Pace: " + selection(state)];
  const config = loadConfig(getAgentDir());
  const saved = config && defaults(config, ctx.model);
  if (!saved) lines.push("Default: unavailable (check pace.json or legacy speed.json)");
  else if (saved.mode !== state.mode || saved.show !== state.show) lines.push("Default: " + selection(saved));
  lines.push("Selected: " + (ctx.model ? ctx.model.provider + "/" + ctx.model.id : "none"));
  if (saved && saved.source !== "global") lines.push("Default scope: " + saved.source);
  if (state.override) lines.push("Session override: " + state.override);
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
    ...(sample.price ? ["API price reference: " + sample.price + "× text input/output (not billing)"] : []),
    "Injected: " + (sample.injected ?? "none") + (sample.skipped ? " (" + sample.skipped + ")" : ""),
    "Reported service tier: " + (sample.reported ?? "unknown") + note,
    "First delta: " + ms(m.firstDeltaMs) + " · first text: " + ms(m.firstTextMs),
    "Duration: " + ms(m.elapsedMs) + (m.localDuration ? " (local)" : ""),
    "Text span: " + ms(m.firstTextMs === undefined ? undefined : m.textMs) +
      " · text rate: " + (m.textRate === undefined ? "n/a" : "~ " + m.textRate.toFixed(1) + " t/s"),
    "Input: " + (m.input ?? "n/a") + " · Output: " + (m.output ?? "n/a") + " · reasoning: " + (m.reasoning ?? "n/a"),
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
  const label = persist ? "Default display: " : "Pace display ";
  ctx.ui.notify(label + (show ? "on" : "off"), "info");
}

function applyMode(ctx: ExtensionContext, state: State, change?: Change) {
  const rule = defaults(state.config, ctx.model);
  state.mode = state.override ?? rule.mode;
  validate(ctx, state);
  render(ctx, state);
  const paid = state.mode !== "standard";
  const active = paid ? state.mode + " requested" : "standard (no tier override)";
  if (!change) {
    const warning = paid ? ". May increase cost or quota usage." : "";
    return ctx.ui.notify("Pace: " + active + warning, paid ? "warning" : "info");
  }
  const scope = "scope" in change ? change.key : "global";
  const saved = "scope" in change ? change.mode : "defaultMode" in change ? change.defaultMode : "standard";
  const risk = paid || saved === "fast" || saved === "ultrafast";
  const warning = risk ? " May increase cost or quota usage." : "";
  ctx.ui.notify("Default (" + scope + "): " + saved + " across projects. Current: " + active +
    " (" + rule.source + ")." + warning, risk ? "warning" : "info");
}

async function runCommand(args: string, ctx: ExtensionContext, state: State) {
  if (!args.trim()) return ctx.ui.notify(details(ctx, state), "info");
  if (args.trim().toLowerCase() === "stats") return ctx.ui.notify(state.stats.report(), "info");
  const parsed = parseAction(args);
  if (!parsed) return ctx.ui.notify(help, "warning");
  let change: Change | undefined;
  if ("show" in parsed) {
    if (parsed.persist) change = { show: parsed.show };
  } else {
    const { action, scope } = parsed;
    if (action === "fast" || action === "ultrafast") {
      const decision = eligibility(ctx, action);
      if ("reason" in decision) return ctx.ui.notify(decision.reason + "; mode unchanged", "warning");
    }
    if (scope) {
      if (!ctx.model) return ctx.ui.notify("Select a model first; no changes", "warning");
      change = { scope, key: keyFor(ctx.model, scope), mode: action };
    } else if (parsed.persist && action !== "inherit") change = { defaultMode: action };
  }
  if (change) {
    const error = await saveDefault(getAgentDir(), change, state.config);
    if (error) return ctx.ui.notify("No changes: " + error, "error");
  }
  if ("show" in parsed) return setDisplay(ctx, state, parsed.show, parsed.persist);
  state.override = parsed.persist || parsed.action === "inherit" ? undefined : parsed.action;
  applyMode(ctx, state, change);
}

function newState(ctx: ExtensionContext): State {
  const config = loadConfig(getAgentDir()) ?? {};
  return { config, ...defaults(config, ctx.model), stats: new SessionStats() };
}

function archive(state: State) {
  const sample = state.sample;
  if (!sample) return;
  state.stats.add(sample.model, sample.skipped ? "skipped" : sample.requested, sample.meter);
}

function discard(state: State) {
  if (state.sample && !state.sample.meter.finished) archive(state);
  state.sample = undefined;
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
    discard(state);
    state.mode = state.override ?? defaults(state.config, ctx.model).mode;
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
    const sample: Sample = {
      requested: state.mode,
      meter: new Meter(performance.now()),
      api: ctx.model?.api,
      supersededId: state.sample?.meter.finished ? undefined : state.sample?.responseId,
      model: ctx.model ? ctx.model.provider + "/" + ctx.model.id : "unknown",
    };
    stopScan(state);
    discard(state);
    state.sample = sample;
    if ("tier" in decision && ctx.model) {
      const result = rewrite(payload, ctx.model.id, decision.tier);
      if ("payload" in result) {
        sample.injected = decision.tier;
        sample.price = priceReference(ctx.model.id, decision.tier, usingOAuth(ctx) !== false);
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
    if (!record(data)) return;
    if (event.api === "anthropic-messages") {
      if (data.type === "message_start" && record(data.message) && matchesResponse(sample, data.message.id)) {
        sample.reported = anthropicSpeed(data.message.usage);
      } else if (data.type === "message_delta" && sample.responseId && !sample.supersededId &&
          matchesResponse(sample, data.id)) {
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
    if (sample.meter.delta(delta.type, delta.delta, performance.now(), state.show && ctx.hasUI,
        delta.contentIndex, point)) {
      render(ctx, state);
    }
  });

  pi.on("agent_end", (_, ctx) => {
    // A cancelled turn may end without a matching assistant message.
    const state = stateFor(ctx);
    if (!state.sample || state.sample.meter.finished) return;
    discard(state);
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
    archive(state);
    render(ctx, state);
  });
}
