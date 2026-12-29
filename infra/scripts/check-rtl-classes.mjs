#!/usr/bin/env node
// Shrink-only ratchet: no new Tailwind class that names left or right (ml-, right-, text-left …), so that a page also
// reads right to left. infra/scripts/rtl-allowlist/<area>.txt holds `<path> <count>`, maybe followed by `# why they stay`: the
// classes a file still has. More than that fails, and so does a count that is too high: --prune lowers it and keeps the
// reason. --init writes the lists from scratch.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const LIST_DIR = 'infra/scripts/rtl-allowlist'
const CORE = 'infra/shared/store-core/src/'
export const AREAS = Object.freeze({
  visitor: [`${CORE}components/visitor/`],
  site: [`${CORE}lib/site/`],
  storefront: ['storefront-service/src/'],
  business: [`${CORE}components/business/`, 'business-service/src/'],
  'admin-kit': [`${CORE}components/admin/`],
  shared: [CORE],
  admin: ['admin-service/src/'],
  controller: ['controller-service/src/'],
  showcase: ['showcase-service/src/'],
})

/** Where a file belongs; null when it is not a page's code. */
export function areaOf(file) {
  if (!/\.tsx?$/.test(file) || /\.(?:test|spec|d)\.tsx?$/.test(file)) return null
  return Object.keys(AREAS).find(a => AREAS[a].some(p => file.startsWith(p))) ?? null
}

