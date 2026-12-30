import { createHash } from 'crypto'
import { EBAY_HS_ASPECT, EBAY_LIMITS, EBAY_MAX_VARIATIONS, EBAY_MAX_VARIES_BY, EBAY_ORIGIN_ASPECT, EBAY_SKU_PER_SITE, type EbaySite } from './config'
import { EbayError, ebaySentence, type EbayClient, type EbayRowError } from './client'
import type { EbayAspect } from './catalog'

// A product on eBay through the Inventory API: one inventory item per option, one offer per option and
// site, a group for options, then publish. Everything eBay would refuse for a reason we can see (no
// picture, too many options, a required detail missing) is said before anything is sent. Our SKU and
// eBay's are kept side by side because eBay takes letters and digits only, up to 50.

type Obj = Record<string, any>
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [])
const short = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 8).toUpperCase()

/** eBay's SKU for one of ours on a site: letters and digits only, up to 50, unique among `taken`. */
export function ebaySkuFor(ourSku: string, siteId: string, taken: Set<string> = new Set()): string {
  const suffix = EBAY_SKU_PER_SITE ? siteId.replace(/^EBAY_/, '').replace(/[^A-Z0-9]/gi, '') : ''
  let base = ourSku.replace(/[^A-Za-z0-9]/g, '')
  if (!base) base = `P${short(ourSku)}`
  const room = EBAY_LIMITS.sku - suffix.length
  if (base.length > room) base = base.slice(0, room - 8) + short(ourSku)
  let sku = `${base}${suffix}`
  if (taken.has(sku)) sku = `${base.slice(0, room - 8)}${short(`${ourSku}:${siteId}`)}${suffix}`
  taken.add(sku)
  return sku
}

/** The group key for a product on a site, in eBay's alphabet. */
export const ebayGroupKey = (productId: string, siteId: string) => ebaySkuFor(`G${productId}`, siteId)

export interface EbayOptionInput {
  ourSku: string
  /** What this option is, e.g. {Color: 'Blue', Size: 'L'}; empty for a product without options. */
  aspects: Record<string, string>
  quantity: number
  price: { value: number; currency: string }
  imageUrls?: string[]
}

export interface EbayProductInput {
  productId: string
  title: string
  description: string
  brand?: string | null
  mpn?: string | null
  imageUrls: string[]
  /** The product's own details by our attribute key or eBay name. */
  details: Record<string, string | string[] | null | undefined>
  hsCode?: string | null
  originCountry?: string | null
  weightKg?: number | null
  dimsCm?: { length: number; width: number; height: number } | null
  options: EbayOptionInput[]
}

export interface EbaySiteSetup {
  site: EbaySite
  categoryId: string
  /** Inventory API condition name (NEW, USED_EXCELLENT, …). */
  condition: string
  policies: { payment: string; return: string; fulfillment: string }
  locationKey: string
  aspects: EbayAspect[]
  /** eBay detail name → our attribute key (the field map). */
  fieldMap?: Record<string, string>
  /** Values staff typed for details the product lacks. */
  answers?: Record<string, string[]>
  /** EU and Northern Ireland (GPSR). */
  regulatory?: { manufacturer?: Obj; responsiblePersons?: Obj[]; productSafety?: Obj } | null
}

export interface SkuRow {
  ourSku: string
  site: string
  ebaySku: string
  offerId?: string | null
}

const list = (v: string | string[] | null | undefined): string[] => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]).map(s => String(s).trim()).filter(Boolean)

