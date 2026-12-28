// Maintenance only. Nothing in the installed extension imports this script.
import { readFileSync } from "node:fs";
import { capabilities } from "../src/models.ts";
import { referencePrices } from "../src/prices.ts";
import { sandbox } from "../tests/sandbox.ts";

type Cost = { input?: number; output?: number };
type Remote = { cost?: Cost; experimental?: { modes?: Partial<Record<"fast" | "ultrafast", { cost?: Cost }>> } };
type Catalog = Record<string, { models: Record<string, Remote> }>;
const providers = ["openai", "anthropic"] as const;
const tiers = ["fast", "ultrafast"] as const;

function ratio(base?: Cost, tier?: Cost) {
  if (!base?.input || !base.output || !tier?.input || !tier.output) return;
  const factor = tier.input / base.input;
  if (factor === tier.output / base.output) return factor;
}

async function review() {
  const response = await fetch("https://models.dev/api.json", { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Catalog unavailable: HTTP ${response.status}`);
  const catalog = await response.json() as Catalog;
  const box = sandbox();
  const changes: string[] = [];
  try {
    // Never inspect the developer's Pi credentials or custom model list.
    process.env = box.env;
    const { ModelRuntime } = await import("@earendil-works/pi-coding-agent");
    const runtime = await ModelRuntime.create({ authPath: box.cwd + "/auth.json", allowModelNetwork: false });
    try {
      for (const provider of providers) {
        const remote = catalog[provider]?.models;
        if (!remote || !Object.keys(remote).length) throw new Error(`No catalog for ${provider}`);
        const sdk = new Set(runtime.getModels(provider).map(model => model.id));
        const ids = new Set([...sdk, ...Object.keys(remote), ...capabilities.keys()]);
        for (const id of ids) {
          const local = id.startsWith("claude-") === (provider === "anthropic") ? capabilities.get(id) : undefined;
          const key = `${provider}/${id}`;
          if (sdk.has(id) !== !!local) changes.push(`${key} ${local ? "not in Pi" : "Pi model outside allowlist"}`);
          for (const tier of tiers) {
            const model = remote[id];
            const entry = model?.experimental?.modes?.[tier];
            const supported = tier === "fast" ? !!local : local === tier;
            if (supported !== !!entry) changes.push(`${key} ${tier}: ${entry ? "catalog only" : "local only"}`);
            if (!supported) continue;
            const current = ratio(model?.cost, entry?.cost);
            const price = referencePrices.get(id)?.[tier];
            if (price !== current) changes.push(`${key} ${tier} price: ${price ?? "unknown"} -> ${current ?? "unknown"}`);
          }
        }
      }
    } finally {
      await runtime.dispose();
    }
  } finally {
    box.cleanup();
  }
  return changes.sort();
}

const current = await review();
if (process.argv.includes("--snapshot")) {
  console.log(current.join("\n"));
} else {
  const reviewed = readFileSync(new URL("./reviewed-models.txt", import.meta.url), "utf8").trim().split("\n").filter(Boolean);
  const changes = [...current.filter(line => !reviewed.includes(line)).map(line => "+ " + line),
    ...reviewed.filter(line => !current.includes(line)).map(line => "- " + line)];
  for (const line of changes) console.log(JSON.stringify(line));
  console.log(`${current.length} catalog differences, ${changes.length} changes to review. No runtime changes applied.`);
  if (changes.length) process.exitCode = 1;
}
