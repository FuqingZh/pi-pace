import type { Tier } from "./processing.ts";

// Reviewed models.dev snapshot, 2026-12-28. Both text input and output ratios
// must agree. No extrapolation to cached tokens, subscriptions or new models.
export const referencePrices = new Map<string, { fast: number; ultrafast?: number }>([
  ["gpt-6.3-astra", { fast: 2 }],
  ["gpt-6.2-astra", { fast: 2 }],
  ["gpt-6.2-sol", { fast: 2 }],
  ["gpt-6.1-sol", { fast: 2, ultrafast: 6 }],
  ["gpt-6.1-terra", { fast: 2 }],
  ["gpt-6-astra", { fast: 2, ultrafast: 6 }],
  ["gpt-6-sol", { fast: 2 }],
  ["gpt-6-luna", { fast: 2 }],
  ["gpt-5.6-sol", { fast: 2 }],
  ["claude-opus-5", { fast: 2 }],
  ["claude-opus-5-5", { fast: 2 }],
  ["claude-fable-5-2", { fast: 2 }],
]);

export function priceReference(modelId: string, tier: Tier, oauth: boolean) {
  if (oauth || tier === "priority") return;
  return referencePrices.get(modelId)?.[tier === "ultrafast" ? "ultrafast" : "fast"];
}
