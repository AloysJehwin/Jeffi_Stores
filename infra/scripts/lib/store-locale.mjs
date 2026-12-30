// Engine of check-store-money.mjs and check-store-time.mjs: no new rupee or India-time literal in store code, which
// formats through the store's region, and no @jeffi/i18n formatter called without a zone or currency. Allowlists, one per sweep area: infra/scripts/store-locale-allowlist/<area>.txt, lines
// `<path> <money|time|money time>  # reason` (india-only.txt needs the reason). A new offender, a stale line (its file
// fixed or gone: delete it, or --prune) or a bad line fails. Tests, SQL (its India defaults are deliberate) and the
// platform folders below are not scanned.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
export const ALLOWLIST_DIR = 'infra/scripts/store-locale-allowlist'
export const AREAS = Object.freeze([
  'storefront', 'themes', 'business', 'store-logic', 'documents', 'messaging', 'shipping', 'legal', 'admin-commerce',
  'admin-money', 'admin-shared', 'ecom', 'controller', 'ai', 'integrations', 'mobile', 'india-only', 'other',
])
export const CHECKS = Object.freeze(['money', 'time'])
const REASON_REQUIRED = new Set(['india-only'])

const CODE = /\.[cm]?[jt]sx?$/
const NOT_STORE_CODE = [
  /(?:^|\/)node_modules\//,
  /(?:^|\/)(?:tests?|integration-tests|ui-tests|e2e|__tests__|__mocks__|fixtures)\//,
  /\.(?:test|spec|stories)\.[cm]?[jt]sx?$/,
  // Static files and vendored bundles.
  /(?:^|\/)public\//,
  // Root configs, repo tooling, deploy scripts and the AI and voice platform.
  /^(?:infra\/)?[^/]+$/,
  /^(?:infra\/(?:scripts|deploy|oss|docs|architecture|vendor)|ai-gateway-service|ocr-service|translate-service|picture-service|voice-service|graphify-out)\//,
]
// Platform folders, where rupees and Indian time are right.
export const PLATFORM = [
  // The locale core: India's country row, and India as the formatters' default.
  /^infra\/shared\/i18n\/src\//,
  // Platform billing: plans, wallet top-ups, platform invoices, AI and messaging prices are charged in rupees.
  /^infra\/shared\/pricing\//,
  /^infra\/shared\/store-core\/src\/lib\/billing\//,
  /^controller-service\/src\/lib\/(?:billing|payments)\//,
  /^controller-service\/src\/app\/api\/\(ecom\)\/ecom\/wallet\/topup\//,
  /^admin-service\/src\/app\/api\/\(admin\)\/admin\/financial\/wallet\/topup\//,
  // The platform's own AI sales calls to Indian businesses (India-only for now): Indian calling hours, rupee plan prices.
  /^controller-service\/src\/.*outreach/i,
  /^infra\/shared\/store-core\/src\/lib\/filters\/entities\/outreach-contacts\.ts$/,
]

