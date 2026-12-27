# Use Pi's extension API and native status area

Accepted 2026-12-26

Pi CLI and Pi Web need to show a speed reading alongside other extensions. A user should be able to try one package, reload it, and remove it without installing a service or changing the rest of the interface.

Ship a standalone TypeScript extension. Pi supplies the SDK and loads the source. The extension owns one `/speed` command and one status entry. It does not replace the footer or add messages to the conversation. [Pi Web's extension UI](https://github.com/agegr/pi-web/blob/v0.25.0/docs/extensions.md) puts status text below the composer, where a short reading stays visible even on a narrow screen. A widget would require opening another panel.

## What survives a reload?

A mode belongs to a session, not a process or a project. Process-wide state could apply a paid setting to the wrong session. Persisting every command would also turn a one-off choice into a future default. A reload therefore reads the user's defaults again and discards the old meter and selection.

An explicit `default` suffix saves only the named preference. A generic “save everything” action could turn a temporary paid tier into a default while the user only meant to hide the meter. A command also works without a desktop keyboard. CLI and Web sessions can share an agent directory, so each writer takes an exclusive staging file, reads the latest settings and atomically replaces the file before changing the session. A failed write must not leave a paid mode active by surprise.

The only repeating timer highlights a dot while a visible meter waits for a sample. It must stop even when a turn ends without a final message. Identical status updates normally cost nothing, but an explicit `/speed show` resends the reading: a newly connected Web client may have missed the original notification.

## Why keep TypeScript source?

- A fork of a tier switcher would still need the streaming, UI and reload lifecycle. The [Diego](https://github.com/diegopetrucci/pi-extensions/tree/b0fa031a91fbc31f2e2e3d8a39813b2918e07573/extensions/fast) and [JVM](https://github.com/jvm/pi-mono/tree/f1087d2595a5b9cf224421191289134e83561f9f/packages/pi-fast) extensions informed the design. Maintaining a separate implementation avoids an upstream merge dependency and lets the package run without telemetry.
- Precompiling JavaScript could reduce the first-load cost. In an early SDK 1.11.0 experiment, edits to both `.mjs` and `.cjs` entries left the old command visible after reload. That was a prototype observation, not a general claim about JavaScript loaders. The [TypeScript reload test](../../benchmarks/reload.ts) checks both the entry and an imported module.
- A separate process would isolate memory but require process supervision and an event protocol. [Reload measurements](../benchmarks.md#reloading-edited-source) show that much of the resident memory returns while the session is still open. The extension should not force GC or clear a shared compiler cache.

Revisit the loading strategy if a supported host can reliably reload edited JavaScript and cold startup remains costly, or if repeated reloads retain old session objects after idle recovery. Compare equivalent hosts and cache states first.
