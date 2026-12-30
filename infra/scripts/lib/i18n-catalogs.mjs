// Reading and writing infra/shared/i18n catalogs for the i18n scripts.
import fs from 'node:fs'
import path from 'node:path'

export const MESSAGES = 'infra/shared/i18n/messages'
export const SOURCE_LOCALE = 'en'
export const NAMESPACE_RE = /^[a-z][a-zA-Z0-9-]*(\.[a-z][a-zA-Z0-9-]*)*$/
/** Keys a live locale may still lack: the gaps from before the check. It only shrinks (infra/scripts/i18n-check.mjs). */
export const BASELINE = 'infra/scripts/i18n-check-baseline.json'

/** LOCALE_INFO in infra/shared/i18n/src/config.ts: code, native label, English name, Intl tag (null where the entry has
 *  none) and status (null where the entry names none). */
export function supportedLocales(root) {
  const source = fs.readFileSync(path.join(root, 'infra/shared/i18n/src/config.ts'), 'utf8')
  const block = /LOCALE_INFO = \{([\s\S]*?)\n\}/.exec(source)?.[1] ?? ''
  return [...block.matchAll(/^\s+([a-z]{2,3}): \{ label: '([^']*)', english: '([^']*)'(?:, status: '(live|beta|hidden)')?(.*)$/gm)]
    .map(m => ({ code: m[1], label: m[2], english: m[3], intl: /intl: '([^']*)'/.exec(m[5])?.[1] ?? null, status: m[4] ?? null }))
}

/** What a shopper reads: the storefront, checkout, account, mails, documents and the app. A beta language is
 *  translated these first (infra/scripts/i18n-check.mjs --coverage). */
export const SHOPPER_NAMESPACES = ['storefront', 'storefront.chrome', 'checkout', 'account', 'common', 'ui', 'auth', 'email', 'documents', 'mobile']

/** The baseline as Map(namespace => Set(key)); empty without the file. */
export function readBaseline(root) {
  const file = path.join(root, BASELINE)
  if (!fs.existsSync(file)) return new Map()
  const { missing = {} } = JSON.parse(fs.readFileSync(file, 'utf8'))
  return new Map(Object.entries(missing).map(([namespace, keys]) => [namespace, new Set(keys)]))
}

export function writeBaseline(root, baseline) {
  const missing = {}
  for (const namespace of [...baseline.keys()].sort()) {
    if (baseline.get(namespace).size) missing[namespace] = [...baseline.get(namespace)].sort()
  }
  fs.writeFileSync(path.join(root, BASELINE), `${JSON.stringify({ missing }, null, 2)}\n`)
}

/** The entries of `baseline` that `gaps` still has: what pruning keeps. Never adds one. */
export function shrinkBaseline(baseline, gaps) {
  const kept = new Map()
  for (const [namespace, keys] of baseline) {
    const still = [...keys].filter(key => gaps.get(namespace)?.has(key))
    if (still.length) kept.set(namespace, new Set(still))
  }
  return kept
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

/** A store abroad's English (infra/shared/i18n/src/messages.ts withOverlay): only the keys that read differently outside
 *  India, one file per namespace. */
export const OVERLAY = `${MESSAGES}/${SOURCE_LOCALE}/intl`

export function overlayPath(namespace) {
  return `${OVERLAY}/${namespace}.json`
}

export function overlayNamespaces(root) {
  const dir = path.join(root, OVERLAY)
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort()
}

export function readOverlay(root, namespace) {
  const file = path.join(root, overlayPath(namespace))
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
}

/** `english` with the overlay's texts over it, only for keys English has. */
export function withOverlay(english, overlay) {
  if (!overlay || !english) return english
  const out = { ...english }
  for (const [key, value] of Object.entries(overlay)) {
    const current = english[key]
    if (current && typeof current === 'object' && value && typeof value === 'object') out[key] = withOverlay(current, value)
    else if (typeof current === 'string' && typeof value === 'string' && value) out[key] = value
  }
  return out
}

/** A language translated from India's English: its Intl tag (config.ts) is in India. */
export const fromIndia = locale => Boolean(locale.intl) && new Intl.Locale(locale.intl).region === 'IN'

// What only India has: its taxes and codes, payment and courier brands, numbers and money. Abbreviations match in
// capitals only; "cash on delivery" and a bare "PIN" are fine abroad.
const TERMS = [
  ...['GST', 'GSTIN', 'GSTR', 'CGST', 'SGST', 'IGST', 'HSN', 'SAC', 'MRP', 'UPI', 'COD', 'IFSC', 'NEFT', 'IMPS', 'RTGS', 'PAN', 'TDS', 'TCS', 'IST', 'IRN', 'INR', 'UTR']
    .map(term => [term, new RegExp(`\\b${term}\\b`)]),
  ...['Razorpay', 'Delhivery', 'Shiprocket', 'Flipkart', 'Meesho', 'Myntra', 'AJIO', 'PhonePe', 'Paytm', 'GPay', 'BHIM', 'Aadhaar', 'Udyam', 'e-way', 'lakh', 'crore', 'India', 'Indian']
    .map(term => [term, new RegExp(`\\b${term}s?\\b`, 'i')]),
  ['pincode', /\bpin ?codes?\b/i],
  ['₹', /₹/],
  ['Rs.', /\bRs\./],
  ['+91', /\+91\b/],
]
export const INDIAN_TERMS = TERMS.map(([term]) => term)

/** The Indian terms a message names, leaving out placeholder and tag names. */
export function indianTermsIn(text) {
  const words = text.replace(/\{\s*[\w-]+\s*(?=[,}])/g, '{').replace(/<\/?[\w-]+\s*\/?>/g, ' ')
  return TERMS.filter(([, re]) => re.test(words)).map(([term]) => term)
}
