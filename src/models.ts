export type Mode = "standard" | "fast" | "ultrafast";

export function isMode(value: unknown): value is Mode {
  return value === "standard" || value === "fast" || value === "ultrafast";
}

// Capabilities, not entitlements. A supported model can still be on an ineligible route.
export const capabilities = new Map<string, "fast" | "ultrafast">([
  ["gpt-6.3-astra", "fast"],
  ["gpt-6.2-astra", "ultrafast"],
  ["gpt-6.2-sol", "ultrafast"],
  ["gpt-6.1-sol", "ultrafast"],
  ["gpt-6.1-terra", "fast"],
  ["gpt-6-astra", "ultrafast"],
  ["gpt-6-sol", "fast"],
  ["gpt-6-luna", "fast"],
  ["gpt-5.6-sol", "fast"],
  ["claude-opus-5", "fast"],
  ["claude-opus-5-5", "fast"],
  ["claude-fable-5-2", "fast"],
  ["claude-mythos-5-2", "fast"],
]);
