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

A new stable `vX.Y.Z` tag starts [Publish Pi Pace](../.github/workflows/release.yml). The only publication approval is the GitHub `npm` environment review. Merging into `main` runs CI, not a release.

1. Update the version in `package.json`, the lockfile and both READMEs. Add a nonempty `## X.Y.Z - YYYY-MM-DD` section to `CHANGELOG.md`. That section becomes the GitHub release notes.
2. After CI passes on `main`, create an annotated tag at the reviewed commit and push just that tag. The workflow runs the SDK matrix again. Only the lockfile job uploads the tested tarball and `SHA256SUMS`.
3. In the Actions run, check the commit, version, notes and SHA-256 in the job summary. Download `checked-release` if needed. Select **Review deployments → npm → Approve and deploy**. Reject the deployment if anything differs.
4. The approved job checks that the tag still points to the reviewed commit on `main`. It publishes the exact archive via npm OIDC with provenance, checks npm's download and `latest`, then publishes and verifies the GitHub release. No local session needs to stay open.

To rehearse, run `gh workflow run release.yml --ref main`. This builds and inspects the package without entering the environment, requesting an OIDC token or publishing. It cannot verify npm's trust configuration. Do not dispatch historical versions of the workflow.

If npm succeeds but GitHub fails, rerun the failed job with the same artifact. An existing npm version must still be latest and match byte-for-byte. Never move a published tag, rebuild a different archive for the same version or overwrite existing assets. Recover the original archive if the artifact expires.

### Approval and authentication

Keep the GitHub `npm` environment restricted to **tags** matching `v*.*.*`, with `FuqingZh` as the required reviewer. Allow self-review for this single-maintainer repository and disable admin bypass. Review the release workflow itself before approving a tag.

Bind npm's [trusted publisher](https://docs.npmjs.com/trusted-publishers/) to the exact repository, workflow filename and environment. This is a one-time maintainer action with npm 2FA:

```sh
npm trust github pi-pace --repo=FuqingZh/pi-pace --file=release.yml --env=npm --allow-publish
```

Use direct publish permission, not staging alone. Do not add an npm token to GitHub. If a binding already exists, inspect it with `npm trust list pi-pace` before changing anything.
