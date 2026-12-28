# Changelog

This project follows [Semantic Versioning](https://semver.org/). Before 1.0, breaking changes bump the minor version.

## 0.3.0 - 2026-12-28

First release as Pi Pace (formerly pi-speed) and first publication on npm as `pi-pace`.

- Rename the package and status key to `pi-pace`. **Breaking:** use `/pace` instead of `/speed`. Read legacy settings only when `pace.json` is absent.
- Save model and provider defaults, remove scoped rules with `inherit`, and complete scopes in Pi CLI.
- Show the visible text span and estimate separately from the overall response rate. Compare the last 256 attempts with `/pace stats`.
- Read Anthropic Fast receipts and show reviewed text price ratios for eligible API-key requests without modifying costs.
- Add isolated package tests, model change reports, SDK compatibility CI and a manually approved release workflow.

## 0.2.0 - 2026-12-27

- Install this release with `pi install git:github.com/FuqingZh/pi-pace@v0.2.0`. The unscoped npm package belongs to another project.
- Append `default` to a tier or display command to apply it now and save just that preference for new and reloaded sessions. Plain commands remain session-only.
- Complete the optional suffix in Pi CLI and show saved defaults in `/speed` when they differ from the session.

## 0.1.0 - 2026-12-27

- Show live token throughput for text and generated tool arguments, then the last response's average in Pi's native status bar.
- Use `/speed` to choose Standard, Fast or Ultrafast for eligible models, or hide the display without changing the tier.
- Distinguish the requested tier from the provider's report. A ChatGPT OAuth `default` receipt does not establish a downgrade.
