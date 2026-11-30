/**
 * Host half of `dsh-plugin-no-workspace`.
 *
 * Owns the facts the browser must not guess: where this machine's scratch
 * directories live, what that path looks like as a real absolute path, and
 * whether this deployment overrides the plugin's idle-expiration default. It
 * resolves the scratch root once at plugin load (host home directory is a Host
 * fact; the Client has no way to learn it from this deployment's native-only
 * directory picker) and hands it to the page as one read-only startup global,
 * `window.__DSH_NO_WORKSPACE_ROOT__`. A configured `$DSH_SCRATCH_TTL_MS` is
 * published alongside it; the default itself lives in the Client half, which is
 * where the sweep runs.
 *
 * Creating a directory needs no code here: `session.create` already ensures a
 * requested working directory exists, recursively, before the Agent is born.
 *
 * @module dsh-plugin-no-workspace
 */

import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'

/** Startup global the browser reads; kept out of every other namespace. */
const BOOT_GLOBAL = '__DSH_NO_WORKSPACE_ROOT__'

/** Startup global carrying a deployment's expiration override; absent when none is set. */
const TTL_GLOBAL = '__DSH_NO_WORKSPACE_TTL_OVERRIDE_MS__'

/** Environment override for the expiration TTL. */
const TTL_ENV = 'DSH_SCRATCH_TTL_MS'

/**
 * Canonicalize a path as far as it exists.
 *
 * The Workspace registry stores `fs.realpath` output, so a page that matches
 * scratch directories by prefix must be handed the same canon: a symlinked home
 * directory, or macOS `/tmp`, would otherwise make `/tmp/x` and `/private/tmp/x`
 * look like different trees. The scratch root itself usually does not exist until
 * the first scratch Session creates it, so the deepest existing ancestor is
 * resolved and the remaining segments are appended unchanged.
 *
 * @param target - the absolute path to canonicalize.
 * @returns the canonical path, or the input when nothing along it resolves.
 */
function canonicalizeRoot(target) {
  try {
    return realpathSync(target)
  } catch {
    // Fall through to the parent: the leaf is expected to be missing.
  }
  const parent = dirname(target)
  if (parent === target) return target
  try {
    return join(realpathSync(parent), basename(target))
  } catch {
    return target
  }
}

/**
 * Resolve the scratch root.
 *
 * `$DSH_SCRATCH_ROOT` wins, so a deployment can point scratch directories at a
 * dedicated volume or a shared location; otherwise the root sits inside the DSH
 * home. Both are canonicalized to a real absolute path, because the Session
 * header and the storage backends key directories off an absolute cwd and the
 * Workspace registry stores canonical paths.
 *
 * @returns the absolute scratch root.
 * @throws when an override is unusable, rather than silently falling back.
 */
function resolveScratchRoot() {
  const override = process.env.DSH_SCRATCH_ROOT
  if (override !== undefined && override.trim() !== '') {
    const root = canonicalizeRoot(resolve(override.trim()))
    if (!isAbsolute(root)) throw new Error(`DSH_SCRATCH_ROOT must resolve to an absolute path, got "${override}"`)
    if (forbiddenRoots().has(root)) throw new Error(`DSH_SCRATCH_ROOT must not be "${root}"`)
    return root
  }
  return canonicalizeRoot(join(homedir(), '.dsh', 'scratch'))
}

/** Paths that must never become the scratch root, in every spelling. */
function forbiddenRoots() {
  return new Set(['/', homedir(), canonicalizeRoot(homedir())])
}

/**
 * Resolve a deployment TTL override.
 *
 * `$DSH_SCRATCH_TTL_MS` lets an operator shorten the window for a test run or
 * lengthen it for a long-lived machine. An unset, blank, non-numeric, or
 * negative value means "no override": the page keeps the plugin's own default,
 * so this half never restates a value that the sweep already owns.
 *
 * @returns the override in milliseconds, or undefined when none applies.
 */
function resolveTtlOverrideMs() {
  const override = process.env[TTL_ENV]
  if (override === undefined || override.trim() === '') return undefined
  const value = Number(override.trim())
  return Number.isFinite(value) && value >= 0 ? value : undefined
}

/**
 * One script that publishes the scratch root — and, only when configured, the
 * TTL override — to the page before any plugin runs.
 *
 * @param root - the absolute scratch root.
 * @param ttlOverrideMs - the deployment override, or undefined for the plugin default.
 * @returns the script element text.
 */
function bootScript(root, ttlOverrideMs) {
  // `<` is escaped so a path can never close the script element early.
  const payload = JSON.stringify(root).replace(/</g, '\\u003c')
  const override = ttlOverrideMs === undefined ? '' : `;window.${TTL_GLOBAL}=${String(ttlOverrideMs)}`
  return `<script>window.${BOOT_GLOBAL}=${payload}${override}</script>`
}

/** Host-half plugin: the scratch root (plus an optional TTL override), no Host services. */
const plugin = {
  name: 'dsh-plugin-no-workspace',
  // The Web carrier is an ordinary sibling row that may activate after this one,
  // so wait for it instead of contributing nothing on an early tick.
  inject: ['webServer'],
  apply(ctx) {
    const root = resolveScratchRoot()
    const ttlOverrideMs = resolveTtlOverrideMs()
    // The directory itself appears on first use; creating it here would leave an
    // empty folder behind for every profile boot that never uses the feature.
    const webServer = ctx.webServer
    ctx.effect(
      () =>
        webServer.tapIndex((html) =>
          html.includes(BOOT_GLOBAL) ? html : html.replace('</head>', `${bootScript(root, ttlOverrideMs)}</head>`),
        ),
      'dsh-plugin-no-workspace: scratch root startup global',
    )
  },
}

export default plugin
export { BOOT_GLOBAL, TTL_GLOBAL, TTL_ENV, resolveScratchRoot, resolveTtlOverrideMs }
