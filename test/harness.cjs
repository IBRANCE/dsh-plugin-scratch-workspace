/**
 * Offline harness for the served client bundle of dsh-plugin-no-workspace.
 *
 * Stubs the browser bundle's contract (window.__ModuleLoader__, DOM,
 * localStorage, cordis ctx) and drives the patched `uiWorkspace.startSession`
 * against fake session and workspace services, so the New Session default is
 * exercised exactly as the browser reaches it.
 *
 * Usage: node harness.cjs <path-to-served-client-bundle>
 */
const fs = require('node:fs')
const path = require('node:path')

const BUNDLE = process.argv[2]
if (BUNDLE === undefined) {
  console.error('usage: node harness.cjs <client-bundle.js>')
  process.exit(2)
}

const failures = []
const check = (label, condition, detail) => {
  const ok = Boolean(condition)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail === undefined ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(label)
}

// ---- Browser globals ---------------------------------------------------------
let moduleExports
const requested = []
const requireStub = (specifier) => {
  requested.push(specifier)
  throw new Error(`harness: unexpected module request "${specifier}"`)
}
const storage = new Map()

globalThis.window = {
  __ModuleLoader__: {
    load(spec) {
      moduleExports = spec.factory(requireStub)
    },
  },
}
globalThis.localStorage = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
}

require(path.resolve(BUNDLE))

check('bundle registered a module', moduleExports !== undefined)
check('exports apply()', typeof moduleExports.apply === 'function')
check('requires no client package', requested.length === 0, requested.join(','))
check(
  'declares sessions, uiWorkspace, and workspaces',
  JSON.stringify(moduleExports.inject) === JSON.stringify(['sessions', 'uiWorkspace', 'workspaces']),
  JSON.stringify(moduleExports.inject),
)

// ---- Fake session / workspace / ui services --------------------------------
function makeCtx({ sessions, workspaces, ui }) {
  const disposers = []
  return {
    disposers,
    ctx: {
      get(name) {
        if (name === 'sessions') return sessions
        if (name === 'workspaces') return workspaces
        if (name === 'uiWorkspace') return ui
        return undefined
      },
      effect(callback) {
        const disposer = callback()
        if (typeof disposer === 'function') disposers.push(disposer)
        return () => {}
      },
    },
  }
}

/** Dispose everything the plugin mounted, last registration first. */
function dispose(plugin) {
  for (const disposer of [...plugin.disposers].reverse()) disposer()
  plugin.disposers.length = 0
}

/**
 * A session service that also models what the Host does for a requested cwd:
 * the directory comes into existence, and a Workspace can only be registered
 * over a directory that already exists. Any other ordering fails loudly.
 */
function makeSessions() {
  const created = []
  const existingDirs = new Set()
  const order = []
  return {
    created,
    order,
    existingDirs,
    service: {
      async create(opts) {
        created.push(opts)
        order.push('session')
        existingDirs.add(opts.cwd)
        return `session-${created.length}`
      },
    },
  }
}

function makeWorkspaces(sessions, { failCreate = false } = {}) {
  const created = []
  const deleted = []
  let items = []
  const listeners = new Set()
  const dispatch = () => {
    for (const listener of [...listeners]) listener()
  }
  return {
    created,
    deleted,
    service: {
      list: {
        getSnapshot: () => ({ items, archivedSessionIds: [], state: 'idle', phase: 'ready', error: null }),
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
      },
      async create({ path: workspacePath }) {
        if (failCreate) throw new Error('workspace/invalid-path: registration is unavailable')
        if (!sessions.existingDirs.has(workspacePath)) {
          throw new Error(`workspace/invalid-path: no directory at ${workspacePath}`)
        }
        created.push(workspacePath)
        sessions.order.push('workspace')
        return { workspaceId: `ws-${created.length}`, path: workspacePath, title: 's' }
      },
      async delete(workspaceId) {
        deleted.push(workspaceId)
        items = items.filter((workspace) => workspace.workspaceId !== workspaceId)
        dispatch()
      },
    },
  }
}

