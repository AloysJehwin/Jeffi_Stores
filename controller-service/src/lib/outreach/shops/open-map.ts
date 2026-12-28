import { CONTACT_RULES, wayFor } from './contact-rules'
import { SHOP_TRADES, SHOPS_PER_SEARCH, tradeOf, type LeftOut, type MapShop, type ShopTrade } from './model'
import { shopLanguage, type ShopRegion } from './regions'
import { ownWebsite } from '../places/model'
import { normalizePhone } from '../phone'

// Shops from OpenStreetMap, read through its public query server (Overpass). Free, no key; the data is under the ODbL:
// it may be kept and used with the credit MAP_CREDIT. Editors' names come with the answer and are never read.

const ENDPOINT = 'https://overpass-api.de/api/interpreter'
const SERVER_SECONDS = 60
const TIMEOUT_MS = 80_000

export class ShopMapError extends Error {
  constructor(public code: 'busy' | 'slow' | 'unreachable' | 'area' | 'failed', public status = 502) {
    super(`The open map did not answer the search (${code})`)
    this.name = 'ShopMapError'
  }
}

export interface MapElement {
  type: string
  id: number
  lat?: number
  lon?: number
  center?: { lat: number; lon: number }
  timestamp?: string
  tags?: Record<string, string>
}

const PHONE_TAGS = ['contact:mobile', 'mobile', 'phone', 'contact:phone']
const MAIL_TAGS = ['email', 'contact:email']
const contactTags = (country: string) => (CONTACT_RULES[country]?.ways.includes('call') ? PHONE_TAGS : MAIL_TAGS)

/** The shops of these trades in the state that carry the contact its country allows, and the state's towns. */
export function shopQuery(region: ShopRegion, trades: readonly ShopTrade[], limit = SHOPS_PER_SEARCH): string {
  const values = trades.flatMap(t => [...SHOP_TRADES[t]]).join('|')
  const contact = contactTags(region.code.slice(0, 2)).join('|')
  return [
    `[out:json][timeout:${SERVER_SECONDS}];`,
    `area["ISO3166-2"="${region.code}"]->.a;.a out ids;`,
    `nwr["shop"~"^(${values})$"]["name"][~"^(${contact})$"~"."](area.a);out center meta ${limit};`,
    `node["place"~"^(city|town)$"]["name"](area.a);out;`,
  ].join('')
}

/** Asks the map. `cut`: it had more shops than one search reads. */
export async function askMap(region: ShopRegion, trades: readonly ShopTrade[], limit = SHOPS_PER_SEARCH): Promise<{ elements: MapElement[]; cut: boolean }> {
  const data = shopQuery(region, trades, limit)
  let res: Response
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'shop-search/1.0' },
      body: new URLSearchParams({ data }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    })
  } catch (e) {
    throw (e as Error)?.name === 'TimeoutError' ? new ShopMapError('slow', 504) : new ShopMapError('unreachable', 504)
  }
  if (res.status === 429) throw new ShopMapError('busy', 429)
  if (res.status === 504) throw new ShopMapError('slow', 504)
  if (!res.ok) throw new ShopMapError('failed')
  const body = (await res.json().catch(() => null)) as { elements?: MapElement[]; remark?: string } | null
  if (!Array.isArray(body?.elements)) throw new ShopMapError('failed')
  // Out of time or memory it still answers 200, with a part of the shops and this remark.
  if (/error/i.test(body.remark ?? '')) throw new ShopMapError('slow', 504)
  // A state the map no longer knows by this code would look like a state without shops.
  if (!body.elements.some(e => e.type === 'area')) throw new ShopMapError('area')
  return { elements: body.elements, cut: body.elements.filter(e => e.tags?.shop).length >= limit }
}

const clean = (v: string | undefined, max: number) => {
  const s = (v ?? '').replace(/\s+/g, ' ').trim()
  return s ? s.slice(0, max).trim() : null
}
const parts = (tags: Record<string, string>, names: string[]) => names.flatMap(n => (tags[n] ?? '').split(/[;,|]| \/ /)).map(s => s.trim()).filter(Boolean)

// "080 2345 6789", "+91 824 244 1234": an area code and a landline, which normalizePhone would take for a mobile.
const LANDLINE = /^(?:\+?91[\s-]*)?\(?0?(?:79|80|[678]\d{2,3})\)?[\s-]+[2-6][\d\s-]{5,9}$/
export const mobileOf = (tags: Record<string, string>): string | null => {
  for (const v of parts(tags, PHONE_TAGS)) {
    const mobile = LANDLINE.test(v) ? null : normalizePhone(v)
    if (mobile) return mobile
  }
  return null
}

const MAIL = /^[a-z0-9][a-z0-9._%+-]*@(?:[a-z0-9-]+\.)+[a-z]{2,}$/
export const mailOf = (tags: Record<string, string>): string | null =>
  parts(tags, MAIL_TAGS).map(v => v.replace(/^mailto:/i, '').toLowerCase()).find(v => v.length <= 254 && MAIL.test(v)) ?? null

