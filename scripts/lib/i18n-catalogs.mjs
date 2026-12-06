// Reading and writing packages/i18n catalogs for the i18n scripts.
import fs from 'node:fs'
import path from 'node:path'

export const MESSAGES = 'packages/i18n/messages'
export const SOURCE_LOCALE = 'en'
export const NAMESPACE_RE = /^[a-z][a-zA-Z0-9-]*(\.[a-z][a-zA-Z0-9-]*)*$/

/** Codes of LOCALE_INFO in packages/i18n/src/config.ts. */
export function supportedLocales(root) {
  const source = fs.readFileSync(path.join(root, 'packages/i18n/src/config.ts'), 'utf8')
  const block = /LOCALE_INFO = \{([\s\S]*?)\n\}/.exec(source)?.[1] ?? ''
  return [...block.matchAll(/^\s+([a-z]{2,3}): \{ label: '[^']*', english: '([^']*)'/gm)].map(m => ({ code: m[1], english: m[2] }))
}

/** { 'actions.save': 'Save' } from a nested catalog; problems go to `report`. */
export function flatten(tree, report = () => {}, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(tree)) {
    const full = prefix ? `${prefix}.${key}` : key
    if (key.includes('.')) report(`key "${full}": a key may not contain a dot, nest it instead`)
    if (typeof value === 'string') out[full] = value
    else if (value && typeof value === 'object' && !Array.isArray(value)) flatten(value, report, full, out)
    else report(`key "${full}": only strings and objects`)
  }
  return out
}

/** Namespace names of one locale folder. */
export function namespacesOf(root, locale) {
  const dir = path.join(root, MESSAGES, locale)
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort()
}

export function catalogPath(locale, namespace) {
  return `${MESSAGES}/${locale}/${namespace}.json`
}

export function readCatalog(root, locale, namespace) {
  const file = path.join(root, catalogPath(locale, namespace))
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
}

export function writeCatalog(root, locale, namespace, tree) {
  const file = path.join(root, catalogPath(locale, namespace))
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(tree, null, 2)}\n`)
}

/** The translation tree in English key order, from flat values; keys without a value are left out. */
export function treeLike(english, values, prefix = '') {
  const out = {}
  for (const [key, source] of Object.entries(english)) {
    const full = prefix ? `${prefix}.${key}` : key
    if (typeof source === 'string') {
      if (values[full]) out[key] = values[full]
    } else {
      const child = treeLike(source, values, full)
      if (Object.keys(child).length) out[key] = child
    }
  }
  return out
}
