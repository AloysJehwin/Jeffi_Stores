// The two ways a file names another: relative to itself, or from the repository root. Each helper returns the
// spelling for the new layout, or null when the reference is not a moved path or is already right.
import path from 'node:path'
import { DISSOLVED, MOVES, ROOT_DIRS, ROOT_FILES, mapPath, unmapPath } from './layout.mjs'

const P = path.posix
export const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export const NAMES = [...ROOT_DIRS, ...ROOT_FILES]
const byLength = list => [...list].sort((a, b) => b.length - a.length).map(esc).join('|')
export const DIR_RE = byLength(ROOT_DIRS)
export const FILE_RE = byLength(ROOT_FILES)

export function treeView(files) {
  const all = new Set(files)
  const dirs = new Set([''])
  for (const f of files) {
    for (let d = P.dirname(f); d !== '.' && !dirs.has(d); d = P.dirname(d)) dirs.add(d)
  }
  return { files: all, dirs, has: p => all.has(p) || dirs.has(p) }
}

// Both views of the tree, from the files as they are now (moved or not).
export function makeContext(files) {
  return { oldTree: treeView(files.map(unmapPath)), newTree: treeView(files), log: [] }
}

export const dirOf = f => (P.dirname(f) === '.' ? '' : P.dirname(f))
export const norm = p => {
  const n = P.normalize(p || '.')
  return n === '.' ? '' : n.replace(/\/$/, '')
}
const EXT = ['', '.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx', '.json', '.d.ts', '/index.ts', '/index.tsx', '/index.js', '/index.mjs']
// Does an import-like path name something in the tree (with the extensions module resolution would try)?
export function probe(tree, p) {
  const bases = new Set([p, p.replace(/\.(m?)js$/, '.$1ts'), p.replace(/\.js$/, '.tsx')])
  return [...bases].some(b => EXT.some(e => tree.has(b + e)))
}

// How many of a path's segments exist below `base`, from the first on.
export function reach(tree, base, p) {
  const parts = p.split('/').filter(Boolean)
  let n = 0
  while (n < parts.length && tree.has(P.join(base, ...parts.slice(0, n + 1)))) n++
  return n
}

// The service or package a file belongs to: its paths may be written from that folder.
export function unitOf(file) {
  const [a, b] = file.split('/')
  if (/-service$/.test(a) || a === 'ai-platform') return a
  return a === 'packages' && b && file.split('/').length > 2 ? `packages/${b}` : null
}

