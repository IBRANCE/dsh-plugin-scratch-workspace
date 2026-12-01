# Tests

Everything the plugin promises, checked without a running profile first.

| File | What it covers | Run |
| --- | --- | --- |
| `host-harness.mjs` | Scratch-root resolution (`$DSH_SCRATCH_ROOT`, home default, symlink canonicalization, forbidden roots), TTL-override resolution (`$DSH_SCRATCH_TTL_MS` numeric, zero, and ignored invalid values), and the startup globals the Host taps into `index.html` — the root always, the override only when configured — including `<` escaping and idempotence. | `node test/host-harness.mjs` |
| `harness.cjs` | The Client bundle's real contract against fake `sessions` / `workspaces` / `uiWorkspace` services: the `startSession` override on every plain New Session call, pass-through for named-Workspace and option-carrying calls, the create-then-register order, one Session per click, the double-click guard, the boot-global fast path, the folder-chooser fallback with browser memory, the cancelled-chooser no-op, the shipped-action fallback on scratch failure, restore on dispose, the override-only TTL contract (including ignoring an old Host's legacy global), and the expired-scratch sweep — which Workspaces it removes, and which it must spare (inside the TTL, outside the root, lookalike name, running Session, viewed Session, undatable, pre-baseline) — including the cross-root cases that used to escape it (a hand-picked root and a root recorded when its directory was created, both stale after the Host publishes a different root). | `node test/harness.cjs lib/client.js` |
| `manifest.mjs` | The package Plugin Manager reads without activating it: manifest fields (`dsh.bundle.patch`, `dsh.client.platform`, `engines.dsh`), the bundle patch's single row naming this package, locale files with exported titles, descriptions, existing detail documents, the icon's SVG bounds and size limit, and `files` covering every runtime file a packed install needs. | `node test/manifest.mjs` |
| `live-e2e.py` | The whole path in a real browser against a running `dsh web`: New Session yields a scratch directory on disk, a Workspace row, and an open Session with a composer — the footer action is gone — and no console error. | `python3.11 test/live-e2e.py "<url-with-token>"` |
| `live-e2e-uninstalled.py` | The negative half of uninstall, run after `dsh plugin --profile <name> remove`: the page publishes no scratch root, no scratch directory is created, the composer still works, and the console stays clean. | `python3.11 test/live-e2e-uninstalled.py "<url>" <scratch-root>` |

`harness.cjs` reads the Client bundle through a stubbed `window.__ModuleLoader__`,
`localStorage`, and Cordis context, so it runs the same file the browser
receives. The fake `workspaces.create` deliberately refuses a path that no
`sessions.create` has materialized yet, which pins the ordering the Host
requires.

## End-to-end on an isolated profile

The live checks run against a throwaway profile so they cannot touch the profile
you actually use. `dsh plugin` forwards to pnpm and also registers the bundle,
so it is the CLI equivalent of **Plugins → Add plugin**:

```sh
export DSH_HOME=/tmp/dsh-e2e-home
dsh --profile e2e --from-default-profile web --help   # create the profile, serve nothing
dsh plugin --profile e2e add "$PWD"                    # install this bundle
DSH_SCRATCH_ROOT=/tmp/dsh-e2e-home/scratch dsh e2e --no-open --port 0 &
# then, with the printed http://...?token=... URL:
python3.11 test/live-e2e.py "<url>" /tmp/dsh-e2e-home/scratch

dsh plugin --profile e2e remove dsh-plugin-no-workspace
DSH_SCRATCH_ROOT=/tmp/dsh-e2e-home/scratch dsh e2e --no-open --port 0 &
python3.11 test/live-e2e-uninstalled.py "<url>" /tmp/dsh-e2e-home/scratch
```

The last check is the negative half of uninstall: the page must publish no
scratch root and New Session must stop creating scratch directories.