/**
 * The `uiWorkspace` service with the shipped `startSession` on the prototype,
 * exactly as the real Service class exposes it: the plugin installs an own
 * property and restore must reveal the prototype method again.
 */
function makeUi({ picks = ['/Users/example/picked'] } = {}) {
  const picked = []
  const opened = []
  const shipped = []
  const shippedStart = function (workspaceId, options) {
    shipped.push([workspaceId, options])
  }
  const service = Object.create({ startSession: shippedStart })
  service.pickDirectory = async () => {
    const next = picks.shift()
    picked.push(next ?? null)
    return next ?? null
  }
  service.openWorkspace = async (workspaceId) => {
    opened.push(workspaceId)
  }
  return { picked, opened, shipped, shippedStart, service }
}

function makeAttempt({ picks, failCreate = false } = {}) {
  const sessions = makeSessions()
  const workspaces = makeWorkspaces(sessions, { failCreate })
  const ui = makeUi(picks === undefined ? {} : { picks })
  return {
    sessions,
    workspaces,
    ui,
    plugin: makeCtx({ sessions: sessions.service, workspaces: workspaces.service, ui: ui.service }),
  }
}

const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Wire the two read projections the sweep needs: a Workspace snapshot and a
 * Session-list snapshot. Shares the real services' contract, so the sweep is
 * driven exactly as the browser would drive it.
 */
