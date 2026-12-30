// Text a video takes from the product itself: the store's own translations and the ecom app list,
// read from the repo so a video never says something the product does not.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')
const cache = new Map()

export function readJson(rel) {
  if (!cache.has(rel)) cache.set(rel, JSON.parse(fs.readFileSync(path.join(REPO, rel), 'utf8')))
  return cache.get(rel)
}

export function pick(obj, dotted) {
  return dotted.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj)
}

export function msg(locale, file, key) {
  return pick(readJson(`infra/shared/i18n/messages/${locale}/${file}`), key)
}

// The languages, in the order infra/shared/i18n/src/config.ts lists them.
export function locales() {
  const src = fs.readFileSync(path.join(REPO, 'infra/shared/i18n/src/config.ts'), 'utf8')
  const out = []
  for (const m of src.matchAll(/^\s+(\w\w): \{ label: '([^']+)', english: '([^']+)'/gm)) out.push({ code: m[1], label: m[2], english: m[3] })
  return out
}

const PHRASES = { buyNow: 'product.buyNow', addToCart: 'product.addToCart' }

const kebab = s => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Za-z])(\d)/g, '$1-$2').toLowerCase()

// The store apps by area, as the ecom site lists them: controller-service/src/app/(ecom)/ecom/apps.ts.
export function appGroups() {
  const src = fs.readFileSync(path.join(REPO, 'controller-service/src/app/(ecom)/ecom/apps.ts'), 'utf8')
  const body = src.slice(src.indexOf('export const APP_GROUPS'), src.indexOf('export type ResolvedApp'))
  const ecom = readJson('infra/shared/i18n/messages/en/controller.ecom.json')
  const groups = []
  for (const block of body.split(/group: '/).slice(1)) {
    const key = block.slice(0, block.indexOf("'"))
    const apps = [...block.matchAll(/slug: '([\w-]+)', icon: '(\w+)'/g)].map(m => {
      const k = m[1].replace(/-(\w)/g, (_, c) => c.toUpperCase())
      return { slug: m[1], icon: kebab(m[2]), name: pick(ecom, `apps.items.${k}.name`) || m[1] }
    })
    groups.push({ key, name: pick(ecom, `apps.groups.${key}`) || key, apps })
  }
  return groups
}

export function resolveI18n(v) {
  if (v.template === 'languages') {
    const key = PHRASES[v.data.phrase || 'buyNow']
    const lines = locales().map(l => ({ ...l, text: msg(l.code, 'business.json', key) }))
    v = { ...v, data: { ...v.data, lines } }
  }
  if (v.template === 'app-wall') v = { ...v, data: { ...v.data, groups: appGroups() } }
  return v
}
