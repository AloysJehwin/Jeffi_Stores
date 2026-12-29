#!/usr/bin/env node
// Checks the catalogs and their use. Errors: bad JSON or ICU, a translation whose placeholders differ from English,
// a key English does not have, a key code asks for that does not exist, and a key a live locale lacks. Warnings: the
// other missing translations (beta and hidden locales, and the baseline's; the app shows English), unused keys and
// hard-coded text in files that already translate. The overlay (messages/en/intl, a store abroad's English) may hold
// only keys English has, with the same placeholders and tags, and none of the Indian terms (lib/i18n-catalogs.mjs).
// The baseline (infra/scripts/i18n-check-baseline.json) holds the gaps live locales had before readiness flags, so only new
// keys must be complete. It only shrinks: --prune-baseline drops what is translated or gone; --init-baseline writes
// it only when there is none.
// A beta locale's gaps are one warning per locale; --coverage prints how complete each locale is, shopper texts and all.
// Usage: node infra/scripts/i18n-check.mjs [--strict | --prune-baseline | --init-baseline | --coverage]
//   (npm run i18n:check; --strict fails on every missing translation, in any locale, baseline or not)
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseMessage } from './lib/icu.mjs'
import {
  BASELINE, MESSAGES, NAMESPACE_RE, SHOPPER_NAMESPACES, SOURCE_LOCALE, catalogPath, flatten, indianTermsIn, namespacesOf, overlayNamespaces, overlayPath,
  readBaseline, readCatalog, readOverlay, shrinkBaseline, supportedLocales, writeBaseline,
} from './lib/i18n-catalogs.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SOURCES = /^(?:infra\/shared\/[a-z0-9-]+\/src|[a-z0-9-]+-service\/src|mobile-service\/client\/(?:app|src))\/.*\.[jt]sx?$/
const NOT_SOURCE = /(?:^|\/)(?:tests?|integration-tests|ui-tests|__tests__|__mocks__)\/|\.(?:test|spec)\.[jt]sx?$/
const same = (a, b) => a.size === b.size && [...a].every(x => b.has(x))
const list = set => [...set].join(', ') || 'none'
const sample = (keys, n) => `${keys.slice(0, n).join(', ')}${keys.length > n ? ', ...' : ''}`

/** Every catalog problem, the English keys as full paths (`namespace.key`), and Map(namespace => Set(key)) of the
 *  keys some live locale lacks. */
