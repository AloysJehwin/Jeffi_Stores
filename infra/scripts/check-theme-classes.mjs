#!/usr/bin/env node
// Storefront components follow the store's theme; infra/docs/THEME_CONTRACT.md lists the rules (colour, field, heading, shadow)
// and `theme-exempt`. Shrink-only against infra/scripts/theme-classes-allowlist.json (--prune records a lower count).
// Usage: node infra/scripts/check-theme-classes.mjs [--root <dir>] [--init | --prune] [--report <file>]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const ALLOWLIST = 'infra/scripts/theme-classes-allowlist.json'
const BASE = 'infra/shared/store-core/src/components'
const DIRS = ['visitor', 'shared', 'auth', 'subscriptions', 'payments', 'storefront-ai', 'business']
const FILES = ['ConditionalLayout.tsx', 'PolicyConsentGate.tsx', 'ThemeToggle.tsx']

const NEUTRAL = /(?<![\w-])((?:[a-z0-9-]+:)*)(bg|text|border|ring|ring-offset|divide|from|via|to|placeholder|fill|stroke|outline|decoration|caret|accent|shadow)-(white|black|gray|slate|zinc|neutral|stone)(?:-(\d{2,3}))?(?:\/(\d{1,3}))?(?![\w-])/g
const SHADOW = /(?<![\w-])(?:[a-z0-9-]+:)*shadow-(?:md|lg|xl|2xl)(?![\w-])/
const HOOKED = /\bui-(?:card|raised|input|btn)\b/
const NON_TEXT = /\btype=["'{]*(?:checkbox|radio|hidden|file|range|color|submit|button|image|reset)\b/

function walk(dir) {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => {
    const p = path.join(dir, d.name)
    return d.isDirectory() ? walk(p) : d.name.endsWith('.tsx') && !/\.(test|spec|stories)\.tsx$/.test(d.name) ? [p] : []
  })
}

export function themeFiles(root) {
  const base = path.join(root, BASE)
  const files = [...DIRS.flatMap(d => walk(path.join(base, d))), ...FILES.map(f => path.join(base, f)).filter(f => fs.existsSync(f))]
  return files.map(f => path.relative(root, f).split(path.sep).join('/')).sort()
}

function colourHits(line) {
  let n = 0
  for (const m of line.matchAll(NEUTRAL)) {
    const [, , prop, hue, , alpha] = m
    if (prop === 'text' && hue === 'white') continue
    if (hue === 'black' && alpha && ['bg', 'from', 'via', 'to'].includes(prop)) continue
    n++
  }
  return n
}

// The text of each JSX tag opened by `<name`, up to its closing `>` outside braces.
function tags(src, names) {
  const out = []
  const re = new RegExp(`<(${names})(?=[\\s>/])`, 'g')
  for (const m of src.matchAll(re)) {
    let depth = 0
    let i = m.index + m[0].length
    for (; i < src.length; i++) {
      const c = src[i]
      if (c === '{') depth++
      else if (c === '}') depth--
      else if (c === '>' && depth === 0) break
    }
    out.push({ at: m.index, name: m[1], text: src.slice(m.index, i + 1) })
  }
  return out
}

export function themeIssues(src) {
  const lines = src.split('\n')
  const exempt = new Set()
  lines.forEach((l, i) => {
    if (l.includes('theme-exempt')) {
      exempt.add(i)
      exempt.add(i + 1)
    }
  })
  const lineOf = at => src.slice(0, at).split('\n').length - 1
  const issues = []
  lines.forEach((l, i) => {
    if (exempt.has(i)) return
    const c = colourHits(l)
    if (c) issues.push({ kind: 'colour', line: i + 1, count: c })
    if (SHADOW.test(l) && !HOOKED.test(l)) issues.push({ kind: 'shadow', line: i + 1, count: 1 })
  })
  for (const t of tags(src, 'input|textarea|select')) {
    const at = lineOf(t.at)
    if (exempt.has(at) || (t.name === 'input' && NON_TEXT.test(t.text)) || /\bui-input\b/.test(t.text)) continue
    issues.push({ kind: 'field', line: at + 1, count: 1 })
  }
  for (const t of tags(src, 'h1|h2|h3')) {
    const at = lineOf(t.at)
    if (exempt.has(at) || /\bui-heading\b/.test(t.text)) continue
    issues.push({ kind: 'heading', line: at + 1, count: 1 })
  }
  return issues
}

