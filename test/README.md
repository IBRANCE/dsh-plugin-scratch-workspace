# Tests

Everything the plugin promises, checked without a running profile first.

| File | What it covers | Run |
| --- | --- | --- |
| `host-harness.mjs` | Scratch-root resolution (`$DSH_SCRATCH_ROOT`, home default, symlink canonicalization, forbidden roots), TTL-override resolution (`$DSH_SCRATCH_TTL_MS` numeric, zero, and ignored invalid values), and the startup globals the Host taps into `index.html` — the root always, the override only when configured — including `<` escaping and idempotence. | `node test/host-harness.mjs` |
| `harness.cjs` | The Client bundle's real contract against fake `sessions` / `workspaces` / `uiWorkspace` services: the `startSession` override on every plain New Session call, pass-through for named-Workspace and option-carrying calls, the create-then-register order, one Session per click, the double-click guard, the boot-global fast path, the folder-chooser fallback with browser memory, the cancelled-chooser no-op, the shipped-action fallback on scratch failure, restore on dispose, the override-only TTL contract (including ignoring an old Host's legacy global), and the expired-scratch sweep — which Workspaces it removes, and which it must spare (inside the TTL, outside the root, lookalike name, running Session, viewed Session, undatable, pre-baseline). | `node test/harness.cjs lib/client.js` |
| `manifest.mjs` | The package Plugin Manager reads without activating it: manifest fields (`dsh.bundle.patch`, `dsh.client.platform`, `engines.dsh`), the bundle patch's single row naming this package, locale files with exported titles, descriptions, existing detail documents, the icon's SVG bounds and size limit, and `files` covering every runtime file a packed install needs. | `node test/manifest.mjs` |
| `live-e2e.py` | The whole path in a real browser against a running `dsh web`: New Session yields a scratch directory on disk, a Workspace row, and an open Session with a composer — the footer action is gone — and no console error. | `python3.11 test/live-e2e.py "<url-with-token>"` |

`harness.cjs` reads the Client bundle through a stubbed `window.__ModuleLoader__`,
`localStorage`, and Cordis context, so it runs the same file the browser
receives. The fake `workspaces.create` deliberately refuses a path that no
`sessions.create` has materialized yet, which pins the ordering the Host
requires.
