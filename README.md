# dsh-plugin-no-workspace

New Sessions in the DSH Web GUI default to **no workspace**: clicking New Session
— or pressing Cmd/Ctrl+N — starts a Session in a freshly created scratch
directory under the home, with no directory picker and no Workspace choice. There
is no dedicated button; the shipped New Session entry points simply stop asking.

A scratch Workspace that goes idle for an hour has its registration swept, so its
Sessions return to Ungrouped.

## Install

The plugin ships as a DSH bundle from GitHub; it is not on npm. It needs DSH
`0.2.3-alpha.2` or a later `0.2.x` (see `engines.dsh`), `pnpm` on `PATH`, and —
for the Git routes — access to github.com.

**From the Web GUI (recommended).** Select **Plugins → Add plugin**, paste the
repository address, and choose **Install**:

```text
https://github.com/IBRANCE/dsh-plugin-scratch-workspace
```

The bundle is enabled automatically, and the shipped Web profile applies it
without a restart.

**From a checkout.** `git clone` the repository, then add the absolute path of
the checkout through **Add plugin**, or run
`dsh plugin --profile web add <path>` and restart `dsh web`. The profile links
the checkout, so a later `git pull` is picked up at the next composition.

The full walkthrough — requirements, verification, configuration, update,
uninstall, and troubleshooting — is in [docs/INSTALL.md](docs/INSTALL.md)
(English) and [docs/INSTALL.zh.md](docs/INSTALL.zh.md) (中文).

`plugin_manager` installs the same bundle with
`{ action: "install_bundle", target: "<absolute path>" }`. The bundle patch
inserts the `no-workspace-session` row; do not add that row manually as well,
or the profile ends up with two.

## Why the plugin exists

The browser cannot discover this machine's home directory, and this deployment's
directory picker serves the OS dialog only — no listing, no `createDirectory`.
Three facts make the feature work without any per-session choice:

- A Session header, and every storage backend that keys off it, require an
  **absolute** cwd. `~` is rejected.
- `session.create` calls `mkdir(cwd, { recursive: true })` before the Agent is
  born, so requesting a not-yet-existing directory creates it.
- A Session with no Workspace registration opens on the "Choose workspace" hero,
  which has **no composer**. Registering the scratch directory as a Workspace is
  what puts a usable composer on screen.

So the Host half resolves the scratch root once and publishes it to the page, and
the Client half asks the Session service for a fresh child of it.

## Host half — `lib/index.js`

- Resolves the root to a canonical absolute path: `$DSH_SCRATCH_ROOT` when set,
  else `~/.dsh/scratch`. The path is `fs.realpath`-canonicalized as far as it
  exists, because the Workspace registry stores canonical paths and the page
  matches scratch directories against this root by prefix. `/` and the bare home
  directory are refused.
- Publishes it as the startup global `window.__DSH_NO_WORKSPACE_ROOT__` by
  tapping the index HTML. `inject: ['webServer']` makes the row wait for the Web
  carrier instead of contributing nothing when it activates first.
- Publishes `window.__DSH_NO_WORKSPACE_TTL_OVERRIDE_MS__` in the same script
  **only** when this deployment sets `$DSH_SCRATCH_TTL_MS`. The default lives in
  the Client half, where the sweep runs; the Host only announces an override, so
  no value is restated (or kept in sync) here.
- Creates nothing on boot: an unused profile leaves no empty folder behind.

## Client half — `lib/client.js`

Every shipped New Session entry point — the sidebar button, the brand row, the
desktop title-bar control, and the `session.new` command behind Cmd/Ctrl+N —
reaches `uiWorkspace.startSession()` with **no arguments**. The plugin overrides
that one method at the service instance and restores it on unload:

1. A call with no `workspaceId` **and** no `options` is a plain New Session: it
   resolves the scratch root and performs the scratch flow below.
2. A call naming a Workspace (the "+" on a Workspace row) is passed through
   unchanged.
3. A call carrying `options` (an Agent preset, an initial prompt, a schedule) is
   passed through unchanged — those programmatic callers are not "a plain New
   Session".