const SIDE = '(?:left|right)'
const SIZE = '(?:\\d|\\[|px$|full$|auto$)'
// [the family that an rtl: class of the same kind answers, the pattern]
const PHYSICAL = [
  ['margin', new RegExp(`^-?(?:ml|mr)-${SIZE}`)],
  ['padding', new RegExp(`^(?:pl|pr)-${SIZE}`)],
  ['side', new RegExp(`^-?${SIDE}-${SIZE}`)],
  ['scroll', new RegExp(`^-?scroll-(?:ml|mr|pl|pr)-${SIZE}`)],
  ['text', new RegExp(`^text-${SIDE}$`)],
  ['float', new RegExp(`^(?:float|clear)-${SIDE}$`)],
  ['rounded', /^rounded-(?:l|r|tl|tr|bl|br)(?:-|$)/],
  ['border', /^border-(?:l|r)(?:-|$)/],
  ['origin', new RegExp(`^origin-(?:(?:top|bottom)-)?${SIDE}$`)],
  ['translate', /^-?translate-x-(?:\d|\[|px$|full$)/],
  ['space', /^-?space-x-(?!reverse$)/],
  ['divide', /^divide-x(?:-(?!reverse$)|$)/],
]
// The centre is the same from both sides.
const NEUTRAL = /^-?(?:left|right|translate-x)-(?:1\/2|\[(?:-?50%)\])$|^-?translate-x-0$/
const MIRROR = [[/^(-?)ml-/, '$1mr-'], [/^(-?)mr-/, '$1ml-'], [/^pl-/, 'pr-'], [/^pr-/, 'pl-'], [/^(-?)left-/, '$1right-'], [/^(-?)right-/, '$1left-']]
const mirrored = name => MIRROR.reduce((out, [re, to]) => out ?? (re.test(name) ? name.replace(re, to) : null), null)

/** The classes of one line that name left or right without an rtl: class beside them or a mirrored twin. */
export function physicalClasses(line) {
  if (/^\s*(?:\/\/|\/?\*|\{\/\*)/.test(line)) return []
  const tokens = line.split(/[\s'"`{}<>,;()]+/).filter(Boolean).map(raw => {
    const cut = raw.lastIndexOf(':', raw.includes('[') ? raw.lastIndexOf('[') : raw.length)
    return { variants: raw.slice(0, cut + 1), name: raw.slice(cut + 1).replace(/^!/, '') }
  })
  const directed = t => /(?:^|:)(?:rtl|ltr):/.test(t.variants)
  const family = name => PHYSICAL.find(([, re]) => re.test(name))?.[0]
  const answered = new Set(tokens.filter(directed).map(t => (/^(?:space|divide)-x-reverse$/.test(t.name) ? t.name.split('-')[0] : family(t.name))))
  const has = new Set(tokens.map(t => t.variants + t.name))
  return tokens
    .filter(t => !directed(t) && !NEUTRAL.test(t.name))
    .filter(t => family(t.name) && !answered.has(family(t.name)) && !has.has(t.variants + mirrored(t.name)))
    .map(t => t.variants + t.name)
}

export const countIn = src => src.split('\n').reduce((n, line) => n + physicalClasses(line).length, 0)

const LINE = /^(\S+) (\d+)(?:\s+(#.*))?$/

export function parseList(text) {
  const out = new Map()
  for (const line of text.split('\n')) {
    const m = LINE.exec(line.trim())
    if (m) out.set(m[1], Number(m[2]))
  }
  return out
}

/** The reasons written beside a list's lines, by path. */
export function parseReasons(text) {
  const out = new Map()
  for (const line of text.split('\n')) {
    const m = LINE.exec(line.trim())
    if (m?.[3]) out.set(m[1], m[3])
  }
  return out
}

/** Files above their count, and those that need a lower one. */
export function compare(found, listed) {
  const over = []
  const stale = []
  for (const [file, n] of found) if (n > (listed.get(file) ?? 0)) over.push({ file, n, allowed: listed.get(file) ?? 0 })
  for (const [file, n] of listed) if ((found.get(file) ?? 0) < n) stale.push({ file, n: found.get(file) ?? 0, allowed: n })
  return { over, stale }
}

const write = (dir, area, counts, reasons = new Map()) => {
  const rows = [...counts].filter(([, n]) => n).sort(([a], [b]) => (a < b ? -1 : 1))
  fs.writeFileSync(path.join(dir, `${area}.txt`), rows.map(([f, n]) => `${f} ${n}${reasons.has(f) ? ` ${reasons.get(f)}` : ''}\n`).join(''))
}

export function main(argv = process.argv.slice(2), root = ROOT) {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\0')
  const dir = path.join(root, LIST_DIR)
  const found = Object.fromEntries(Object.keys(AREAS).map(a => [a, new Map()]))
  for (const file of new Set(files)) {
    const area = areaOf(file)
    if (!area || !fs.existsSync(path.join(root, file))) continue
    const src = fs.readFileSync(path.join(root, file), 'utf8')
    const n = countIn(src)
    if (n) found[area].set(file, n)
  }
  if (argv.includes('--init')) {
    fs.mkdirSync(dir, { recursive: true })
    for (const a of Object.keys(AREAS)) write(dir, a, found[a])
    return 0
  }
  let failed = 0
  let total = 0
  for (const a of Object.keys(AREAS)) {
    const at = path.join(dir, `${a}.txt`)
    const text = fs.existsSync(at) ? fs.readFileSync(at, 'utf8') : ''
    const listed = parseList(text)
    const { over, stale } = compare(found[a], listed)
    for (const o of over) {
      console.error(`${o.file}: ${o.n} classes name left or right, ${o.allowed} allowed. Use ms- me- ps- pe- start- end- text-start text-end, or add an rtl: class`)
      const src = fs.readFileSync(path.join(root, o.file), 'utf8').split('\n')
      src.forEach((line, i) => physicalClasses(line).forEach(c => console.error(`  ${o.file}:${i + 1} ${c}`)))
    }
    if (argv.includes('--prune')) {
      for (const s of stale) s.n ? listed.set(s.file, s.n) : listed.delete(s.file)
      if (stale.length) write(dir, a, listed, parseReasons(text))
    } else for (const s of stale) console.error(`${LIST_DIR}/${a}.txt: ${s.file} has ${s.n} left, not ${s.allowed} (run with --prune)`)
    failed += over.length + (argv.includes('--prune') ? 0 : stale.length)
    total += [...found[a].values()].reduce((x, y) => x + y, 0)
  }
  console.log(`check-rtl-classes: ${failed ? `${failed} to look at` : 'ok'}, ${total} classes left to turn around`)
  return failed ? 1 : 0
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main())
