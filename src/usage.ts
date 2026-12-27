import { record } from "./processing.ts";

export const intervalMs = 500;
const maxAgeMs = 2 * intervalMs;

export interface Snapshot {
  id: string;
  output: number;
  at: number;
}

// Only GenerateContent exposes a verified candidate-only counter on raw text
// chunks. Pi's mutable partial.usage can already contain the terminal receipt.
export function candidateSnapshot(data: unknown, at: number): Snapshot | undefined {
  if (!record(data) || typeof data.responseId !== "string" || !data.responseId) return;
  if (!Array.isArray(data.candidates) || data.candidates.length !== 1) return;
  const candidate = data.candidates[0];
  if (!record(candidate) || candidate.finishReason != null || !record(candidate.content)) return;
  const parts = candidate.content.parts;
  if (!Array.isArray(parts) || parts.length !== 1) return;
  const part = parts[0];
  if (!record(part) || part.thought || part.functionCall || typeof part.text !== "string" || !part.text) return;
  if (!record(data.usageMetadata)) return;
  const output = data.usageMetadata.candidatesTokenCount;
  if (typeof output !== "number" || !Number.isSafeInteger(output) || output <= 0) return;
  return { id: data.responseId, output, at };
}

export class UsageWindow {
  private base?: Snapshot;
  private last?: Snapshot;
  private rate?: number;

  reset(): void {
    this.base = this.last = undefined;
    this.rate = undefined;
  }

  observe(point: Snapshot): void {
    const { base, last } = this;
    if (!base || !last || point.id !== last.id || point.output < last.output || point.at < last.at) {
      this.reset();
      this.base = this.last = point;
      return;
    }
    // Repeated receipts must not extend freshness or shift the denominator.
    if (point.output === last.output) return;
    this.last = point;
    const elapsed = point.at - base.at;
    if (elapsed < intervalMs) return;
    this.rate = elapsed <= maxAgeMs ? (point.output - base.output) * 1000 / elapsed : undefined;
    this.base = point;
  }

  at(now: number): number | undefined {
    if (!this.base || now < this.base.at || now - this.base.at > maxAgeMs) return;
    return this.rate;
  }
}