/** The details eBay gets: the product's own first (by field map, then by eBay's name), then staff's answers. */
export function resolveAspects(p: EbayProductInput, s: EbaySiteSetup): { aspects: Record<string, string[]>; missing: string[]; problems: string[] } {
  const variesBy = new Set(p.options.flatMap(o => Object.keys(o.aspects)))
  const out: Record<string, string[]> = {}
  const lower = new Map(Object.entries(p.details).map(([k, v]) => [k.toLowerCase(), v]))
  const fromProduct = (name: string) => {
    const mapped = s.fieldMap?.[name]
    return list(mapped ? p.details[mapped] : undefined).length ? list(p.details[mapped!]) : list(lower.get(name.toLowerCase()))
  }
  for (const a of s.aspects) {
    if (variesBy.has(a.name)) continue
    const values = fromProduct(a.name)
    const v = values.length ? values : list(s.answers?.[a.name])
    if (v.length) out[a.name] = a.multiple ? v : v.slice(0, 1)
  }
  if (p.brand && !out.Brand) out.Brand = [p.brand]
  if (p.mpn && !out.MPN) out.MPN = [p.mpn]
  if (p.originCountry && !out[EBAY_ORIGIN_ASPECT]) out[EBAY_ORIGIN_ASPECT] = [p.originCountry]
  if (p.hsCode && !out[EBAY_HS_ASPECT]) out[EBAY_HS_ASPECT] = [p.hsCode]
  for (const [k, v] of Object.entries(s.answers ?? {})) if (!out[k] && !variesBy.has(k) && list(v).length) out[k] = list(v)

  const missing = s.aspects.filter(a => a.required && !variesBy.has(a.name) && !out[a.name]?.length).map(a => a.name)
  const problems: string[] = []
  for (const a of s.aspects) {
    const vals = out[a.name] ?? []
    if (a.selectionOnly && a.values.length) {
      const bad = vals.filter(v => !a.values.includes(v))
      if (bad.length) problems.push(`${a.name}: eBay takes only its own values here (for example ${a.values.slice(0, 3).join(', ')}), not "${bad[0]}".`)
    }
    const limit = Math.min(a.maxLength ?? EBAY_LIMITS.aspectValue, EBAY_LIMITS.aspectValue)
    if (vals.some(v => v.length > limit)) problems.push(`${a.name}: a value is longer than eBay allows (${limit} characters).`)
  }
  for (const k of Object.keys(out)) if (k.length > EBAY_LIMITS.aspectName) problems.push(`The detail name "${k.slice(0, 50)}" is longer than eBay allows (${EBAY_LIMITS.aspectName}).`)
  return { aspects: out, missing, problems }
}

export interface ListingCheck {
  /** Reasons not to send at all. */
  blocking: string[]
  /** What changes on the way (a title cut to 80, an http picture left out). */
  notes: string[]
  aspects: Record<string, string[]>
}

