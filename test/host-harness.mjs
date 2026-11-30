/**
 * Offline harness for the Host half of dsh-plugin-no-workspace.
 *
 * The Client half needs an absolute path because the Session header and the
 * storage backends key directories off it, so the Host half must resolve the
 * scratch root and publish it into the page. This exercises that contract with a
 * fake webServer instead of a running profile.
 *
 * Usage: node host-harness.mjs
 */

import { mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

const PLUGIN = new URL('../lib/index.js', import.meta.url).href
const { default: plugin, BOOT_GLOBAL, TTL_GLOBAL, TTL_ENV, resolveScratchRoot, resolveTtlOverrideMs } = await import(PLUGIN)

const failures = []
const check = (label, condition, detail) => {
  const ok = Boolean(condition)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail === undefined ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(label)
}

/**
 * What the plugin must return for a path: the same canonicalization, written
 * independently here so the assertion tests the behavior rather than restating
 * the implementation.
 */
const canonical = (target) => {
  try {
    return realpathSync(target)
  } catch {
    // The leaf is expected to be missing.
  }
  const parent = dirname(target)
  if (parent === target) return target
  try {
    return join(realpathSync(parent), basename(target))
  } catch {
    return target
  }
}

check('exports a host plugin', typeof plugin?.apply === 'function')
check('plugin carries a name', plugin?.name === 'dsh-plugin-no-workspace', plugin?.name)

// ---- Root resolution ---------------------------------------------------------
const root = resolveScratchRoot()
check('default root is absolute', root.startsWith('/'), root)
check('default root lives under the home .dsh directory', /\/\.dsh\/scratch$/.test(root), root)

process.env.DSH_SCRATCH_ROOT = '/tmp/dsh-scratch-test'
check('an override wins', resolveScratchRoot() === canonical('/tmp/dsh-scratch-test'), resolveScratchRoot())
process.env.DSH_SCRATCH_ROOT = 'relative/path'
check(
  'a relative override resolves against the Host cwd',
  resolveScratchRoot() === canonical(`${process.cwd()}/relative/path`),
  resolveScratchRoot(),
)
process.env.DSH_SCRATCH_ROOT = '/'
let rejected
try {
  resolveScratchRoot()
} catch (error) {
  rejected = error
}
check('the filesystem root is rejected', rejected !== undefined, rejected?.message)
delete process.env.DSH_SCRATCH_ROOT

// A symlinked root must be published in the canon the Workspace registry stores,
// or the page's prefix match silently never fires.
const realDir = mkdtempSync(join(tmpdir(), 'dsh-scratch-real-'))
const linkDir = `${realDir}-link`
symlinkSync(realDir, linkDir)
process.env.DSH_SCRATCH_ROOT = join(linkDir, 'sessions')
check(
  'a symlinked root is canonicalized',
  resolveScratchRoot() === join(realpathSync(realDir), 'sessions'),
  `${resolveScratchRoot()} vs ${join(realpathSync(realDir), 'sessions')}`,
)
delete process.env.DSH_SCRATCH_ROOT
unlinkSync(linkDir)
rmSync(realDir, { recursive: true, force: true })

// ---- Expiration override -----------------------------------------------------
// The default lives in the Client half; the Host only reports an explicit override.
check('no override by default', resolveTtlOverrideMs() === undefined, String(resolveTtlOverrideMs()))
process.env[TTL_ENV] = '60000'
check('a numeric override wins', resolveTtlOverrideMs() === 60000, String(resolveTtlOverrideMs()))
process.env[TTL_ENV] = '0'
check('zero is allowed', resolveTtlOverrideMs() === 0, String(resolveTtlOverrideMs()))
process.env[TTL_ENV] = 'soon'
check('a non-numeric override is ignored', resolveTtlOverrideMs() === undefined, String(resolveTtlOverrideMs()))
process.env[TTL_ENV] = '-5'
check('a negative override is ignored', resolveTtlOverrideMs() === undefined, String(resolveTtlOverrideMs()))
process.env[TTL_ENV] = '  '
check('a blank override is ignored', resolveTtlOverrideMs() === undefined, String(resolveTtlOverrideMs()))
delete process.env[TTL_ENV]

check(
  'a forbidden override is still rejected after canonicalization',
  (() => {
    process.env.DSH_SCRATCH_ROOT = homedir()
    try {
      resolveScratchRoot()
      return false
    } catch {
      return true
    } finally {
      delete process.env.DSH_SCRATCH_ROOT
    }
  })(),
)

// ---- Publishing the startup global -------------------------------------------
/** A webServer stand-in that records taps and renders an index like the real one. */
function makeWebServer() {
  const taps = []
  return {
    taps,
    tapIndex(transform) {
      taps.push(transform)
      return () => {
        const index = taps.indexOf(transform)
        if (index >= 0) taps.splice(index, 1)
      }
    },
  }
}

const effects = []
/** A host context stand-in: `inject` resolved, so `ctx.webServer` is present. */
function makeCtx(server) {
  return {
    logger: { info() {}, warn() {} },
    webServer: server,
    get(name) {
      return name === 'webServer' ? server : undefined
    },
    effect(callback) {
      const disposer = callback()
      effects.push(typeof disposer === 'function' ? disposer : () => {})
      return () => {}
    },
  }
}
const webServer = makeWebServer()

plugin.apply(makeCtx(webServer))

check('declares webServer as a hard dependency', JSON.stringify(plugin.inject) === JSON.stringify(['webServer']), JSON.stringify(plugin.inject))
check('registered one index tap', webServer.taps.length === 1, `${webServer.taps.length}`)
const rendered = webServer.taps[0]?.('<!doctype html><html><head><title>t</title></head><body></body></html>') ?? ''
check('injects the startup global into the page', rendered.includes(BOOT_GLOBAL), rendered.slice(0, 160))
check('publishes the resolved root', rendered.includes(`window.${BOOT_GLOBAL}=`), rendered.slice(0, 200))
check('inserts before </head>', rendered.indexOf('</head>') > rendered.indexOf(BOOT_GLOBAL))
check('leaves the rest of the document intact', rendered.startsWith('<!doctype html><html><head>') && rendered.endsWith('</body></html>'))
check('is idempotent for an already-tagged page', webServer.taps[0]?.(rendered) === rendered)
check('publishes no TTL override by default', !rendered.includes(TTL_GLOBAL), rendered.slice(0, 240))

// The TTL override reaches the page, so an operator can shorten the window.
process.env[TTL_ENV] = '120000'
const ttlServer = makeWebServer()
plugin.apply(makeCtx(ttlServer))
const ttlHtml = ttlServer.taps[0]?.('<!doctype html><html><head></head><body></body></html>') ?? ''
check('publishes an overridden TTL', ttlHtml.includes(`window.${TTL_GLOBAL}=120000`), ttlHtml.slice(0, 240))
delete process.env[TTL_ENV]

// A root containing a quote and an angle bracket must not break out of the script.
process.env.DSH_SCRATCH_ROOT = '/tmp/scratch-"quoted"-<tag>'
const tricky = makeWebServer()
plugin.apply(makeCtx(tricky))
const trickyHtml = tricky.taps[0]?.('<!doctype html><html><head></head><body></body></html>') ?? ''
check('escapes "<" so a path cannot close the script', !trickyHtml.includes('<tag>'), trickyHtml.slice(0, 200))
delete process.env.DSH_SCRATCH_ROOT

console.log(failures.length === 0 ? '\nALL CHECKS PASSED' : `\n${failures.length} CHECK(S) FAILED: ${failures.join('; ')}`)
process.exit(failures.length === 0 ? 0 : 1)
