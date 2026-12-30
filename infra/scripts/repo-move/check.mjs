// What still names the old layout after a rewrite: root paths that moved, relative paths that no longer lead
// anywhere, and patches whose text was not found. Prose about the past (a changelog, a dated plan) shows up too;
// each line is for a person to judge, and only code and config lines fail the check.
import { P, cdHere, dirOf, isKubectlName, literal, norm, probe, reach } from './paths.mjs'
import { BOUND, SERVICE_SRC, TOKEN, bareHits, inRegex, kindOf, trimToken } from './rewrite.mjs'
import { PATCHES, protectedToken } from './patches.mjs'
import { DISSOLVED, mapPath, unmapPath } from './layout.mjs'
import { scanJson } from './special.mjs'

// Text that is read, not run. YAML, units and other config count as config though their kind is 'text'.
const isProse = (file, kind) => kind === 'markdown' || (kind === 'text' && !/\.(ya?ml|toml|conf|ini|cfg|service|env\.example)$/.test(file) && file !== 'package.json')
const lineOf = (text, i) => text.slice(0, i).split('\n').length

export function residuals(files, read, ctx) {
  const out = []
  const rootRe = new RegExp(`${BOUND}(${TOKEN})`, 'gm')
  const relRe = /(['"`(])(\.{1,2}\/[^'"`)\s$]*)/g
  const svcRe = new RegExp(SERVICE_SRC, 'g')
  for (const file of files) {
    const kind = kindOf(file)
    if (kind === 'none' || kind === 'lock') continue
    let text = read(file)
    if (text == null) continue
    // A repo's own managed, exclude and retired entries are paths inside that repo, not here.
    if (kind === 'repos') text = scanJson(text, (v, keys) => keys[0] === 'repos' && /^(managed|exclude|retired)$/.test(keys.at(-1) === '[]' ? keys.at(-2) : keys.at(-1)) ? '' : null)
    const old = unmapPath(file)
    const push = (i, rule, token) => out.push({ file, line: lineOf(text, i), kind, rule, token, prose: isProse(file, kind) })
    for (const h of bareHits(text, kind)) {
      const first = h.token.split('/')[0]
      if (!ctx.newTree.has(first) && !DISSOLVED.includes(first)) push(h.index, 'bare', h.token)
    }
    for (const m of text.matchAll(rootRe)) {
      const tok = trimToken(m[1])
      const body = tok.replace(/^\.\//, '')
      const first = body.split('/')[0]
      const look = literal(body).replace(/\/$/, '')
      if (!body || protectedToken(old, body) || inRegex(kind, text, m.index, m[1], tok) || isKubectlName(text, m.index)) continue
      // After `cd <folder> &&` on the line, a path that folder has is its own.
      const cd = cdHere(text, m.index)
      if (cd && ctx.newTree.has(P.join(cd, first))) continue
      // Read from the file's own folder when as much of it exists there (as the rewrite decides).
      if (ctx.newTree.has(P.join(dirOf(file), first)) && reach(ctx.newTree, dirOf(file), look) >= reach(ctx.oldTree, '', look)) continue
      // Under a dissolved folder's name, a path that is none of its moved files means a service's own folder.
      if (DISSOLVED.includes(first) && mapPath(look) === look) continue
      if (!probe(ctx.oldTree, look) || probe(ctx.newTree, look)) continue
      push(m.index, 'root', body)
    }
    for (const m of text.matchAll(relRe)) {
      const spec = m[2]
      const lit = literal(spec)
      const head = lit === spec ? lit : lit.slice(0, lit.lastIndexOf('/') + 1)
      const now = norm(P.join(dirOf(file), head))
      if (now.startsWith('..') || probe(ctx.newTree, now)) continue
      if (!probe(ctx.oldTree, norm(P.join(dirOf(old), head)))) continue
      push(m.index, 'relative', spec)
    }
    // ../ from a service's own folder to a root folder that moved (see fixFromService). The repo list's commands run
    // at the root.
    const [here, there] = kind === 'repos' ? ['', ''] : [dirOf(file), dirOf(old)]
    for (const m of text.matchAll(svcRe)) {
      const rest = trimToken(m[2])
      const first = rest.split('/')[0]
      const look = literal(rest).replace(/\/$/, '')
      if (DISSOLVED.includes(first) || ctx.newTree.has(first) || protectedToken(old, rest)) continue
      if (probe(ctx.newTree, norm(P.join(here, m[1] + look))) || probe(ctx.oldTree, norm(P.join(there, m[1] + look)))) continue
      if (probe(ctx.oldTree, look)) push(m.index, 'from-service', m[1] + rest)
    }
  }
  return out
}

// Patches that are neither applied nor still waiting: their file changed since they were written. A file that is
// gone is reported, not failed: there is nothing left to patch.
export function patchState(exists, read) {
  return PATCHES.flatMap(p => (exists(p.file) ? [p] : [{ ...p, optional: true, gone: true }])).filter(p => {
    if (p.gone) return true
    const text = read(p.file)
    if (p.re) {
      if (p.expect) return !text.includes(p.expect)
      return !new RegExp(p.re.source, p.re.flags).test(text) || text.replace(p.re, p.replace) !== text
    }
    return !text.includes(p.replace) || text.includes(p.find)
  })
}

export function summarize(found, missed) {
  const hard = found.filter(r => !r.prose)
  const lines = []
  const byTop = new Map()
  for (const r of found) {
    const top = r.file.split('/').slice(0, r.file.startsWith('infra/') ? 2 : 1).join('/')
    byTop.set(top, (byTop.get(top) ?? 0) + 1)
  }
  lines.push(`old paths left: ${found.length} (${hard.length} in code or config, ${found.length - hard.length} in prose)`)
  for (const [top, n] of [...byTop].sort((a, b) => b[1] - a[1])) lines.push(`  ${String(n).padStart(5)}  ${top}`)
  if (hard.length) {
    lines.push('', 'in code or config:')
    for (const r of hard.slice(0, 300)) lines.push(`  ${r.file}:${r.line}  ${r.rule}  ${r.token}`)
    if (hard.length > 300) lines.push(`  … ${hard.length - 300} more`)
  }
  const required = missed.filter(p => !p.optional)
  if (missed.length) {
    lines.push('', `patches not applied: ${missed.length} (${required.length} required)`)
    for (const p of missed) lines.push(`  ${p.gone ? 'file gone' : p.optional ? 'optional' : 'REQUIRED'}  ${p.file}: ${String(p.find ?? p.re).split('\n').find(Boolean).slice(0, 100)}`)
  }
  return { text: lines.join('\n'), failed: hard.length > 0 || required.length > 0 }
}
