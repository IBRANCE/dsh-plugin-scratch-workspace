# Install

This guide is for anyone installing `dsh-plugin-no-workspace` on their own
machine. The plugin is a DSH bundle distributed from
[GitHub](https://github.com/IBRANCE/dsh-plugin-scratch-workspace); it is **not**
published to npm, so it cannot be installed by package name.

中文版见 [INSTALL.zh.md](INSTALL.zh.md)。

## Before you start

| Requirement | Why | Check |
| --- | --- | --- |
| DSH `0.2.3-alpha.2` or a later `0.2.x` | `engines.dsh` is `^0.2.3-alpha.2`, and older runtimes refuse the install | `dsh --version` |
| `pnpm` on `PATH` | DSH installs every plugin by running pnpm | `pnpm --version` |
| Access to github.com | both Git routes fetch the repository from GitHub | `git ls-remote https://github.com/IBRANCE/dsh-plugin-scratch-workspace.git HEAD` |
| The DSH Web GUI | the plugin changes the Web New Session entry points | `dsh web` |

Start the Web app with `dsh web` and open the address it prints (by default
<http://127.0.0.1:3080>). The plugin only changes **new** Sessions; existing
Sessions and Workspaces are left alone.

Installing a plugin runs its code inside your DSH Host with your user
permissions. Install only from this repository or a source you trust.

## Option 1 — Add from the GitHub address (recommended)

1. Open the DSH Web GUI and select **Plugins** in the sidebar.
2. Select **Add plugin** (the arrow menu's **Install a third-party plugin**
   opens the same dialog).
3. Paste the repository address into the package field and select **Install**:

   ```text
   https://github.com/IBRANCE/dsh-plugin-scratch-workspace
   ```

   The `.git` suffix and the `git+https://` form work too. The dialog itself
   accepts a package name, a GitHub repository address, or a local directory
   path.
4. Wait for the install to finish; the card shows its version and **Installed**,
   and the bundle switch is on.

The shipped Web profile reloads its configuration live (HMR), so no `dsh`
restart is needed. If the card does not appear, reload the browser tab. If the
dialog reports **Cannot access GitHub**, use Option 2 on a network that can,
or clone through your proxy first: the registry mirror does not carry GitHub
repositories.

## Option 2 — Clone the repository and install the directory

Use this when the machine running DSH cannot reach GitHub, or when you want to
update with `git pull`:

```sh
git clone https://github.com/IBRANCE/dsh-plugin-scratch-workspace.git
cd dsh-plugin-scratch-workspace
pwd
```

Then select **Plugins → Add plugin**, paste the absolute path printed by `pwd`,
and select **Install**. The profile links the checkout; after `git pull` in that
directory, restart `dsh web` (or switch the bundle off and on in Plugins) to
load the new code. No reinstall is needed.

On Windows, use the absolute path with backslashes, for example
`C:\Users\you\dsh-plugin-scratch-workspace`.

## Option 3 — Command line

For a headless machine or a terminal-only workflow:

```sh
# straight from GitHub
dsh plugin --profile web add "https://github.com/IBRANCE/dsh-plugin-scratch-workspace"

# or from a local checkout
dsh plugin --profile web add "/absolute/path/to/dsh-plugin-scratch-workspace"
```

The command adds the repository to the `web` profile's dependencies and bundle
list. Start (or restart) `dsh web` afterwards so the profile composes it; a
running Host with HMR may pick it up, but a restart is the reliable path. If you
serve another profile, replace `web` with its name.

> The repository is `dsh-plugin-scratch-workspace`; the package it ships is
> `dsh-plugin-no-workspace`. Both resolve to the same bundle.

## Verify

1. **Plugins** lists **Scratch new session** (中文：临时工作区新会话) at version
   0.3.0, switched on, with no problem tag.
2. Select **New Session** in the sidebar (or press Cmd/Ctrl+N). The Session
   opens immediately with a composer: no "Choose workspace" screen and no
   system directory picker.
3. The sidebar shows a Workspace named `s-...` and the new Session belongs to it.
4. In a terminal, `ls ~/.dsh/scratch` shows the matching `s-...` directory.
5. After an hour idle, that Workspace registration is removed and its Sessions
   move to **Ungrouped**; the directory and the Session logs stay.

If the Session opens without a composer, the Workspace registration did not
happen: check the browser console and the DSH Host log.

## Configuration (optional)

| Variable | Default | Effect |
| --- | --- | --- |
| `DSH_SCRATCH_ROOT` | `~/.dsh/scratch` | Root for scratch directories. A relative value resolves against the Host cwd; `/` and the user home directory are refused. |
| `DSH_SCRATCH_TTL_MS` | `3600000` | Idle age, in milliseconds, after which a scratch Workspace's registration is removed. `0` expires immediately; unset, blank, non-numeric, or negative values use the default. |

Set these in the environment that starts `dsh web`, not in the page:

```sh
DSH_SCRATCH_ROOT="$HOME/scratch" DSH_SCRATCH_TTL_MS=7200000 dsh web
```

Restart `dsh web` after changing them. The TTL only unregisters the Workspace;
it **never deletes** directories, Sessions, or history.

## Update

Because this plugin is installed from a Git address or a directory, its page has
no **Versions** list and cannot upgrade it in place:

- **Local checkout**: `git pull` in the checkout, then restart `dsh web` (or
  switch the bundle off and on).
- **Git address**: uninstall it and install the same address again to take the
  latest commit. To pin one, append `#<commit>` to the address.
- Before moving to a newer DSH, check `engines.dsh` in `package.json`; it
  currently supports `0.2.x`.

## Uninstall

Open **Plugins → Scratch new session**, select **Uninstall**, and confirm. Or:

```sh
dsh plugin --profile web remove dsh-plugin-no-workspace
```

New Sessions then return to the shipped behaviour. Existing Sessions keep their
working directory. Uninstalling does **not** delete `~/.dsh/scratch` or the
Session history; remove old `s-*` directories yourself if you want them gone.

## Troubleshooting

| Symptom | Meaning | Fix |
| --- | --- | --- |
| The install is refused as incompatible with this DSH | the running DSH is below `engines.dsh` | upgrade DSH first; a version exemption is not recommended |
| **Cannot access GitHub** or a connection timeout | the installing machine cannot reach GitHub | configure a proxy, or clone on a reachable machine and use Option 2; the mirror cannot replace GitHub |
| The CLI install succeeds but Plugins has no card | the running Host has not recomposed the profile yet | restart `dsh web`, then reload the page |
| New Session still asks for a Workspace | the bundle is off, or the page still runs code loaded before the install | confirm the switch is on; reload the page; restart if needed |
| The first New Session shows a folder picker, later ones do not | the page did not receive the Host startup global (older DSH or a static deployment) | upgrade DSH; the browser remembers the chosen folder |
| Plugins shows two `no-workspace-session` rows | the bundle was installed **and** the row was added to the profile patch | delete the manual `insert` entry and keep the bundle |
| `~/.dsh/scratch` keeps growing | the TTL only removes the Workspace registration, not files | intended; delete old directories manually when you no longer need them |
| The install says a restart is required | this deployment has HMR disabled | restart `dsh web` |

## If you used the old manual patch

Before the bundle packaging, the row was added by hand through
`~/.dsh/profiles/web/cordis.patch.yml`. The bundle installs the same row itself,
so delete the manual entry after installing it: keeping both inserts the row
twice.
