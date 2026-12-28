import test from "node:test";
import assert from "node:assert/strict";
import { decide, reportedTier, rewrite } from "../src/processing.ts";

const model = {
  provider: "openai", api: "openai-responses", id: "gpt-6.3-astra", baseUrl: "https://api.openai.com/v1",
};

test("standard never adds a tier; fast depends on authentication", () => {
  assert.ok("reason" in decide("standard", model, false));
  assert.deepEqual(decide("fast", model, true), { tier: "priority" });
  assert.deepEqual(decide("fast", model, false), { tier: "fast" });
  assert.ok("reason" in decide("fast", model, undefined));
  assert.ok("reason" in decide("fast", undefined, false));
});

test("an unknown model, proxy or mismatched API cannot opt in", () => {
  for (const patch of [
    { id: "gpt-6.3-astra-healthcare" }, { api: "openai-completions" },
    { provider: "proxy" }, { baseUrl: "https://api.openai.com/v1/other" },
    { id: "claude-opus-5" },
  ]) assert.ok("reason" in decide("fast", { ...model, ...patch }, false));
});

test("Codex accepts OAuth only, Ultrafast requires eligible direct API key", () => {
  const codex = { ...model, provider: "openai-codex", api: "openai-codex-responses",
    baseUrl: "https://chatgpt.com/backend-api/" };
  assert.deepEqual(decide("fast", codex, true), { tier: "priority" });
  assert.ok("reason" in decide("fast", codex, false));
  const eligible = { ...model, id: "gpt-6.2-astra" };
  assert.deepEqual(decide("ultrafast", eligible, false), { tier: "ultrafast" });
  assert.ok("reason" in decide("ultrafast", eligible, true));
  assert.ok("reason" in decide("ultrafast", model, false));
  assert.ok("reason" in decide("ultrafast", { ...eligible, baseUrl: "" }, false));
});

test("request changes preserve reasoning and never mutate shared payloads", () => {
  const p = Object.freeze({ model: model.id, reasoning: { effort: "high" }, stream: true });
  assert.deepEqual(rewrite(p, model.id, "priority"), { payload: { ...p, service_tier: "priority" } });
  for (const value of [null, [], {}, { model: "other" }, { ...p, service_tier: "flex" },
    { ...p, service_tier: undefined }, { ...p, speed: "normal" },
    { ...p, reasoning: { experimental: { persistent: true } } }]) {
    assert.ok("reason" in rewrite(value, model.id, "priority"));
  }
});

test("Claude preserves other betas and refuses malformed inputs", () => {
  const claude = { provider: "anthropic", api: "anthropic-messages", id: "claude-opus-5",
    baseUrl: "https://api.anthropic.com" };
  assert.deepEqual(decide("fast", claude, false), { tier: "anthropic-fast" });
  assert.ok("reason" in decide("fast", claude, true));
  assert.ok("reason" in decide("fast", claude, undefined));
  const p = { model: claude.id, betas: Object.freeze(["original"]) };
  const expected = { model: claude.id, speed: "fast", betas: ["original", "fast-mode-2026-02-01"] };
  for (const betas of [p.betas, expected.betas]) {
    assert.deepEqual(rewrite({ ...p, betas }, claude.id, "anthropic-fast"), { payload: expected });
  }
  assert.ok("reason" in rewrite({ ...p, betas: 1 }, claude.id, "anthropic-fast"));
});

test("tier is evidence only from a terminal provider event", () => {
  const response = { service_tier: "default" };
  assert.equal(reportedTier({ type: "response.completed", response }), "default");
  for (const service_tier of ["priority", "fast", "ultrafast"]) {
    assert.equal(reportedTier({ type: "response.done", response: { service_tier } }), service_tier);
  }
  assert.equal(reportedTier({ type: "response.created", response }), undefined);
  assert.equal(reportedTier({ type: "response.done", response: {} }), undefined);
  assert.equal(reportedTier({ type: "response.completed", response: { service_tier: "\n" } }), undefined);
});
