import type { Meter } from "./metrics.ts";
import type { Mode } from "./models.ts";

const limit = 256;
type Outcome = "completed" | "aborted" | "error" | "incomplete";
type Row = {
  model: string;
  tier: Mode | "skipped";
  outcome: Outcome;
  output?: number;
  reasoning?: number;
  firstText?: number;
  average?: number;
};

function median(values: number[]): number | undefined {
  if (!values.length) return;
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid] : (values[mid - 1]! + values[mid]!) / 2;
}

function distribution(rows: Row[], key: "firstText" | "average") {
  const values: number[] = [];
  for (const row of rows) {
    const n = row[key];
    if (n !== undefined && Number.isFinite(n) && n >= 0) values.push(n);
  }
  values.sort((a, b) => a - b);
  return { n: values.length, median: median(values), peak: values.at(-1), p95: values[Math.ceil(values.length * 0.95) - 1] };
}

function total(rows: Row[], key: "output" | "reasoning") {
  const values = rows.flatMap(row => row[key] ?? []);
  if (!values.length) return "n/a";
  return values.reduce((sum, n) => sum + n, 0) + " (n=" + values.length + ")";
}

const rate = (n?: number) => n === undefined ? "n/a" : n.toFixed(1) + " t/s";
const time = (n?: number) => n === undefined ? "n/a" : Math.round(n) + " ms";

// Retain scalars, never the request, response, meter, content or session context.
export class SessionStats {
  private rows: Row[] = [];
  private count = 0;

  add(model: string, tier: Row["tier"], meter: Meter) {
    const outcome = meter.complete ? "completed" : meter.phase === "aborted" || meter.phase === "error" ? meter.phase : "incomplete";
    this.rows[this.count++ % limit] = { model, tier, outcome, output: meter.output, reasoning: meter.reasoning,
      firstText: meter.complete ? meter.firstTextMs : undefined, average: meter.average };
  }

  report(): string {
    const rows = this.rows;
    if (!rows.length) return "No requests recorded in this session yet.";
    const counts = { completed: 0, aborted: 0, error: 0, incomplete: 0 };
    const groups = new Map<string, Row[]>();
    for (const row of rows) {
      counts[row.outcome]++;
      const label = row.model + " · " + row.tier;
      const group = groups.get(label) ?? [];
      group.push(row);
      groups.set(label, group);
    }
    const latency = distribution(rows, "firstText");
    const rates = distribution(rows, "average");
    const lines = [
      `Session: last ${rows.length} of ${this.count} requests`,
      `Completed: ${counts.completed} · aborted: ${counts.aborted} · errors: ${counts.error} · incomplete: ${counts.incomplete}`,
      `Reported output: ${total(rows, "output")} · reasoning: ${total(rows, "reasoning")}`,
      `First text (n=${latency.n}): median ${time(latency.median)} · P95 ${time(latency.p95)}`,
      `Overall (n=${rates.n}): median ${rate(rates.median)} · peak ${rate(rates.peak)}`,
      "Model · requested mode (valid averages/requests): median",
    ];
    for (const [label, group] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
      const summary = distribution(group, "average");
      lines.push(`${label} (${summary.n}/${group.length}): ${rate(summary.median)}`);
    }
    return lines.join("\n");
  }
}
