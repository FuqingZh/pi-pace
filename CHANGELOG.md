# Changelog

This project follows [Semantic Versioning](https://semver.org/). Before 1.0, breaking changes bump the minor version.

## 0.2.0 - 2026-12-27

- Install this release with `pi install git:github.com/FuqingZh/pi-speed@v0.2.0`. The unscoped npm package belongs to another project.
- Append `default` to a tier or display command to apply it now and save just that preference for new and reloaded sessions. Plain commands remain session-only.
- Complete the optional suffix in Pi CLI and show saved defaults in `/speed` when they differ from the session.

## 0.1.0 - 2026-12-27

- Show live token throughput for text and generated tool arguments, then the last response's average in Pi's native status bar.
- Use `/speed` to choose Standard, Fast or Ultrafast for eligible models, or hide the display without changing the tier.
- Distinguish the requested tier from the provider's report. A ChatGPT OAuth `default` receipt does not establish a downgrade.