export function checkCatalogs(root, { strict = false } = {}) {
  const errors = []
  const warnings = []
  const keys = new Map()
  const locales = supportedLocales(root)
  const known = locales.map(l => l.code)
  const live = new Set(locales.filter(l => l.status === 'live').map(l => l.code))
  const beta = new Set(locales.filter(l => l.status === 'beta').map(l => l.code))
  const betaGaps = new Map()
  // Once one entry names its status every entry must, or a live locale would go unchecked.
  if (locales.some(l => l.status)) {
    for (const l of locales.filter(l => !l.status)) errors.push(`infra/shared/i18n/src/config.ts: "${l.code}" has no status; write it right after english, on the same line`)
  }
  const baseline = readBaseline(root)
  const gaps = new Map()
  const dir = path.join(root, MESSAGES)
  const folders = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => fs.statSync(path.join(dir, f)).isDirectory()) : []
  for (const folder of folders) if (!known.includes(folder)) errors.push(`${MESSAGES}/${folder}: not a locale in infra/shared/i18n/src/config.ts`)

  const load = (locale, namespace) => {
    const file = catalogPath(locale, namespace)
    try {
      const tree = readCatalog(root, locale, namespace)
      return tree ? flatten(tree, problem => errors.push(`${file}: ${problem}`)) : null
    } catch (error) {
      errors.push(`${file}: ${error.message}`)
      return null
    }
  }
  const parse = (file, key, value) => {
    const parsed = parseMessage(value)
    for (const problem of parsed.errors) errors.push(`${file}: "${key}": ${problem}`)
    return parsed
  }

  const english = new Map()
  for (const namespace of namespacesOf(root, SOURCE_LOCALE)) {
    const file = catalogPath(SOURCE_LOCALE, namespace)
    if (!NAMESPACE_RE.test(namespace)) errors.push(`${file}: name catalogs like "storefront" or "admin.orders"`)
    const values = load(SOURCE_LOCALE, namespace) ?? {}
    const parsed = new Map(Object.entries(values).map(([key, value]) => [key, parse(file, key, value)]))
    english.set(namespace, parsed)
    for (const key of parsed.keys()) {
      if (keys.has(`${namespace}.${key}`)) errors.push(`${file}: "${namespace}.${key}" is also in ${keys.get(`${namespace}.${key}`)}`)
      keys.set(`${namespace}.${key}`, file)
    }
  }

  for (const namespace of overlayNamespaces(root)) {
    const file = overlayPath(namespace)
    const source = english.get(namespace)
    if (!source) {
      errors.push(`${file}: no English catalog of that name`)
      continue
    }
    let values
    try {
      values = flatten(readOverlay(root, namespace), problem => errors.push(`${file}: ${problem}`))
    } catch (error) {
      errors.push(`${file}: ${error.message}`)
      continue
    }
    for (const [key, value] of Object.entries(values)) {
      const expected = source.get(key)
      if (!expected) {
        errors.push(`${file}: "${key}" is not in English`)
        continue
      }
      if (!value.trim()) {
        errors.push(`${file}: "${key}" is empty`)
        continue
      }
      const parsed = parse(file, key, value)
      if (parsed.errors.length) continue
      if (!same(parsed.args, expected.args)) errors.push(`${file}: "${key}": placeholders ${list(parsed.args)}, English has ${list(expected.args)}`)
      if (!same(parsed.tags, expected.tags)) errors.push(`${file}: "${key}": tags ${list(parsed.tags)}, English has ${list(expected.tags)}`)
      const terms = indianTermsIn(value)
      if (terms.length) errors.push(`${file}: "${key}" names ${terms.join(', ')}; a store abroad's text names none of India's terms`)
    }
  }

  // Every locale config.ts names, so a live one without catalogs fails too.
  for (const locale of known.filter(code => code !== SOURCE_LOCALE)) {
    for (const namespace of namespacesOf(root, locale)) {
      if (!english.has(namespace)) errors.push(`${catalogPath(locale, namespace)}: no English catalog of that name`)
    }
    for (const [namespace, source] of english) {
      const file = catalogPath(locale, namespace)
      const values = load(locale, namespace) ?? {}
      for (const [key, value] of Object.entries(values)) {
        const expected = source.get(key)
        if (!expected) {
          errors.push(`${file}: "${key}" is not in English`)
          continue
        }
        const parsed = parse(file, key, value)
        if (parsed.errors.length) continue
        if (!same(parsed.args, expected.args)) errors.push(`${file}: "${key}": placeholders ${list(parsed.args)}, English has ${list(expected.args)}`)
        if (!same(parsed.tags, expected.tags)) errors.push(`${file}: "${key}": tags ${list(parsed.tags)}, English has ${list(expected.tags)}`)
      }
      const missing = [...source.keys()].filter(key => !values[key])
      if (!missing.length) continue
      if (strict) {
        errors.push(`${file}: ${missing.length} untranslated (${missing.join(', ')})`)
        continue
      }
      if (beta.has(locale)) {
        const [n, total] = betaGaps.get(locale) ?? [0, 0]
        betaGaps.set(locale, [n + missing.length, total + source.size])
        continue
      }
      if (!live.has(locale)) {
        warnings.push(`${file}: ${missing.length} untranslated (${sample(missing, 3)})`)
        continue
      }
      gaps.set(namespace, new Set([...(gaps.get(namespace) ?? []), ...missing]))
      const allowed = baseline.get(namespace) ?? new Set()
      const fresh = missing.filter(key => !allowed.has(key))
      const listed = missing.filter(key => allowed.has(key))
      if (fresh.length) errors.push(`${file}: ${fresh.length} untranslated in a live locale (${sample(fresh, 10)})`)
      if (listed.length) warnings.push(`${file}: ${listed.length} untranslated (${sample(listed, 3)})`)
    }
  }
  for (const [locale, [n, total]] of betaGaps) warnings.push(`${MESSAGES}/${locale}: beta, ${n} of ${total} texts untranslated (node infra/scripts/i18n-check.mjs --coverage)`)
  const stale = [...baseline].reduce((n, [namespace, listed]) => n + [...listed].filter(key => !gaps.get(namespace)?.has(key)).length, 0)
  if (stale && !strict) warnings.push(`${BASELINE}: ${stale} key(s) no live locale lacks any more: node infra/scripts/i18n-check.mjs --prune-baseline`)
  return { errors, warnings, keys, namespaces: [...english.keys()], gaps }
}