const httpsOnly = (urls: string[] | undefined) => (urls ?? []).filter(u => /^https:\/\//i.test(u))

/** Everything eBay would refuse that we can see, said before anything is sent. */
export function checkListing(p: EbayProductInput, s: EbaySiteSetup): ListingCheck {
  const blocking: string[] = []
  const notes: string[] = []
  const pics = httpsOnly(p.imageUrls)
  if (!pics.length && !p.options.some(o => httpsOnly(o.imageUrls).length)) blocking.push('eBay needs at least one picture at an https address. Add a picture to the product.')
  if (p.imageUrls.length > pics.length) notes.push('Pictures that are not at https addresses are left out.')
  if (pics.length > EBAY_LIMITS.picturesPerListing) notes.push(`eBay shows at most ${EBAY_LIMITS.picturesPerListing} pictures; the first ${EBAY_LIMITS.picturesPerListing} are sent.`)
  if (!p.options.length) blocking.push('The product has no SKU to list.')
  if (p.options.length > EBAY_MAX_VARIATIONS) blocking.push(`eBay takes at most ${EBAY_MAX_VARIATIONS} options in one listing; this product has ${p.options.length}.`)
  const dims = new Set(p.options.flatMap(o => Object.keys(o.aspects)))
  if (dims.size > EBAY_MAX_VARIES_BY) blocking.push(`eBay lets options differ in at most ${EBAY_MAX_VARIES_BY} ways; this product differs in ${dims.size} (${[...dims].join(', ')}).`)
  if (p.options.length > 1) {
    const seen = new Set<string>()
    for (const o of p.options) {
      const k = [...dims].map(d => o.aspects[d] ?? '').join('|')
      if ([...dims].some(d => !o.aspects[d])) blocking.push(`Option ${o.ourSku} lacks a value for ${[...dims].filter(d => !o.aspects[d]).join(', ')}.`)
      else if (seen.has(k)) blocking.push(`Two options are the same for eBay (${k.replace(/\|/g, ', ')}). Make each option differ.`)
      seen.add(k)
    }
  }
  if (p.title.trim().length > EBAY_LIMITS.title) notes.push(`The title is cut to ${EBAY_LIMITS.title} characters for eBay.`)
  if (!p.title.trim()) blocking.push('The product needs a title.')
  if (p.description.length > EBAY_LIMITS.description) notes.push(`The description is cut to ${EBAY_LIMITS.description} characters for eBay.`)
  if (!p.description.trim()) blocking.push('eBay needs a description. Write one for the product.')
  if (!s.categoryId) blocking.push(`Choose the eBay category on ${s.site.name}.`)
  if (!s.condition) blocking.push('Choose the condition (new, used, …).')
  if (!s.policies.payment || !s.policies.return || !s.policies.fulfillment) blocking.push(`Pick the shipping, return and payment policies for ${s.site.name} in the eBay settings.`)
  if (!s.locationKey) blocking.push('Save the place your goods lie in the eBay settings.')
  if (s.site.gpsr && !s.regulatory?.manufacturer) blocking.push(`Sales on ${s.site.name} need the manufacturer and a responsible person in the EU. Fill them in for this product.`)
  for (const o of p.options) {
    if (!(o.price.value > 0)) blocking.push(`Option ${o.ourSku} has no price on ${s.site.name}.`)
    if (o.price.currency !== s.site.currency) blocking.push(`Option ${o.ourSku} is priced in ${o.price.currency}; ${s.site.name} sells in ${s.site.currency}.`)
  }
  const r = resolveAspects(p, s)
  if (r.missing.length) blocking.push(`eBay needs these details for the category: ${r.missing.join(', ')}. Fill them in.`)
  blocking.push(...r.problems)
  return { blocking, notes, aspects: r.aspects }
}

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s)
const money = (v: number, currency: string) => ({ value: v.toFixed(2), currency })

export function inventoryItemBody(p: EbayProductInput, o: EbayOptionInput, s: EbaySiteSetup, aspects: Record<string, string[]>): Obj {
  const own = httpsOnly(o.imageUrls).slice(0, EBAY_LIMITS.picturesPerOption)
  const pics = own.length ? own : httpsOnly(p.imageUrls).slice(0, EBAY_LIMITS.picturesPerListing)
  const optionAspects = Object.fromEntries(Object.entries(o.aspects).map(([k, v]) => [k, [v]]))
  const body: Obj = {
    availability: { shipToLocationAvailability: { quantity: Math.max(0, Math.floor(o.quantity)) } },
    condition: s.condition,
    product: {
      title: cut([p.title.trim(), ...Object.values(o.aspects)].join(' '), EBAY_LIMITS.title),
      description: cut(p.description, EBAY_LIMITS.description),
      aspects: { ...aspects, ...optionAspects },
      imageUrls: pics,
      ...(p.brand ? { brand: p.brand } : {}),
      ...(p.mpn ? { mpn: p.mpn } : {}),
    },
  }
  if (p.weightKg && p.weightKg > 0) {
    body.packageWeightAndSize = { weight: { value: p.weightKg, unit: 'KILOGRAM' } }
    if (p.dimsCm) body.packageWeightAndSize.dimensions = { ...p.dimsCm, unit: 'CENTIMETER' }
  }
  return body
}

export function offerBody(o: EbayOptionInput, s: EbaySiteSetup, ebaySku: string): Obj {
  const body: Obj = {
    sku: ebaySku,
    marketplaceId: s.site.id,
    format: 'FIXED_PRICE',
    listingDuration: 'GTC',
    categoryId: s.categoryId,
    availableQuantity: Math.max(0, Math.floor(o.quantity)),
    merchantLocationKey: s.locationKey,
    pricingSummary: { price: money(o.price.value, o.price.currency) },
    listingPolicies: { paymentPolicyId: s.policies.payment, returnPolicyId: s.policies.return, fulfillmentPolicyId: s.policies.fulfillment },
  }
  if (s.regulatory) body.regulatory = s.regulatory
  return body
}

