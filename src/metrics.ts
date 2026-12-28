import { intervalMs, UsageWindow, type Snapshot } from "./usage.ts";

// Only the new text or serialized tool arguments, never the tool result.
export function textUnits(text: string): number {
  let units = 0;
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (code < 128) units += 0.28;
    else if (code >= 0x4e00 && code <= 0x9fff) units += 0.65;
    else units += 0.8;
  }
  return units;
}

export type Phase = "waiting" | "thinking" | "text" | "tool" | "done" | "aborted" | "error";
type Delta = "text_delta" | "thinking_delta" | "toolcall_delta";
const phases = { text_delta: "text", thinking_delta: "thinking", toolcall_delta: "tool" } as const;
type Result = { durationMs?: number; stopReason: string; usage?: { input?: number; output?: number; reasoning?: number } };

export class Meter {
  readonly started: number;
  phase: Phase = "waiting";
  firstDeltaMs?: number;
  firstTextMs?: number;
  elapsedMs?: number;
  localDuration = false;
  input?: number;
  output?: number;
  reasoning?: number;
  textMs = 0;
  private lastTextAt?: number;
  private textTotal = 0;
  private partialText = false;
  private complete = false;

  get textRate(): number | undefined {
    if (!this.complete || this.partialText || this.textMs < intervalMs) return undefined;
    return this.textTotal * 1000 / this.textMs;
  }
  average?: number;
  live?: number;
  private usage?: UsageWindow;
  private contentIndex?: number;
  private sampleAt?: number;
  private units = 0;

  constructor(now: number) {
    this.started = now;
  }

  get finished(): boolean {
    return this.phase === "done" || this.phase === "aborted" || this.phase === "error";
  }

  get waitingForSample(): boolean {
    return !this.finished && this.live === undefined && this.usage?.at(performance.now()) === undefined;
  }

  resetWindow(): void {
    this.usage = undefined;
    this.sampleAt = undefined;
    this.units = 0;
    this.live = undefined;
  }

  // Each content block starts a new interval. There is no elapsed time for
  // the first chunk, even if it contains an entire tool call.
  delta(type: Delta, text: string, now: number, estimate = true, contentIndex = 0, point?: Snapshot): boolean {
    if (this.finished || !text) return false;
    this.firstDeltaMs ??= now - this.started;
    const next = phases[type];
    const changed = next !== this.phase || contentIndex !== this.contentIndex;
    this.phase = next;
    this.contentIndex = contentIndex;
    if (next === "text") {
      this.firstTextMs ??= now - this.started;
      if (!changed && this.lastTextAt !== undefined) this.textMs += now - this.lastTextAt;
      this.lastTextAt = now;
      if (!estimate || (!changed && this.sampleAt === undefined)) this.partialText = true;
    }
    if (changed || !estimate) this.resetWindow();
    if (!estimate || next === "thinking") return changed;

    if (point && next === "text") {
      this.usage ??= new UsageWindow();
      this.usage.observe(point);
    } else {
      this.usage = undefined;
    }
    if (this.sampleAt === undefined) {
      this.sampleAt = now;
      return changed;
    }
    const units = textUnits(text);
    this.units += units;
    // Pair only contiguous visible text with its own time, excluding each first chunk.
    if (next === "text") this.textTotal += units;
    const ms = now - this.sampleAt;
    // Raw frames can be spaced farther apart than their queued UI deltas.
    if (ms < intervalMs) return this.live === undefined && this.usage?.at(now) !== undefined;
    const rate = this.units * 1000 / ms;
    this.live = this.live === undefined ? rate : this.live * 0.65 + rate * 0.35;
    this.units = 0;
    this.sampleAt = now;
    return true;
  }

  finish(result: Result, now: number): void {
    if (this.finished) return;
    this.resetWindow();
    const { stopReason, durationMs, usage } = result;
    this.localDuration = durationMs === undefined;
    this.elapsedMs = durationMs ?? now - this.started;
    if (stopReason === "error" || stopReason === "aborted") {
      this.phase = stopReason;
      this.output = undefined;
      return;
    }
    this.phase = "done";
    // Pending and deferred messages may carry partial counts, not a receipt.
    if (stopReason !== "stop" && stopReason !== "length" && stopReason !== "toolUse") return;
    this.complete = true;
    if (usage?.input !== undefined && Number.isSafeInteger(usage.input) && usage.input >= 0) this.input = usage.input;
    const output = usage?.output;
    if (output !== undefined && Number.isSafeInteger(output) && output > 0) this.output = output;
    if (usage?.reasoning !== undefined && Number.isSafeInteger(usage.reasoning) && usage.reasoning >= 0) this.reasoning = usage.reasoning;
    if (this.output && Number.isFinite(this.elapsedMs) && this.elapsedMs > 0) {
      this.average = this.output * 1000 / this.elapsedMs;
    }
  }

  get status(): string {
    if (this.phase === "done") return this.average === undefined ? "n/a" : "avg";
    if (this.phase === "waiting") return "wait";
    return this.phase === "text" ? "streaming" : this.phase;
  }

  get reading() {
    const measured = this.average ?? this.usage?.at(performance.now());
    const rate = measured ?? this.live;
    if (rate === undefined) return undefined;
    return { value: rate.toFixed(1), estimated: measured === undefined };
  }

  get rate(): string | undefined {
    const reading = this.reading;
    if (!reading) return undefined;
    return `${reading.estimated ? "~" : ""}${reading.value} t/s`;
  }
}