export function themeCounts(root) {
  const out = {}
  for (const f of themeFiles(root)) {
    const n = themeIssues(fs.readFileSync(path.join(root, f), 'utf8')).reduce((s, x) => s + x.count, 0)
    if (n) out[f] = n
  }
  return out
}

function main(argv) {
  let root = here
  const flag = k => argv.includes(k)
  const at = argv.indexOf('--root')
  if (at >= 0) root = path.resolve(argv[at + 1])
  const file = path.join(root, ALLOWLIST)
  const counts = themeCounts(root)
  const write = c => fs.writeFileSync(file, `${JSON.stringify({ files: Object.fromEntries(Object.entries(c).sort(([a], [b]) => a.localeCompare(b))) }, null, 2)}\n`)

  const rep = argv.indexOf('--report')
  if (rep >= 0) {
    const lines = themeFiles(root).flatMap(f => themeIssues(fs.readFileSync(path.join(root, f), 'utf8')).map(x => `${f}:${x.line} ${x.kind}${x.count > 1 ? ` x${x.count}` : ''}`))
    fs.writeFileSync(path.resolve(argv[rep + 1]), `${lines.join('\n')}\n`)
    console.log(`Wrote ${lines.length} findings.`)
    return
  }
  if (flag('--init')) {
    if (fs.existsSync(file)) {
      console.error(`${ALLOWLIST} already exists; it only shrinks (use --prune).`)
      process.exit(1)
    }
    write(counts)
    console.log(`Wrote ${ALLOWLIST}: ${Object.keys(counts).length} files, ${Object.values(counts).reduce((a, b) => a + b, 0)} findings.`)
    return
  }
  if (!fs.existsSync(file)) {
    console.error(`${ALLOWLIST} is missing. Generate it once with --init.`)
    process.exit(1)
  }
  const allowed = JSON.parse(fs.readFileSync(file, 'utf8')).files ?? {}
  const exists = new Set(themeFiles(root))
  const over = Object.entries(counts).filter(([f, n]) => n > (allowed[f] ?? 0))
  const under = Object.entries(allowed).filter(([f, n]) => exists.has(f) && (counts[f] ?? 0) < n)
  const gone = Object.keys(allowed).filter(f => !exists.has(f))

  if (flag('--prune')) {
    const keep = Object.fromEntries(Object.entries(allowed).filter(([f]) => exists.has(f)).map(([f, n]) => [f, Math.min(n, counts[f] ?? 0)]).filter(([, n]) => n > 0))
    write(keep)
    console.log(`Pruned: ${Object.keys(keep).length} files, ${Object.values(keep).reduce((a, b) => a + b, 0)} findings allowed.`)
    if (over.length) {
      console.error('Over their allowance (use theme tokens and ui-* hooks, see infra/docs/THEME_CONTRACT.md):')
      for (const [f, n] of over) console.error(`  ${f}: ${n} > ${allowed[f] ?? 0}`)
      process.exit(1)
    }
    return
  }
  const problems = []
  if (over.length) problems.push('Raw colours or unhooked fields/headings/shadows over the allowance (infra/docs/THEME_CONTRACT.md):', ...over.map(([f, n]) => `  ${f}: ${n} > ${allowed[f] ?? 0}`))
  if (under.length) problems.push(`Fewer findings than ${ALLOWLIST} allows: run with --prune to record it:`, ...under.map(([f, n]) => `  ${f}: ${counts[f] ?? 0} < ${n}`))
  if (gone.length) problems.push(`Allowlisted files that no longer exist: run with --prune:`, ...gone.map(f => `  ${f}`))
  if (problems.length) {
    console.error(problems.join('\n'))
    process.exit(1)
  }
  console.log(`Theme classes: ${Object.values(counts).reduce((a, b) => a + b, 0)} findings in ${Object.keys(counts).length} files, none over the allowance.`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