export function groupBody(p: EbayProductInput, s: EbaySiteSetup, aspects: Record<string, string[]>, skus: string[]): Obj {
  const dims = [...new Set(p.options.flatMap(o => Object.keys(o.aspects)))]
  const imageDim = dims.find(d => /colou?r|farbe|couleur|colore/i.test(d))
  return {
    title: cut(p.title.trim(), EBAY_LIMITS.title),
    description: cut(p.description, EBAY_LIMITS.description),
    imageUrls: httpsOnly(p.imageUrls).slice(0, EBAY_LIMITS.picturesPerListing),
    aspects,
    variantSKUs: skus,
    variesBy: {
      ...(imageDim ? { aspectsImageVariesBy: [imageDim] } : {}),
      specifications: dims.map(d => ({ name: d, values: [...new Set(p.options.map(o => o.aspects[d]).filter(Boolean))] })),
    },
  }
}

export interface PublishResult {
  listingId: string | null
  rows: SkuRow[]
  /** eBay's warnings in words: options it left out silently show here. */
  warnings: string[]
}

function rowErrors(r: Obj): EbayRowError[] {
  return arr(r.errors).map(e => ({ code: Number.isFinite(Number(e.errorId)) ? Number(e.errorId) : null, message: String(e.longMessage || e.message || '') }))
}

function rowWarnings(r: Obj): string[] {
  return arr(r.warnings).map(w => ebaySentence({ code: Number(w.errorId) || null, message: String(w.longMessage || w.message || '') }))
}

/** Sends one product to one site and publishes it. `known` are the rows the SKU table already holds. */
/** The offer eBay already holds for this SKU on this site, after "already exists". */
async function existingOffer(client: EbayClient, ebaySku: string, site: string): Promise<string | null> {
  const r = await client.json({ api: 'inventory', path: '/sell/inventory/v1/offer', query: { sku: ebaySku, marketplace_id: site } }).catch(() => null)
  const o = arr(r?.offers).find(x => String(x.marketplaceId ?? site) === site)
  return o?.offerId ? String(o.offerId) : null
}

const alreadyExists = (errs: EbayRowError[]) => errs.some(e => /already exists/i.test(e.message))

