# Maintaining Pi Pace

## SDK compatibility

CI checks the minimum SDK (0.99.0), the lockfile version (1.11.0), 1.12.0 and latest. Only the lockfile job uploads a release artifact. Pin the minimum SDK's Pi dependencies together: its caret ranges otherwise resolve newer patches.

Pi 0.99.0 introduced [`provider_stream_event`](https://github.com/earendil-works/pi/pull/9901). On the preceding release, 0.87.1, the meter could run but the extension could not read a tier from a replayed OpenAI response. The Pi Web requirement refers to its embedded SDK, not the web app's version or browser UI support.

The SDK fixture in `tests/session.ts` redirects `process.env` for its lifetime. Close it before opening another fixture in the same process. Use separate processes for tests that need concurrent sessions.

A runner exposes no request ID shared by every hook. Pi Pace tracks one active request per session. Overlapping requests in one runner can supersede each other, and events without an ID cannot always be attributed. For Google, an ID identifies a response, not a chunk. If another raw frame arrives before a pending count is consumed, use estimates for the rest of the stream rather than guess the pairing. Frames known to belong to a different response do not invalidate a pending count.

## Model review

`npm run check:models` compares Pi's bundled OpenAI and Anthropic models, the `experimental.modes` entries from [models.dev](https://models.dev/api.json), and the local capability list. The scheduled job uses the latest SDK and reports additions and removals relative to [the reviewed differences](../scripts/reviewed-models.txt). A changed list fails the job for manual review. No model is called, and the extension never fetches this catalog.

The catalog includes routes with different authentication and billing semantics. Treat a new entry as a lead, not permission to send a paid tier. Check the provider documentation, Pi adapter and tests before changing `src/models.ts` or `src/processing.ts`. Review the diff before accepting a new baseline:

```sh
node scripts/check-models.ts --snapshot > .git/pace-catalog-review.txt
diff -u scripts/reviewed-models.txt .git/pace-catalog-review.txt
```

## Releases

1. Update the version in `package.json` and the lockfile, the changelog and both READMEs. Run `npm ci --ignore-scripts`, `npm run check`, `npm test`, `node benchmarks/usage.ts` and `npm run check:pack -- .git/release`. The last command verifies file contents and loads an isolated offline installation. Check the registry name and owner before documenting npm as an installation source.
2. First publication requires an npm account with permission to create the name. Check `npm whoami` and `npm view pi-pace` against the public registry. A 404 does not reserve the name. If it is taken, stop. From the checked artifact directory, verify `sha256sum -c SHA256SUMS` and publish the exact archive interactively with `npm publish ./pi-pace-VERSION.tgz --access public --tag latest --registry=https://registry.npmjs.org/`. Complete npm's browser challenge yourself. Do not share credentials. Keep the exact archive and checksums for the first GitHub release.
3. For subsequent releases, configure npm's [trusted publisher](https://docs.npmjs.com/trusted-publishers/) for `FuqingZh/pi-pace`, workflow `release.yml`, environment `npm`, with publish permission. Configure the GitHub environment's tag restrictions and reviewers. No npm token is stored in the repository. A tag push alone does not publish anything.
4. After CI passes, create and push the annotated `vX.Y.Z` tag at the reviewed commit. Dispatch **Publish Pi Pace** on that tag with its exact name as the confirmation input. For example: `gh workflow run release.yml --ref vX.Y.Z -f confirm=vX.Y.Z`. The workflow tests the SDK matrix, uses the lockfile job's single checked tarball, verifies ownership and version, publishes with OIDC, then compares the registry and GitHub downloads. If a version already exists it must match byte-for-byte. Never move a published tag or replace immutable npm content.
5. Verify `npm view pi-pace version repository.url`, `gh release view` and fresh installations from both sources in separate agent directories. If a registry cache is stale, verify it first; do not republish. A release built with a different npm version can produce different gzip bytes. Recover the original archive rather than trying to overwrite it.
