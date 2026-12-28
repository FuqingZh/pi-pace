# Keep paid processing opt-in and separate from reporting

Accepted 2026-12-27

A tier can consume extra quota. The same model name can also appear behind a proxy, API key or subscription login with different accepted fields. A user's choice is not evidence that a provider honored it.

Standard means this extension adds nothing. It does not remove another client's settings. Users can opt in per session or set an explicit default. Recheck the route, authentication and exact model at request time. Preserve existing speed fields and skip conflicting payloads rather than trying to win a race with another extension.

If a selection is unavailable, reject it without changing the previous choice. If the active mode loses eligibility, return to Standard. Automatically substituting another paid tier or retrying a rejected request at a different price would spend quota without a new decision.

## One saved tier

A saved Standard choice should stop Pi Pace from requesting acceleration in the current session and on the next start. Provider and model exceptions made that promise impossible: a more specific Fast rule could survive the change. Clearing all exceptions instead could erase a deliberate Standard restriction the next time the user enables Fast. Use one saved tier and allow temporary session choices. Reject configurations with unknown fields as a whole rather than silently dropping a possible restriction.

Reconsider scoped preferences only if recurring workflows require different tiers automatically and users can reliably predict and revoke paid choices across models.

## Three different claims

- The bolt indicates the selected mode. Changing it cannot affect an in-flight request.
- The injection record belongs to the request that passed through our hook. A later hook can still change the payload.
- Only the provider's own report can populate the reported tier. An SDK cost estimate, request fallback or observed speedup is not a substitute.

Keeping these separate means the UI can show an apparently contradictory selection and report. That is preferable to falsely confirming a charge or downgrade. The [compatibility evidence](../fast-mode.md) explains why ChatGPT OAuth needs particular care. The extension does not redirect requests to a different backend or send paid probes to discover capabilities.

The [allowlist](../../src/models.ts) deliberately excludes unknown aliases and future model names. Extend it after checking the specific provider, model, endpoint and auth combination, including conflicts and failure cases in the [request tests](../../tests/processing.test.ts). Revisit the confirmation UI only if a provider documents a per-request signal for the route in question and its success, fallback and missing-field cases can be verified.