export async function publishListing(client: EbayClient, p: EbayProductInput, s: EbaySiteSetup, known: SkuRow[] = [], onOffer?: (row: SkuRow) => Promise<void>): Promise<PublishResult> {
  const check = checkListing(p, s)
  if (check.blocking.length) throw new EbayError(check.blocking.join(' '), 0)
  const lang = s.site.language
  const taken = new Set(known.map(r => r.ebaySku))
  const rows: SkuRow[] = p.options.map(o => {
    const had = known.find(r => r.ourSku === o.ourSku && r.site === s.site.id)
    return had ?? { ourSku: o.ourSku, site: s.site.id, ebaySku: ebaySkuFor(o.ourSku, s.site.id, taken), offerId: null }
  })
  const bySku = new Map(rows.map((r, i) => [r.ebaySku, { row: r, option: p.options[i] }]))
  const warnings: string[] = [...check.notes]

  // Items, 25 at a time. PUT replaces everything, so each carries all its fields.
  for (let i = 0; i < rows.length; i += EBAY_LIMITS.bulk) {
    const part = rows.slice(i, i + EBAY_LIMITS.bulk)
    const res = await client.raw({
      api: 'inventory',
      path: '/sell/inventory/v1/bulk_create_or_replace_inventory_item',
      method: 'POST',
      language: lang,
      body: { requests: part.map(r => ({ sku: r.ebaySku, locale: lang.replace('-', '_'), ...inventoryItemBody(p, bySku.get(r.ebaySku)!.option, s, check.aspects) })) },
    })
    const failed = arr(res.body?.responses).filter(x => Number(x.statusCode) >= 300)
    if (failed.length) throw new EbayError(failed.flatMap(rowErrors).map(ebaySentence).filter((v, j, a) => a.indexOf(v) === j).join(' ') || 'eBay refused the items.', res.status)
    for (const x of arr(res.body?.responses)) warnings.push(...rowWarnings(x))
  }

  // Offers: existing ones are replaced whole, new ones made in bulk.
  for (const r of rows.filter(r => r.offerId)) {
    try {
      await client.json({ api: 'inventory', path: `/sell/inventory/v1/offer/${encodeURIComponent(r.offerId!)}`, method: 'PUT', language: lang, body: offerBody(bySku.get(r.ebaySku)!.option, s, r.ebaySku) })
    } catch (e) {
      // Gone at eBay (25713): forgotten here and made anew below.
      if (!(e instanceof EbayError) || !e.codes.includes(25713)) throw e
      r.offerId = null
    }
  }
  const fresh = rows.filter(r => !r.offerId)
  for (let i = 0; i < fresh.length; i += EBAY_LIMITS.bulk) {
    const part = fresh.slice(i, i + EBAY_LIMITS.bulk)
    const res = await client.raw({ api: 'inventory', path: '/sell/inventory/v1/bulk_create_offer', method: 'POST', language: lang, body: { requests: part.map(r => offerBody(bySku.get(r.ebaySku)!.option, s, r.ebaySku)) } })
    for (const x of arr(res.body?.responses)) {
      const row = bySku.get(String(x.sku))?.row
      let offerId = x.offerId ? String(x.offerId) : null
      if ((Number(x.statusCode) >= 300 || !offerId) && row && alreadyExists(rowErrors(x))) offerId = await existingOffer(client, row.ebaySku, s.site.id)
      else if (Number(x.statusCode) >= 300) offerId = null
      if (!offerId) throw new EbayError(rowErrors(x).map(ebaySentence).join(' ') || `eBay made no offer for ${row?.ourSku ?? x.sku}.`, res.status)
      if (row) {
        row.offerId = offerId
        // Kept at once, before publishing: eBay holds one offer per SKU and site.
        if (onOffer) await onOffer(row)
      }
      warnings.push(...rowWarnings(x))
    }
  }

  let listingId: string | null = null
  if (p.options.length > 1 || Object.keys(p.options[0]?.aspects ?? {}).length) {
    const key = ebayGroupKey(p.productId, s.site.id)
    await client.json({ api: 'inventory', path: `/sell/inventory/v1/inventory_item_group/${encodeURIComponent(key)}`, method: 'PUT', language: lang, body: groupBody(p, s, check.aspects, rows.map(r => r.ebaySku)) })
    const pub = await client.json({ api: 'inventory', path: '/sell/inventory/v1/offer/publish_by_inventory_item_group', method: 'POST', body: { inventoryItemGroupKey: key, marketplaceId: s.site.id } })
    listingId = pub?.listingId ? String(pub.listingId) : null
    warnings.push(...rowWarnings(pub ?? {}))
  } else {
    const pub = await client.json({ api: 'inventory', path: `/sell/inventory/v1/offer/${encodeURIComponent(rows[0].offerId!)}/publish`, method: 'POST' })
    listingId = pub?.listingId ? String(pub.listingId) : null
    warnings.push(...rowWarnings(pub ?? {}))
  }
  return { listingId, rows, warnings: [...new Set(warnings)] }
}

/** Takes a product off eBay; the offers stay and can be published again (under a new listing id). */
export async function withdrawListing(client: EbayClient, productId: string, rows: SkuRow[], site: string): Promise<void> {
  if (rows.length > 1) {
    await client.json({ api: 'inventory', path: '/sell/inventory/v1/offer/withdraw_by_inventory_item_group', method: 'POST', body: { inventoryItemGroupKey: ebayGroupKey(productId, site), marketplaceId: site } })
    return
  }
  if (rows[0]?.offerId) await client.json({ api: 'inventory', path: `/sell/inventory/v1/offer/${encodeURIComponent(rows[0].offerId)}/withdraw`, method: 'POST' })
}
