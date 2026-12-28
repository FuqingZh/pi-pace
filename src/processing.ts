import { capabilities, type Mode } from "./models.ts";

type Model = { id: string; provider: string; api: string; baseUrl: string };
export type Tier = "fast" | "priority" | "ultrafast" | "anthropic-fast";
export type Decision = { tier: Tier } | { reason: string };

export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function decide(mode: Mode, model: Model | undefined, oauth: boolean | undefined): Decision {
  if (mode === "standard") return { reason: "standard" };
  if (!model) return { reason: "no model selected" };
  const { provider, api, id } = model;
  const url = model.baseUrl?.replace(/\/$/, "");
  const capability = capabilities.get(id);
  if (!capability) return { reason: "model not on the acceleration allowlist" };
  if (oauth === undefined) return { reason: "authentication could not be verified" };

  const direct = provider === "openai" && api === "openai-responses" &&
    url === "https://api.openai.com/v1";
  if (mode === "ultrafast") {
    if (capability !== "ultrafast" || !direct || oauth) {
      return { reason: "ultrafast requires an eligible model and a direct OpenAI API key" };
    }
    return { tier: "ultrafast" };
  }
  if (id.startsWith("claude-")) {
    if (provider !== "anthropic" || api !== "anthropic-messages" || url !== "https://api.anthropic.com") {
      return { reason: "fast requires the direct Anthropic Messages API" };
    }
    if (oauth) return { reason: "fast requires an Anthropic API key" };
    return { tier: "anthropic-fast" };
  }
  const codex = provider === "openai-codex" && api === "openai-codex-responses" &&
    url === "https://chatgpt.com/backend-api" && oauth;
  if (!direct && !codex) return { reason: "unsupported OpenAI route or authentication" };
  return { tier: oauth ? "priority" : "fast" };
}

type Rewrite = { payload: Record<string, unknown> } | { reason: string };

export function rewrite(payload: unknown, modelId: string, tier: Tier): Rewrite {
  if (!record(payload) || payload.model !== modelId) return { reason: "Model mismatch" };
  if ("service_tier" in payload || "speed" in payload) return { reason: "Existing tier preserved" };
  const experimental = record(payload.reasoning) ? payload.reasoning.experimental : undefined;
  if (record(experimental) && experimental.persistent != null) {
    return { reason: "Persistent reasoning" };
  }
  if (tier !== "anthropic-fast") return { payload: { ...payload, service_tier: tier } };

  const beta = "fast-mode-2026-02-01";
  const betas = payload.betas === undefined ? [] : payload.betas;
  if (!Array.isArray(betas) || betas.some(item => typeof item !== "string")) {
    return { reason: "Invalid Anthropic betas" };
  }
  return { payload: { ...payload, speed: "fast", betas: betas.includes(beta) ? betas : [...betas, beta] } };
}

export function anthropicSpeed(usage: unknown) {
  if (record(usage) && (usage.speed === "fast" || usage.speed === "standard")) return usage.speed;
}

// Only trust the provider's terminal event, never a request-side SDK fallback.
export function reportedTier(data: unknown): string | undefined {
  if (!record(data) || !record(data.response)) return;
  if (data.type !== "response.completed" && data.type !== "response.done" &&
      data.type !== "response.incomplete") return;
  const tier = data.response.service_tier;
  if (typeof tier === "string" && /^[a-z0-9_-]{1,32}$/i.test(tier)) return tier;
}