function makeSweepAttempt({ workspaces: fixtures, sessions: summaries, state = 'idle' }) {
  const deleted = []
  let items = [...fixtures]
  const listeners = new Set()
  const dispatch = () => {
    for (const listener of [...listeners]) listener()
  }
  const workspacesService = {
    list: {
      getSnapshot: () => ({ items, archivedSessionIds: [], state, phase: 'ready', error: null }),
      subscribe(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    },
    async delete(workspaceId) {
      deleted.push(workspaceId)
      items = items.filter((workspace) => workspace.workspaceId !== workspaceId)
      dispatch()
    },
  }
  const sessionsService = {
    list: {
      getSnapshot: () => ({ ids: Object.keys(summaries), byId: summaries, phase: 'ready' }),
      subscribe(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    },
  }
  return {
    deleted,
    plugin: makeCtx({ sessions: sessionsService, workspaces: workspacesService, ui: makeUi().service }),
  }
}

// ---- The New Session default ------------------------------------------------
async function runDefaultChecks() {
  globalThis.window.__DSH_NO_WORKSPACE_ROOT__ = '/Users/example/scratch'
  const first = makeAttempt()
  const shippedStart = first.ui.service.startSession
  moduleExports.apply(first.plugin.ctx)

  check('patches the shipped startSession', first.ui.service.startSession !== shippedStart)
  check('the patch is an own property', Object.hasOwn(first.ui.service, 'startSession'))

  // One plain New Session click.
  first.ui.service.startSession()
  await tick()
  check('the published root needs no folder chooser', first.ui.picked.length === 0, JSON.stringify(first.ui.picked))
  check('created exactly one session', first.sessions.created.length === 1, `${first.sessions.created.length}`)
  const opts = first.sessions.created[0] ?? {}
  check('requested a cwd, not a workspaceId', opts.cwd !== undefined && opts.workspaceId === undefined, JSON.stringify(opts))
  check(
    'cwd is a child of the published root',
    /^\/Users\/example\/scratch\/s-[0-9a-z]+-[0-9a-z]+$/.test(opts.cwd ?? ''),
    opts.cwd,
  )
  check(
    'created the directory before registering it',
    JSON.stringify(first.sessions.order) === JSON.stringify(['session', 'workspace']),
    JSON.stringify(first.sessions.order),
  )
  check('registered exactly one workspace', first.workspaces.created.length === 1, `${first.workspaces.created.length}`)
  check('the workspace sits on the session directory', first.workspaces.created[0] === opts.cwd, `${first.workspaces.created[0]} vs ${opts.cwd}`)
  check('opened the new workspace', JSON.stringify(first.ui.opened) === JSON.stringify(['ws-1']), JSON.stringify(first.ui.opened))
  check('never reached the shipped action', first.ui.shipped.length === 0, JSON.stringify(first.ui.shipped))

  // A second click gets its own directory.
  first.ui.service.startSession()
  await tick()
  check('a second click creates a second session', first.sessions.created.length === 2, `${first.sessions.created.length}`)
  check(
    'the two session directories differ',
    first.sessions.created[0]?.cwd !== first.sessions.created[1]?.cwd,
    `${first.sessions.created[0]?.cwd} vs ${first.sessions.created[1]?.cwd}`,
  )
  check('the second click registers a second workspace', first.workspaces.created.length === 2, `${first.workspaces.created.length}`)
  check('the second click opens its own workspace', JSON.stringify(first.ui.opened) === JSON.stringify(['ws-1', 'ws-2']), JSON.stringify(first.ui.opened))
  check(
    'records the root each scratch directory is created under',
    JSON.parse(storage.get('dsh-no-workspace:roots') ?? '[]').includes('/Users/example/scratch'),
    storage.get('dsh-no-workspace:roots'),
  )

  // Two clicks in a row while the first is still materializing create one Session.
  dispose(first.plugin)
  const rapid = makeAttempt()
  moduleExports.apply(rapid.plugin.ctx)
  rapid.ui.service.startSession()
  rapid.ui.service.startSession()
  await tick()
  check('a double click materializes one session', rapid.sessions.created.length === 1, `${rapid.sessions.created.length}`)

  // Explicit and option-carrying calls keep the shipped behaviour.
  dispose(rapid.plugin)
  const explicit = makeAttempt()
  moduleExports.apply(explicit.plugin.ctx)
  const preset = { clearPreviousDraft: false, agentPreset: 'cordis' }
  explicit.ui.service.startSession('ws-project')
  explicit.ui.service.startSession(undefined, preset)
  await tick()
  check('a named workspace reaches the shipped action', JSON.stringify(explicit.ui.shipped[0]) === JSON.stringify(['ws-project', undefined]), JSON.stringify(explicit.ui.shipped[0]))
  check('options reach the shipped action unchanged', JSON.stringify(explicit.ui.shipped[1]) === JSON.stringify([undefined, preset]), JSON.stringify(explicit.ui.shipped[1]))
  check('neither creates a scratch session', explicit.sessions.created.length === 0, `${explicit.sessions.created.length}`)
  check('neither registers a workspace', explicit.workspaces.created.length === 0, `${explicit.workspaces.created.length}`)

  // A reload can apply the next instance before the previous one disposes.
  dispose(explicit.plugin)
  const reloadSessions = makeSessions()
  const reloadWorkspaces = makeWorkspaces(reloadSessions)
  const reloadUi = makeUi()
  const services = { sessions: reloadSessions.service, workspaces: reloadWorkspaces.service, ui: reloadUi.service }
  const previousInstance = makeCtx(services)
  const nextInstance = makeCtx(services)
  moduleExports.apply(previousInstance.ctx)
  moduleExports.apply(nextInstance.ctx)
  dispose(nextInstance)
  check('a reload unwraps the previous wrapper', reloadUi.service.startSession === reloadUi.shippedStart)
  dispose(previousInstance)
  check('a late dispose keeps the shipped method', reloadUi.service.startSession === reloadUi.shippedStart)
  reloadUi.service.startSession()
  await tick()
  check('a late dispose does not resurrect the wrapper', reloadSessions.created.length === 0, `${reloadSessions.created.length}`)

  // Disposal restores the shipped method.
  dispose(explicit.plugin)
  check('disposal restores the shipped startSession', explicit.ui.service.startSession === explicit.ui.shippedStart)
  explicit.ui.service.startSession()
  await tick()
  check('the restored action reaches the shipped method', explicit.ui.shipped.length === 3, JSON.stringify(explicit.ui.shipped))
  check('the restored action creates no scratch session', explicit.sessions.created.length === 0, `${explicit.sessions.created.length}`)

  // ---- Fallback: no published root falls back to the chooser, then memory ----
  delete globalThis.window.__DSH_NO_WORKSPACE_ROOT__
  storage.clear()
  const fallback = makeAttempt({ picks: ['/Users/example/picked'] })
  moduleExports.apply(fallback.plugin.ctx)
  fallback.ui.service.startSession()
  await tick()
  check('the fallback asks for a folder once', fallback.ui.picked.length === 1, JSON.stringify(fallback.ui.picked))
  check('the fallback remembers the choice', storage.get('dsh-no-workspace:root') === '/Users/example/picked', storage.get('dsh-no-workspace:root'))
  check(
    'the fallback works under the choice',
    /^\/Users\/example\/picked\/s-[0-9a-z]+-[0-9a-z]+$/.test(fallback.workspaces.created[0] ?? ''),
    fallback.workspaces.created[0],
  )
  fallback.ui.service.startSession()
  await tick()
  check('a remembered root is not asked for again', fallback.ui.picked.length === 1, JSON.stringify(fallback.ui.picked))
  check('the remembered root serves the second workspace', fallback.workspaces.created.length === 2, `${fallback.workspaces.created.length}`)
  check(
    'records the hand-picked root as well',
    JSON.parse(storage.get('dsh-no-workspace:roots') ?? '[]').includes('/Users/example/picked'),
    storage.get('dsh-no-workspace:roots'),
  )

  // ---- Cancelling the chooser creates nothing ------------------------------
  storage.clear()
  const cancelled = makeAttempt({ picks: [null] })
  moduleExports.apply(cancelled.plugin.ctx)
  cancelled.ui.service.startSession()
  await tick()
  check('a cancelled chooser creates no session', cancelled.sessions.created.length === 0, `${cancelled.sessions.created.length}`)
  check('a cancelled chooser registers nothing', cancelled.workspaces.created.length === 0, `${cancelled.workspaces.created.length}`)
  check('a cancelled chooser opens nothing', cancelled.ui.opened.length === 0, cancelled.ui.opened.join(','))
  check('a cancelled chooser remembers nothing', storage.get('dsh-no-workspace:root') === undefined, String(storage.get('dsh-no-workspace:root')))
  check('a cancelled chooser does not fall back', cancelled.ui.shipped.length === 0, JSON.stringify(cancelled.ui.shipped))

  // ---- A scratch failure falls back to the shipped action -------------------
  globalThis.window.__DSH_NO_WORKSPACE_ROOT__ = '/Users/example/scratch'
  storage.clear()
  const broken = makeAttempt({ failCreate: true })
  moduleExports.apply(broken.plugin.ctx)
  const errors = []
  const originalError = console.error
  console.error = (...args) => { errors.push(args.join(' ')) }
  broken.ui.service.startSession()
  await tick()
  console.error = originalError
  check('a failed registration still starts a session', broken.ui.shipped.length === 1, JSON.stringify(broken.ui.shipped))
  check('the failure is reported once', errors.length === 1, `${errors.length}: ${errors[0] ?? ''}`)
}

// ---- Expired scratch Workspaces are cleaned into Ungrouped --------------------
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const FIXED_NOW = 1_800_000_000_000
const iso = (at) => new Date(at).toISOString()

/** One Workspace projection with the fields the sweep reads. */
function sweepWorkspace(workspaceId, workspacePath, sessionIds, stamps = {}) {
  return {
    workspaceId,
    path: workspacePath,
    title: workspacePath.slice(workspacePath.lastIndexOf('/') + 1),
    sessionIds,
    createdAt: stamps.createdAt ?? iso(FIXED_NOW - 10 * DAY),
    updatedAt: stamps.updatedAt ?? iso(FIXED_NOW - 10 * DAY),
  }
}

function sweepFixtures() {
  return [
    sweepWorkspace('ws-expired', '/Users/example/scratch/s-mu2aaaaa-aaaaaa', ['session-expired']),
    sweepWorkspace('ws-fresh', '/Users/example/scratch/s-mu2bbbbb-bbbbbb', ['session-fresh']),
    sweepWorkspace('ws-project', '/Users/example/project', ['session-project']),
    sweepWorkspace('ws-lookalike', '/Users/example/scratch/notes', ['session-notes']),
    sweepWorkspace('ws-running', '/Users/example/scratch/s-mu2ccccc-cccccc', ['session-running']),
    sweepWorkspace('ws-current', '/Users/example/scratch/s-mu2ddddd-dddddd', ['session-current']),
    // No Sessions to date, and a Workspace stamp that is not a timestamp either.
    sweepWorkspace('ws-undateable', '/Users/example/scratch/s-mu2eeeee-eeeeee', [], {
      createdAt: 'unknown',
      updatedAt: 'unknown',
    }),
  ]
}

function sweepSummaries() {
  return {
    'session-expired': { updatedAt: FIXED_NOW - 10 * DAY, running: false },
    'session-fresh': { updatedAt: FIXED_NOW - 1000, running: false },
    'session-project': { updatedAt: FIXED_NOW - 10 * DAY, running: false },
    'session-notes': { updatedAt: FIXED_NOW - 10 * DAY, running: false },
    'session-running': { updatedAt: FIXED_NOW - 10 * DAY, running: true },
    // The main panel retains its Session through `mainView`.
    'session-current': { updatedAt: FIXED_NOW - 10 * DAY, running: false, retainedBy: { mainView: 1 } },
  }
}

async function runSweepChecks() {
  check('exports the one-hour TTL', moduleExports.TTL_MS === HOUR, String(moduleExports.TTL_MS))
  // The last attempt cleared both globals; the sweep needs the published root.
  globalThis.window.__DSH_NO_WORKSPACE_ROOT__ = '/Users/example/scratch'
  const realNow = Date.now
  Date.now = () => FIXED_NOW

  const stale = makeSweepAttempt({ workspaces: sweepFixtures(), sessions: sweepSummaries() })
  moduleExports.apply(stale.plugin.ctx)
  await tick()
  check(
    'removes exactly the expired scratch Workspace',
    JSON.stringify(stale.deleted) === JSON.stringify(['ws-expired']),
    JSON.stringify(stale.deleted),
  )
  check('keeps a Workspace used inside the TTL', !stale.deleted.includes('ws-fresh'), JSON.stringify(stale.deleted))
  check('keeps a Workspace outside the scratch root', !stale.deleted.includes('ws-project'), JSON.stringify(stale.deleted))
  check('keeps a lookalike directory under the root', !stale.deleted.includes('ws-lookalike'), JSON.stringify(stale.deleted))
  check('keeps a Workspace with a running Session', !stale.deleted.includes('ws-running'), JSON.stringify(stale.deleted))
  check('keeps the Workspace the operator is viewing', !stale.deleted.includes('ws-current'), JSON.stringify(stale.deleted))
  check('keeps a Workspace nothing can date', !stale.deleted.includes('ws-undateable'), JSON.stringify(stale.deleted))

  // ---- A root the Host stopped publishing must not shield old Workspaces ------
  // The page that minted the directory was served without the Host global, so the
  // operator hand-picked the folder; every later page load publishes a different
  // root and would otherwise ignore that directory forever.
  storage.clear()
  storage.set('dsh-no-workspace:root', '/Users/example/picked')
  const drift = makeSweepAttempt({
    workspaces: [
      sweepWorkspace('ws-remembered-root', '/Users/example/picked/s-mu2fffff-ffffff', ['session-expired']),
      sweepWorkspace('ws-unknown-root', '/Users/example/elsewhere/s-mu2ggggg-gggggg', ['session-expired']),
    ],
    sessions: sweepSummaries(),
  })
  moduleExports.apply(drift.plugin.ctx)
  await tick()
  check('expires a Workspace under the remembered root', drift.deleted.includes('ws-remembered-root'), JSON.stringify(drift.deleted))
  check('keeps a Workspace under no known root', !drift.deleted.includes('ws-unknown-root'), JSON.stringify(drift.deleted))

  // A root recorded when its directory was created outlives the page that used it.
  storage.clear()
  storage.set('dsh-no-workspace:roots', JSON.stringify(['/Users/example/old-root']))
  const recorded = makeSweepAttempt({
    workspaces: [sweepWorkspace('ws-recorded-root', '/Users/example/old-root/s-mu2hhhhh-hhhhhh', ['session-expired'])],
    sessions: sweepSummaries(),
  })
  moduleExports.apply(recorded.plugin.ctx)
  await tick()
  check('expires a Workspace under a recorded root', recorded.deleted.includes('ws-recorded-root'), JSON.stringify(recorded.deleted))
  storage.clear()

  // The Host publishes an override only when the deployment sets one.
  globalThis.window.__DSH_NO_WORKSPACE_TTL_OVERRIDE_MS__ = 0
  const zero = makeSweepAttempt({ workspaces: sweepFixtures(), sessions: sweepSummaries() })
  moduleExports.apply(zero.plugin.ctx)
  await tick()
  check('a zero override expires even the fresh Workspace', zero.deleted.includes('ws-fresh'), JSON.stringify(zero.deleted))
  check('a zero override still spares the current Workspace', !zero.deleted.includes('ws-current'), JSON.stringify(zero.deleted))
  delete globalThis.window.__DSH_NO_WORKSPACE_TTL_OVERRIDE_MS__

  // A Host from before the override-only contract published the old default
  // under the old name; that value is not an override and must not apply.
  globalThis.window.__DSH_NO_WORKSPACE_TTL_MS__ = 0
  const legacy = makeSweepAttempt({ workspaces: sweepFixtures(), sessions: sweepSummaries() })
  moduleExports.apply(legacy.plugin.ctx)
  await tick()
  check('an old Host TTL global is ignored', !legacy.deleted.includes('ws-fresh'), JSON.stringify(legacy.deleted))
  check('the plugin default still expires the old Workspace', legacy.deleted.includes('ws-expired'), JSON.stringify(legacy.deleted))
  delete globalThis.window.__DSH_NO_WORKSPACE_TTL_MS__

  // Until the Workspace baseline lands there is nothing trustworthy to read.
  const loading = makeSweepAttempt({
    workspaces: sweepFixtures(),
    sessions: sweepSummaries(),
    state: 'loading',
  })
  moduleExports.apply(loading.plugin.ctx)
  await tick()
  check('does nothing before the baseline lands', loading.deleted.length === 0, JSON.stringify(loading.deleted))

  // A composition without the read projections must not break New Session.
  const bare = makeAttempt()
  const bareStart = bare.ui.service.startSession
  moduleExports.apply(bare.plugin.ctx)
  check('mounts even without the read projections', bare.ui.service.startSession !== bareStart)
  bare.ui.service.startSession()
  await tick()
  check('a bare composition still creates a scratch session', bare.sessions.created.length === 1, `${bare.sessions.created.length}`)

  Date.now = realNow
}

runDefaultChecks()
  .then(runSweepChecks)
  .then(() => {
    console.log(failures.length === 0 ? '\nALL CHECKS PASSED' : `\n${failures.length} CHECK(S) FAILED: ${failures.join('; ')}`)
    process.exit(failures.length === 0 ? 0 : 1)
  })
  .catch((error) => {
    console.error('harness crashed:', error)
    process.exit(1)
  })
