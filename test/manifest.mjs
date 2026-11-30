/**
 * Manifest harness for dsh-plugin-no-workspace.
 *
 * A DSH bundle is only installable when its manifest, patch row, locales, icon,
 * and detail documents agree with each other, and Plugin Manager reads those
 * resources without activating the plugin. This checks the package the way
 * Plugin Manager does: every declared export resolves, every declared document
 * exists, and `files` carries every runtime file a packed install needs.
 *
 * Usage: node test/manifest.mjs
 */

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

const root = new URL('../', import.meta.url).pathname
const failures = []
const check = (label, condition, detail) => {
  const ok = Boolean(condition)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail === undefined ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(label)
}

const read = (path) => readFileSync(join(root, path), 'utf8')
const exists = (path) => {
  try {
    return statSync(join(root, path)).isFile()
  } catch {
    return false
  }
}

const pkg = JSON.parse(read('package.json'))

// ---- Manifest ---------------------------------------------------------------
check('declares a package name', typeof pkg.name === 'string' && pkg.name.length > 0, pkg.name)
check('declares a semver version', /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkg.version), pkg.version)
check('is an ES module package', pkg.type === 'module')
check('declares a DSH bundle patch', typeof pkg.dsh?.bundle?.patch === 'string', pkg.dsh?.bundle?.patch)
check('declares the web Client platform', pkg.dsh?.client?.platform === 'web', pkg.dsh?.client?.platform)
check('declares engines.dsh', typeof pkg.engines?.dsh === 'string', pkg.engines?.dsh)
check('engines.dsh is a caret range over a real version', /^\^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkg.engines?.dsh ?? ''), pkg.engines?.dsh)
check('engines.dsh is not a workspace range', !String(pkg.engines?.dsh ?? '').startsWith('workspace:'))

// ---- Runtime exports --------------------------------------------------------
const targetOf = (specifier) => {
  const value = pkg.exports?.[specifier]
  return typeof value === 'string' ? value : value?.default
}
const hostFile = targetOf('.')
const clientFile = targetOf('./client')
check('exports a Host entry', typeof hostFile === 'string' && exists(hostFile), hostFile)
check('exports a Client entry', typeof clientFile === 'string' && exists(clientFile), clientFile)
check('exports locale JSON', Boolean(pkg.exports?.['./locale/*.json']), pkg.exports?.['./locale/*.json'])
check('exports an icon', targetOf('./icon') === './icon.svg', targetOf('./icon'))
check('the Client module id matches the package name', read(clientFile).includes(`id: "${pkg.name}"`), pkg.name)

// ---- Bundle patch -----------------------------------------------------------
const patchPath = pkg.dsh?.bundle?.patch ?? ''
check('the bundle patch exists', exists(patchPath), patchPath)
const patch = exists(patchPath) ? read(patchPath) : ''
const patchName = /name:\s*['"]?([@\w./-]+)['"]?/.exec(patch)?.[1]
const patchId = /-\s*id:\s*['"]?([\w.-]+)['"]?/.exec(patch)?.[1]
check('the bundle patch inserts a row', /insert:\s*\n\s*-/.test(patch))
check('the patch row names this package', patchName === pkg.name, patchName)
check('the patch row has an id', typeof patchId === 'string' && patchId.length > 0, patchId)
check('the patch declares no second row', (patch.match(/^\s*-\s*id:/gm) ?? []).length === 1)

// ---- Locales and detail documents ------------------------------------------
const locales = readdirSync(join(root, 'locale')).filter((name) => name.endsWith('.json')).sort()
check('ships English and Chinese locales', locales.includes('en.json') && locales.includes('zh.json'), locales.join(', '))

const documents = []
for (const name of locales) {
  const locale = JSON.parse(read(`locale/${name}`))
  const meta = locale.meta ?? {}
  check(`${name}: declares a title`, typeof meta.title === 'string' && meta.title.trim().length > 2, meta.title)
  check(`${name}: declares a description`, typeof meta.description === 'string' && meta.description.trim().length > 40)
  check(`${name}: declares a detail document`, typeof meta.detail === 'string', meta.detail)
  const detail = meta.detail
  const inside = typeof detail === 'string' && !isAbsolute(detail) && !relative(root, resolve(root, detail)).startsWith('..')
  check(`${name}: the detail path stays inside the package`, inside, detail)
  check(`${name}: the detail document exists`, inside && /\.md$/.test(detail) && exists(detail), detail)
  if (inside && /\.md$/.test(detail) && exists(detail)) documents.push(detail)
}

const images = new Set()
for (const document of documents) {
  const lines = read(document).split('\n').filter((line) => line.trim().length > 0)
  const image = lines.length === 1 ? /^!\[[^\]]+\]\(([^)]+)\)$/.exec(lines[0].trim()) : null
  check(`${document}: holds exactly one image line`, image !== null, lines.length + ' line(s)')
  if (image === null) continue
  const imagePath = join(dirname(document), image[1])
  check(`${document}: its image exists`, exists(imagePath), imagePath)
  if (exists(imagePath)) images.add(imagePath)
}
for (const image of images) {
  const svg = read(image)
  check(`${image}: is a 640x300 SVG`, /width="640"/.test(svg) && /height="300"/.test(svg) && /viewBox="0 0 640 300"/.test(svg))
  check(`${image}: has no text nodes`, !/<text[\s>]|font-family|@font-face/.test(svg))
  check(`${image}: has no scripts or foreignObject`, !/<script[\s>]|foreignObject|on[a-z]+=/.test(svg))
}

// ---- Icon -------------------------------------------------------------------
const iconPath = targetOf('./icon')
check('the icon exists', typeof iconPath === 'string' && exists(iconPath), iconPath)
if (typeof iconPath === 'string' && exists(iconPath)) {
  const icon = read(iconPath)
  check('the icon is a 36x36 SVG', /width="36"/.test(icon) && /height="36"/.test(icon) && /viewBox="0 0 36 36"/.test(icon))
  check('the icon is under the 256 KiB limit', statSync(join(root, iconPath)).size <= 256 * 1024)
  check('the icon carries no text or scripts', !/<text[\s>]|font-family|<script[\s>]|on[a-z]+=|foreignObject/.test(icon))
}

// ---- files ------------------------------------------------------------------
const files = Array.isArray(pkg.files) ? pkg.files : []
const normalize = (path) => path.replace(/^\.\//, '').replace(/\/$/, '')
const covered = (rawPath) => {
  const path = normalize(rawPath)
  return files.some((entry) => {
    const pattern = normalize(entry)
    if (pattern.endsWith('/*.json')) return path.startsWith(pattern.slice(0, -6)) && path.endsWith('.json')
    return path === pattern || path.startsWith(pattern + '/')
  })
}
check('files lists the bundle patch', covered(patchPath), patchPath)
check('files lists the icon', covered(iconPath), iconPath)
for (const document of documents) check(`files lists ${document}`, covered(document), document)
for (const image of images) check(`files lists ${image}`, covered(image), image)
for (const name of locales) check(`files lists locale/${name}`, covered(`locale/${name}`), name)

const runtime = []
const walk = (dir) => {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`
    if (entry.isDirectory()) walk(path)
    else runtime.push(path)
  }
}
walk('lib')
for (const path of runtime) check(`files lists ${path}`, covered(path), path)

// ---- Result -----------------------------------------------------------------
if (failures.length > 0) {
  console.log(`\n${failures.length} FAILED: ${failures.join('; ')}`)
  process.exitCode = 1
} else {
  console.log('\nALL CHECKS PASSED')
}