// The part of a path before any glob or template: what can be looked up.
export function literal(p) {
  const i = p.search(/[*{$?[]/)
  return i < 0 ? p : p.slice(0, i)
}

// kubectl's short name for a Deployment (deploy/$d, "deploy/${1#*/}", deploy/<slug>-admin-service, deploy/"$name",
// "deploy/jeffi-stores-$v"), not the folder: no path in it starts with a quote or jeffi-.
export const isKubectlName = (text, at) => /^deploy\/(?:[$<"']|jeffi-)/.test(text.slice(at, at + 13))

// The folder a line has entered before `at` with `cd <folder> &&` (or ; or ||): a path after it is relative to that
// folder. A ) between the two ends the subshell the cd ran in; a cd to anything but a plain folder ends it too.
const CD = /(?:^|[\s(;&|])cd(?:\s+(["']?)([^\s"';&|)]+)\1)?\s*(?:&&|;|\|\|)/g
export function cdHere(text, at) {
  const line = text.slice(text.lastIndexOf('\n', at - 1) + 1, at)
  let dir = null
  for (const m of line.matchAll(CD)) {
    let depth = 0
    const closed = [...line.slice(m.index + m[0].length)].some(c => (c === '(' ? (depth++, false) : c === ')' && depth-- === 0))
    dir = !closed && /^[\w.@][\w.@/-]*$/.test(m[2] ?? '') ? m[2].replace(/^\.\//, '') : null
  }
  return dir
}

// A folder with moves below it is split: a glob over it now spans several folders.
export const isSplit = p => MOVES.some(([from]) => from.startsWith(`${p.replace(/\/$/, '')}/`))

const globRe = g => new RegExp(`^${g.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')
  .replace(/\{([^}]*)\}/g, (m, alts) => `(?:${alts.split(',').join('|')})`)}$`)
// Where the files a one-level glob matches went, when they all went to one folder (vitest*.config.ts to infra/).
function globHome(tree, dir, pattern) {
  const re = globRe(pattern)
  const homes = new Set()
  for (const f of tree.files) if (dirOf(f) === dir && re.test(P.basename(f))) homes.add(dirOf(mapPath(f)))
  return homes.size === 1 ? [...homes][0] : null
}

// Relative to the file (or to `oldBase`/`newBase`, folders from the repo root, as tsconfig's baseUrl). The token
// may carry ./ or ../, a glob or template tail and a trailing slash; all of them are kept.
export function fixRelative(token, oldFile, newFile, ctx, { needExisting = false, oldBase, newBase } = {}) {
  const lead = token.startsWith('./') ? './' : ''
  const lit = literal(token)
  const whole = lit === token
  const head = whole ? token.replace(/\/$/, '') : lit.slice(0, lit.lastIndexOf('/') + 1).replace(/\/$/, '')
  const tail = whole ? (token.endsWith('/') && head ? '/' : '') : token.slice(lit.lastIndexOf('/') + 1)
  const oldDir = oldBase ?? dirOf(oldFile)
  const newDir = newBase ?? dirOf(newFile)
  const target = norm(P.join(oldDir, head))
  if (target.startsWith('..')) return null
  const now = (!whole && !tail.includes('/') && globHome(ctx.oldTree, target, tail)) || mapPath(target)
  const naive = norm(P.join(newDir, head))
  if (naive === now) return null
  // Already written for the new layout: the old reading names nothing, the new one does.
  if (!probe(ctx.oldTree, target) && probe(ctx.newTree, naive)) return null
  if (needExisting && !probe(ctx.oldTree, target)) return null
  let rel = P.relative(newDir, now) || '.'
  if (lead && !rel.startsWith('.')) rel = `./${rel}`
  const out = whole ? `${rel}${tail}` : rel === '.' && !lead && !head ? tail : `${rel}/${tail}`
  return out === token ? null : out
}

// From the root: a command run there, a workflow, a Dockerfile, a doc. When the file's own folder has an entry of
// the same first name the path may be relative to it: it is taken from the root only when more of it exists there,
// else left alone and logged.
export function fixRoot(token, oldFile, ctx, { anchored = false } = {}) {
  const lit = literal(token)
  const first = lit.split('/')[0]
  if (!NAMES.includes(first)) return null
  if (ROOT_DIRS.includes(first) && !lit.startsWith(`${first}/`) && lit !== first) return null
  // Under a dissolved folder's name, a path that is none of its moved files means a service's own folder.
  if (DISSOLVED.includes(first) && mapPath(lit.replace(/\/$/, '')) === lit.replace(/\/$/, '')) return null
  const look = lit === token ? lit.replace(/\/$/, '') : lit.slice(0, Math.max(lit.lastIndexOf('/'), 0))
  const oldDir = dirOf(oldFile)
  if (!anchored && oldDir && ctx.oldTree.has(P.join(oldDir, first)) && reach(ctx.oldTree, oldDir, look) >= reach(ctx.oldTree, '', look)) {
    ctx.log.push({ file: oldFile, rule: 'ambiguous', from: token })
    return null
  }
  // Nothing of that name from the root, and more of it in the file's own service or package: written from there.
  const unit = unitOf(oldFile)
  if (!anchored && unit && !probe(ctx.oldTree, look) && reach(ctx.oldTree, unit, look) > reach(ctx.oldTree, '', look)) {
    ctx.log.push({ file: oldFile, rule: 'own-unit', from: token })
    return null
  }
  if (!probe(ctx.oldTree, look)) ctx.log.push({ file: oldFile, rule: 'unverified', from: token })
  if (isSplit(look) && lit !== token) ctx.log.push({ file: oldFile, rule: 'split', from: token })
  const headPath = lit.endsWith('/') ? lit.slice(0, -1) : lit
  const moved = mapPath(headPath) + (lit.endsWith('/') ? '/' : '') + token.slice(lit.length)
  return moved === token ? null : moved
}

// From a service's own folder, one or two levels below the root: a command run there (next lint --dir), a path the
// app resolves (a Turbopack alias), a working directory (font folders). Only when the path names nothing from the
// file itself (or from `base`, where the text is run: '' for commands run at the root); the service folder keeps its
// place, so only what follows the ../ changes.
export function fixFromService(token, oldFile, ctx, { base = dirOf(oldFile) } = {}) {
  const ups = /^(?:\.\.\/){1,2}/.exec(token)?.[0]
  if (!ups) return null
  const rest = token.slice(ups.length)
  const lit = literal(rest)
  const look = lit === rest ? lit.replace(/\/$/, '') : lit.slice(0, Math.max(lit.lastIndexOf('/'), 0))
  if (!ROOT_DIRS.includes(look.split('/')[0]) || !probe(ctx.oldTree, look)) return null
  if (probe(ctx.oldTree, norm(P.join(base, ups + look)))) return null
  const out = fixRoot(rest, oldFile, ctx, { anchored: true })
  return out && ups + out
}

export { P, mapPath, unmapPath }