The scratch flow:

1. `sessions.create({ cwd: <root>/s-<base36>-<rand6> })` — the only primitive
   available here that creates a directory, and it does so recursively. A
   Workspace can only be registered over a directory that already exists, so
   this call has to come first.
2. `workspaces.create({ path: cwd })` — registers the directory so the sidebar
   shows a row for it and the composer appears. Idempotent on reopen.
3. `uiWorkspace.openWorkspace(workspaceId)` — the shipped flow. It creates the
   blank Session this click opens, and it is the only route that makes the
   Session a **Workspace member** (the Host attaches membership on a
   Workspace-keyed creation; a cwd-keyed one is not attached). Without a member
   Session the panel stops at the "Choose workspace" hero again.

Step 1 leaves one hidden blank Session per click: it exists only to materialize
the directory and is never attached to the Workspace, so the sidebar does not
list it. (On a deployment whose directory picker implements `createDirectory`,
that throwaway Session could be skipped; the native picker does not.)

If the page never received the startup global (a static deployment, or an older
Host), the first New Session asks for one folder through the OS dialog and
remembers it in `localStorage` for that browser. Cancelling creates nothing.

If the scratch flow itself fails, the error is logged and the click falls back to
the shipped behaviour — a Session in the current or most recent Workspace — so
New Session never becomes a dead button.

### Expiring idle scratch Workspaces

Step 2 is why a New Session leaves something behind: every scratch Session owns a
sidebar group forever. The Client half therefore sweeps the Workspaces it created
and removes the registration of any that has gone idle for the TTL — one hour
by default — which is the only cleanup DSH supports without destroying history:

- The action is `workspaces.delete(workspaceId)`, exactly what the sidebar's own
  Delete does. The **directory and the Session log stay**; the Session simply
  moves to **Ungrouped**.
- A Workspace is only a candidate when its path sits **directly under a known
  scratch root** and its name matches the `s-<time36>-<rand36>` shape this
  plugin generates, so a real project that merely lives under a shared scratch
  root is never touched. The known roots are the Host's published root, the
  folder an operator hand-picked, and every root this browser has created a
  directory under (recorded when the directory is created), so a Workspace
  minted while the Host global was missing — or before `$DSH_SCRATCH_ROOT`
  changed — still expires instead of lingering forever.
- Activity is the newest `updatedAt` among the Workspace's Sessions, which the
  Host defines as `max(createdAt, lastPromptAt)`. A Workspace with no datable
  Session is left alone rather than guessed to be old.
- Two Workspaces are always spared: the one holding the Session the operator is
  currently viewing (the Session the main panel retains through `mainView`), and
  any holding a running Session. A Session merely waiting
  for approval is not detected as running, so its group may expire while the
  Session itself stays reachable under Ungrouped.
- The sweep runs once the Workspace baseline lands, on later Workspace or Session
  list changes, every 30 minutes for a page left open, and after each New
  Session. It is inert when the composition does not mount the read projections,
  it never blocks New Session, and a `workspace/not-found` from another tab is
  treated as already done.

## Package layout

`package.json` declares `dsh.bundle.patch`, and `cordis.patch.yml` inserts the
`no-workspace-session` row named after this package. Display metadata comes from
`locale/en.json` and `locale/zh.json`, the icon from `./icon`, and the detail
page from `docs/DETAIL.md` / `docs/DETAIL.zh.md`. The Client half is declared by
`dsh.client.platform: "web"` and served from `./client`; the supported DSH
versions are in `engines.dsh`.

## Tests

See `test/README.md`.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `DSH_SCRATCH_ROOT` | `~/.dsh/scratch` | Base directory for scratch directories. A relative value resolves against the Host cwd and is canonicalized; `/` and the home directory are refused. |
| `DSH_SCRATCH_TTL_MS` | `3600000` (one hour) | Idle age at which a scratch Workspace's registration is removed so its Sessions return to Ungrouped. It may shorten or lengthen the window. `0` expires immediately; when unset, blank, non-numeric, or negative the plugin default applies. |