// First match per line wins, so a line is reported once.
export const RULES = Object.freeze({
  money: [
    { id: 'rupee', re: /₹|\\u20[Bb]9|&#8377;|&#x20[Bb]9;|\bRs\.(?=\s?[\d{$])|(['"`])Rs\.?\s?\1/ },
    { id: 'inr', re: /(['"`])INR\1/ },
    { id: 'format-inr', re: /\b(?:format|fmt|to)(?:INR|Inr|Rupees?)\b/ },
    { id: 'en-in', re: /(['"`])en-IN\1/ },
  ],
  time: [
    { id: 'at-time-zone', re: /\bAT\s+TIME\s+ZONE\s+'(?:asia\/(?:kolkata|calcutta)|ist|(?:utc|gmt)?\s*\+\s*0?5:?30)'/i },
    { id: 'asia-kolkata', re: /\basia\/(?:kolkata|calcutta)\b/i },
    { id: 'offset', re: /\+0?5:?30(?!\d)/ },
    {
      id: 'ist-minutes',
      re: /\b330\s*\*\s*60|\b5\.5\s*\*\s*(?:60|3600)\b|\b5\s*\*\s*60\s*\+\s*30\b|(?:^|[^a-z])(?:IST|Ist|ist)\w*\s*[:=]\s*-?330\b|getTimezoneOffset\(\)\s*[!=]==?\s*-?330\b/,
    },
    { id: 'ist', re: /\bIST\b/ },
  ],
})

const COMMENT = /^\s*(?:\/\/|\/\*|\*|\{\s*\/\*)/

// These fall back to India when the call names no zone or currency.
const FALLBACK = {
  money: { formatMoney: a => a.length < 2 || (/^\{/.test(a[1]) && !/\bcurrency\b|\.\.\./.test(a[1])), createFormatters: a => a.length < 2 },
  time: { formatDate: a => a.length < 4 && !/\btimeZone\b/.test(a[2] ?? ''), createFormatters: a => a.length < 2 },
}
const I18N_IMPORT = /import\s*\{([^}]*)\}\s*from\s*(['"])@jeffi\/i18n(?:\/[\w-]+)?\2/g

/** The arguments of the call whose "(" is at `open`; quotes, templates and nested brackets are skipped over. */
function callArgs(src, open) {
  const args = []
  let depth = 0
  let from = open + 1
  for (let i = open; i < src.length; i++) {
    const c = src[i]
    if (c === "'" || c === '"' || c === '`') {
      for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++
    } else if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) {
      if (--depth === 0) {
        const last = src.slice(from, i).trim()
        return last ? [...args, last] : args
      }
    } else if (c === ',' && depth === 1) {
      args.push(src.slice(from, i).trim())
      from = i + 1
    }
  }
  return args
}

/** Line numbers of the formatter calls in `src` that fall back to India. */
function fallbackLines(check, src) {
  const names = new Map()
  for (const [, list] of src.matchAll(I18N_IMPORT)) {
    for (const part of list.split(',')) {
      const [name, alias] = part.trim().split(/\s+as\s+/)
      if (FALLBACK[check][name]) names.set(alias ?? name, name)
    }
  }
  if (!names.size) return []
  const calls = new RegExp(`(?<![\\w$.])(${[...names.keys()].join('|')})\\(`, 'g')
  return [...src.matchAll(calls)]
    .filter(m => FALLBACK[check][names.get(m[1])](callArgs(src, m.index + m[1].length)))
    .map(m => src.slice(0, m.index).split('\n').length)
}

export function isScanned(file) {
  return CODE.test(file) && !NOT_STORE_CODE.some(re => re.test(file)) && !PLATFORM.some(re => re.test(file))
}

/** The lines of `src` that break `check`; whole-line comments are skipped. */
export function findOffences(check, src) {
  const out = []
  const fallback = new Set(fallbackLines(check, String(src)))
  String(src).split('\n').forEach((line, i) => {
    if (COMMENT.test(line)) return
    const rule = RULES[check].find(r => r.re.test(line))?.id ?? (fallback.has(i + 1) ? 'india-default' : null)
    if (rule) out.push({ line: i + 1, rule, text: line.trim().slice(0, 160) })
  })
  return out
}

function parseLine(raw) {
  const hash = raw.indexOf('#')
  const body = (hash < 0 ? raw : raw.slice(0, hash)).trim()
  const reason = hash < 0 ? '' : raw.slice(hash + 1).trim()
  if (!body) return null
  const tokens = body.split(/\s+/)
  let n = tokens.length
  while (n > 1 && CHECKS.includes(tokens[n - 1])) n--
  return { path: tokens.slice(0, n).join(' '), checks: tokens.slice(n), reason }
}

/** `texts` is { [area]: file text }. Entries are keyed by check, then path. */
export function parseAllowlists(texts) {
  const entries = Object.fromEntries(CHECKS.map(c => [c, new Map()]))
  const errors = []
  for (const [area, text] of Object.entries(texts)) {
    const where = `${ALLOWLIST_DIR}/${area}.txt`
    if (!AREAS.includes(area)) {
      errors.push(`${where}: not an area (${AREAS.join(', ')})`)
      continue
    }
    String(text).split('\n').forEach((raw, i) => {
      if (raw.trim().startsWith('#')) return
      const e = parseLine(raw)
      if (!e) return
      const at = `${where}:${i + 1}`
      if (!e.checks.length) return errors.push(`${at}: "${e.path}" names no check (money, time)`)
      if (new Set(e.checks).size !== e.checks.length) errors.push(`${at}: "${e.path}" repeats a check`)
      if (REASON_REQUIRED.has(area) && !e.reason) errors.push(`${at}: "${e.path}" needs a reason after '#'`)
      for (const c of new Set(e.checks)) {
        const seen = entries[c].get(e.path)
        if (seen) errors.push(`${at}: "${e.path}" is already listed for ${c} in ${seen.area}.txt`)
        else entries[c].set(e.path, { area, line: i + 1 })
      }
    })
  }
  return { entries, errors }
}

/** New offenders, stale entries (file clean or gone) and malformed lines, for one check. */
export function check({ kind, files, read, texts }) {
  const { entries, errors } = parseAllowlists(texts)
  const allowed = entries[kind]
  const used = new Set()
  const offenders = []
  for (const file of files) {
    if (!isScanned(file)) continue
    const found = findOffences(kind, read(file))
    if (!found.length) continue
    if (allowed.has(file)) used.add(file)
    else offenders.push(...found.map(o => ({ file, ...o })))
  }
  const stale = [...allowed].filter(([p]) => !used.has(p)).map(([p, { area, line }]) => ({ path: p, area, line }))
  return { offenders, stale, errors }
}

/** The allowlist texts without `kind` on the stale lines; a line left with no check goes. Never adds a line. */
export function prune({ kind, stale, texts }) {
  const drop = new Map()
  for (const s of stale) {
    if (!drop.has(s.area)) drop.set(s.area, new Set())
    drop.get(s.area).add(s.line)
  }
  const out = { ...texts }
  for (const [area, lines] of drop) {
    out[area] = String(texts[area]).split('\n').flatMap((raw, i) => {
      if (!lines.has(i + 1)) return [raw]
      const e = parseLine(raw)
      const checks = e.checks.filter(c => c !== kind)
      if (!checks.length) return []
      return [`${e.path} ${checks.join(' ')}${e.reason ? `  # ${e.reason}` : ''}`]
    }).join('\n')
  }
  return out
}

function readAllowlists(root) {
  const dir = path.join(root, ALLOWLIST_DIR)
  if (!fs.existsSync(dir)) return {}
  return Object.fromEntries(fs.readdirSync(dir).filter(f => f.endsWith('.txt')).sort()
    .map(f => [f.slice(0, -4), fs.readFileSync(path.join(dir, f), 'utf8')]))
}

const HINTS = {
  money: 'Format store money with getStoreFormatters() (server) or useStoreFormatters() (client); platform amounts ' +
    '(wallet, plans, AI credits) with formatPlatformMoney().',
  time: 'Use the store\'s time zone: getStoreFormatters() / useStoreFormatters() for display, the @jeffi/i18n zone ' +
    'helpers (zonedToday, zonedHour, startOfZonedDay) for maths, public.store_tz() in SQL.',
}

export function main(kind, argv = process.argv.slice(2), root = ROOT) {
  const name = `check-store-${kind}`
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root, encoding: 'utf8', maxBuffer: 64 << 20,
  }).split('\0').filter(Boolean)
  const read = f => {
    try {
      return fs.readFileSync(path.join(root, f), 'utf8')
    } catch {
      return ''
    }
  }
  const texts = readAllowlists(root)
  const { offenders, stale, errors } = check({ kind, files, read, texts })
  if (argv.includes('--prune')) {
    const next = prune({ kind, stale, texts })
    for (const [area, text] of Object.entries(next)) {
      if (text !== texts[area]) fs.writeFileSync(path.join(root, ALLOWLIST_DIR, `${area}.txt`), text)
    }
    console.log(`${name}: pruned ${stale.length} stale ${kind} entr${stale.length === 1 ? 'y' : 'ies'}`)
  } else {
    for (const s of stale) console.error(`${ALLOWLIST_DIR}/${s.area}.txt:${s.line}: "${s.path}" has no ${kind} literal any more; remove it (or run with --prune)`)
  }
  for (const o of offenders) console.error(`${o.file}:${o.line}: [${o.rule}] ${o.text}`)
  for (const e of errors) console.error(e)
  const failed = offenders.length || errors.length || (stale.length && !argv.includes('--prune'))
  if (failed) {
    if (offenders.length) {
      console.error(`\n${name}: ${offenders.length} new line(s) in store code. ${HINTS[kind]} Code that only ever runs ` +
        `for Indian stores goes in ${ALLOWLIST_DIR}/india-only.txt with a reason.`)
    }
    process.exit(1)
  }
  console.log(`${name}: ok (${files.filter(isScanned).length} files scanned)`)
}