const link = (v: string, host = ''): string | null => {
  try {
    const url = new URL(/^https?:\/\//i.test(v) ? v : host && !v.includes('.') ? `https://${host}/${v.replace(/^[@/]+/, '')}` : `https://${v}`)
    return url.hostname.includes('.') ? url.href.slice(0, 300) : null
  } catch {
    return null
  }
}

/** Its own site, and its page on a network or directory (also when that one stands under "website"). */
export function sitesOf(tags: Record<string, string>): { website: string | null; social: string | null } {
  const sites = parts(tags, ['website', 'contact:website', 'url']).map(v => link(v)).filter((v): v is string => !!v)
  const pages = [
    ...parts(tags, ['contact:instagram', 'instagram']).map(v => link(v, 'www.instagram.com')),
    ...parts(tags, ['contact:facebook', 'facebook']).map(v => link(v, 'www.facebook.com')),
  ].filter((v): v is string => !!v)
  return { website: sites.find(ownWebsite) ?? null, social: pages[0] ?? sites.find(s => !ownWebsite(s)) ?? null }
}

interface Town { name: string; lat: number; lon: number; city: boolean }
const KM_PER_DEGREE = 111
const TOWN_KM = 30

/** Few entries name their town: then it is the nearest one on the map, a city counting from three times as far. */
export function nearestTown(at: { lat: number; lon: number } | null, towns: Town[]): string | null {
  if (!at) return null
  const east = Math.cos((at.lat * Math.PI) / 180)
  let best: string | null = null
  let score = TOWN_KM
  for (const t of towns) {
    const km = KM_PER_DEGREE * Math.hypot(t.lat - at.lat, (t.lon - at.lon) * east)
    const s = t.city ? km / 3 : km
    if (s < score) [best, score] = [t.name, s]
  }
  return best
}

const cityOf = (v: string | undefined) => {
  const s = clean(v?.split(/[,;]/)[0], 60)
  return s && !/\d/.test(s) ? s : null
}
const addressOf = (t: Record<string, string>) =>
  clean(t['addr:full'], 200) ??
  clean([[t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '), t['addr:suburb'], t['addr:postcode']].filter(Boolean).join(', '), 200)

const isBrand = (t: Record<string, string>) => !!(t.brand || t['brand:wikidata'] || t['operator:wikidata'])
// \p{M}: without the vowel signs of Indian scripts ராஜா and ரோஜா would be one name.
const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
const nameKey = (s: string) => words(s).join('')
/** "The Raymond Shop": raymond, raymond shop. */
const startsOf = (name: string): string[] => {
  const w = words(name).filter((v, i) => i > 0 || v !== 'the')
  return w.map((_, i) => w.slice(0, i + 1).join(' '))
}
// Repairs, salons, hire, a tea stall, fresh meat: tagged like the shops of the trade, but nothing a store can send.
const CANT_SEND = /\b(?:repair(?:s|ing)?|servic(?:es?|ing)|salons?|saloon|parlou?rs?|spa|tattoos?|piercing|hire|rentals?|op shop|ration shop|(?:tea|coffee|chai) (?:stall|point|corner)|(?:net|internet|cyber|gaming) cafe|chicken|mutton|veg(?:etables?)? (?:&|and) fruits?|fruits? (?:&|and) veg(?:etables?)?)\b/i
/** The same name, number or mail on this many shops: a chain, or the one who put them on the map. */
const CHAIN = 3

/** The map's answer as shops we may contact, and why the others are left out. */
export function readShops(elements: MapElement[], region: ShopRegion, o: { withoutWebsite: boolean }): { found: number; shops: MapShop[]; left: Omit<LeftOut, 'known'> } {
  const country = region.code.slice(0, 2)
  const towns = elements.flatMap((e): Town[] =>
    e.tags?.place && !e.tags.shop && e.lat != null && e.lon != null ? [{ name: e.tags['name:en'] || e.tags.name, lat: e.lat, lon: e.lon, city: e.tags.place === 'city' }] : []
  )
  const left = { chain: 0, unfit: 0, website: 0, noWay: 0, repeat: 0 }
  const read = elements.flatMap(e => {
    const tags = e.tags
    const trade = tradeOf(tags?.shop)
    const name = clean(tags?.name, 120)
    if (!tags || !trade || !name) return []
    // Only the contact the country's rules allow is taken over.
    const calls = CONTACT_RULES[country]?.ways.includes('call')
    return [{ e, tags, trade, name, phone: calls ? mobileOf(tags) : null, email: calls ? null : mailOf(tags) }]
  })
  const seen = new Map<string, number>()
  const keys = (r: { name: string; phone: string | null; email: string | null }) => [`n:${nameKey(r.name)}`, r.phone, r.email].filter((k): k is string => !!k && k !== 'n:')
  for (const r of read) for (const k of keys(r)) seen.set(k, (seen.get(k) ?? 0) + 1)

  // The map tags a brand on some of its shops only: a name of the same trade that starts with it is one more of them.
  const brands = new Set(read.filter(r => isBrand(r.tags)).map(r => `${r.trade} ${startsOf(r.tags.brand || r.name).at(-1)}`))
  const chain = (r: (typeof read)[number]) =>
    isBrand(r.tags) || keys(r).some(k => (seen.get(k) ?? 0) >= CHAIN) || startsOf(r.name).some(s => brands.has(`${r.trade} ${s}`))

  const taken = new Set<string>()
  const leave = (why: keyof typeof left): MapShop[] => {
    left[why]++
    return []
  }
  const shops = read.flatMap((r): MapShop[] => {
    const { e, tags, trade, name, phone, email } = r
    if (chain(r)) return leave('chain')
    if (CANT_SEND.test(name)) return leave('unfit')
    const way = wayFor(country, { phone, email })
    if (!way) return leave('noWay')
    const { website, social } = sitesOf(tags)
    if (o.withoutWebsite && website) return leave('website')
    const contact = (phone ?? email) as string
    if (taken.has(contact)) return leave('repeat')
    taken.add(contact)
    const at = e.lat != null && e.lon != null ? { lat: e.lat, lon: e.lon } : e.center ?? null
    return [{
      ref: `${e.type}/${e.id}`, name, trade, city: cityOf(tags['addr:city']) ?? nearestTown(at, towns), address: addressOf(tags),
      language: shopLanguage(name, region), phone, email, website, social, hours: clean(tags.opening_hours, 255), way, listedAt: e.timestamp ?? null,
    }]
  })
  return { found: read.length, shops, left }
}