const DECLARATION = /\b(?:const|let)\s+(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations|getTranslator|translatorFor)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g
const FACTORY = /\b(?:useTranslations|getTranslations|getTranslator|translatorFor)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g

/** The namespace a translator call names: '' for the root, null when it is not a literal. */
function namespaceOf(call, args) {
  const text = args.trim()
  if (!text) return ''
  const named = /namespace:\s*(['"])([\w.-]+)\1/.exec(text)
  if (named) return named[2]
  const literals = [...text.matchAll(/(?:^|,)\s*(['"])([\w.-]+)\1\s*(?=,|$)/g)]
  // getTranslator(locale, ns) and translatorFor(locale, messages, ns) put it after the locale.
  if (/getTranslator|translatorFor/.test(call)) return /^\s*(['"])[\w.-]+\1\s*,/.test(text) && literals.length < 2 ? null : (literals.at(-1)?.[2] ?? null)
  return literals[0]?.[2] ?? (text.startsWith('{') ? '' : null)
}

/** Keys the files ask for: exact ones, and prefixes under which any key may be used. */
export function scanSources(files) {
  const used = []
  const prefixes = new Set()
  const hardcoded = []
  const join = (namespace, key) => [namespace, key].filter(Boolean).join('.')
  for (const { path: file, text } of files) {
    for (const marker of text.matchAll(/i18n-keys:\s*([\w.*-]+)/g)) prefixes.add(marker[1].replace(/\.?\*$/, ''))
    const declared = []
    for (const m of text.matchAll(DECLARATION)) {
      const namespace = namespaceOf(m[0], m[2])
      declared.push({ name: m[1], namespace, at: m.index, call: m.index + m[0].length })
    }
    // A translator made any other way (inside Promise.all, passed straight on): its whole namespace counts as used.
    for (const m of text.matchAll(FACTORY)) {
      if (declared.some(d => m.index >= d.at && m.index < d.call)) continue
      const namespace = namespaceOf(m[0], m[1])
      if (namespace) prefixes.add(namespace)
    }
    if (!declared.length) continue
    for (const name of new Set(declared.map(d => d.name))) {
      const calls = new RegExp(`(?<![\\w.$])${name}(\\.(?:rich|markup|raw|has))?\\(\\s*(?:'([^'\\n]*)'|"([^"\\n]*)"|\`([^\`]*)\`|([^'"\`\\s)]))`, 'g')
      for (const m of text.matchAll(calls)) {
        const scope = declared.filter(d => d.name === name && d.at < m.index).at(-1)
        if (!scope || scope.namespace === null) continue
        const [, method, single, double, template] = m
        const literal = single ?? double ?? (template && !template.includes('${') ? template : undefined)
        if (literal === undefined) {
          const fixed = template?.split('${')[0].replace(/\.?[^.]*$/, '') ?? ''
          prefixes.add(join(scope.namespace, fixed))
        } else if (method === '.raw') prefixes.add(join(scope.namespace, literal))
        else if (method !== '.has') used.push({ file, key: join(scope.namespace, literal), line: text.slice(0, m.index).split('\n').length })
        else prefixes.add(join(scope.namespace, literal))
      }
      // The translator handed to a helper may use anything in its namespace.
      const passed = new RegExp(`(?:[(,]\\s*|=\\{)${name}\\s*[),}]`)
      if (passed.test(text)) for (const d of declared) if (d.name === name && d.namespace) prefixes.add(d.namespace)
    }
    if (file.endsWith('.tsx')) hardcoded.push(...hardcodedText(file, text))
  }
  return { used, prefixes, hardcoded }
}

function hardcodedText(file, text) {
  const lines = text.split('\n')
  const found = []
  const add = (index, value) => {
    const line = text.slice(0, index).split('\n').length
    if (!/i18n-ignore/.test(`${lines[line - 2] ?? ''}${lines[line - 1] ?? ''}`)) found.push(`${file}:${line}: hard-coded text "${value.slice(0, 40)}"`)
  }
  for (const m of text.matchAll(/\b(?:aria-label|title|placeholder|alt)=(["'])([^"'{}]*[A-Za-z]{2}[^"'{}]*)\1/g)) add(m.index, m[2])
  for (const m of text.matchAll(/>([^<>{}]*)<\//g)) {
    const value = m[1].trim()
    if (/[A-Za-z]{2}/.test(value) && !/=>|;|&&|\|\||[=]/.test(value)) add(m.index + m[0].indexOf(value), value)
  }
  return found
}

function sourceFiles(root) {
  const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return out.split('\n')
    .filter(f => SOURCES.test(f) && !NOT_SOURCE.test(f) && fs.existsSync(path.join(root, f)))
    .map(f => ({ path: f, text: fs.readFileSync(path.join(root, f), 'utf8') }))
    .filter(f => /Translat|translatorFor|i18n-keys/.test(f.text))
}

export function checkUsage(keys, { used, prefixes, hardcoded }) {
  const errors = used
    .filter(u => !keys.has(u.key))
    .map(u => `${u.file}:${u.line}: "${u.key}" is not in the English catalogs`)
  const asked = new Set(used.map(u => u.key))
  const covered = key => asked.has(key) || [...prefixes].some(p => !p || key === p || key.startsWith(`${p}.`))
  const unused = [...keys.keys()].filter(key => !covered(key))
  const warnings = [...hardcoded]
  if (unused.length) warnings.push(`${unused.length} key(s) no code asks for: ${unused.slice(0, 10).join(', ')}${unused.length > 10 ? ', ...' : ''}`)
  return { errors, warnings }
}

/** Machine translations nobody has read yet (infra/scripts/i18n-translate.mjs). */
export function pendingReview(root) {
  const dir = path.join(root, 'infra/shared/i18n/review')
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).flatMap(file => {
    const count = Object.keys(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))).length
    return count ? [`infra/shared/i18n/review/${file}: ${count} machine translation(s) to read`] : []
  })
}

/** Per locale: its status and how many English texts it translates, the shopper namespaces and all of them. */
export function coverage(root) {
  const english = namespacesOf(root, SOURCE_LOCALE).map(namespace => [namespace, Object.keys(flatten(readCatalog(root, SOURCE_LOCALE, namespace) ?? {}))])
  return supportedLocales(root).filter(l => l.code !== SOURCE_LOCALE).map(({ code, status }) => {
    const count = { shopper: [0, 0], all: [0, 0] }
    for (const [namespace, keys] of english) {
      const own = flatten(readCatalog(root, code, namespace) ?? {})
      const done = keys.filter(key => own[key]).length
      for (const part of SHOPPER_NAMESPACES.includes(namespace) ? ['shopper', 'all'] : ['all']) {
        count[part][0] += done
        count[part][1] += keys.length
      }
    }
    return { code, status, ...count }
  })
}

function printCoverage() {
  const share = ([done, total]) => `${done}/${total} (${total ? Math.floor((done / total) * 100) : 100}%)`
  for (const { code, status, shopper, all } of coverage(ROOT)) {
    console.log(`${code.padEnd(3)} ${(status ?? '-').padEnd(6)} shopper ${share(shopper).padEnd(20)} all ${share(all)}`)
  }
}

/** --init-baseline writes the live gaps when there is no baseline; --prune-baseline keeps only what is still missing. */
function updateBaseline(init, gaps) {
  const file = path.join(ROOT, BASELINE)
  if (init && fs.existsSync(file)) {
    console.error(`${BASELINE} already exists; it only shrinks (use --prune-baseline)`)
    process.exit(1)
  }
  if (!init && !fs.existsSync(file)) return console.log(`${BASELINE}: none, nothing to prune`)
  writeBaseline(ROOT, init ? gaps : shrinkBaseline(readBaseline(ROOT), gaps))
  const count = [...readBaseline(ROOT).values()].reduce((n, listed) => n + listed.size, 0)
  console.log(`${BASELINE}: ${count} key(s) a live locale may still lack`)
}

function main() {
  const strict = process.argv.includes('--strict')
  const init = process.argv.includes('--init-baseline')
  if (init || process.argv.includes('--prune-baseline')) return updateBaseline(init, checkCatalogs(ROOT).gaps)
  if (process.argv.includes('--coverage')) return printCoverage()
  const catalogs = checkCatalogs(ROOT, { strict })
  const usage = checkUsage(catalogs.keys, scanSources(sourceFiles(ROOT)))
  for (const warning of [...catalogs.warnings, ...usage.warnings, ...pendingReview(ROOT)]) console.log(`warn  ${warning}`)
  const errors = [...catalogs.errors, ...usage.errors]
  for (const error of errors) console.log(`error ${error}`)
  console.log(`i18n: ${catalogs.namespaces.length} namespaces, ${catalogs.keys.size} keys, ${errors.length} error(s)`)
  process.exit(errors.length ? 1 : 0)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
