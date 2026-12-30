import { ATTRIBUTE_BY_KEY } from './attributes'
import { gtinType, validGtin } from './gtin'
import { KINDS, kindFromCategories, requiredKeys } from './kinds'
import { PROFILES } from './profiles'
import type { CanonicalFamily, CanonicalUnit, ChannelPlan, FormPlace, ProductKind, ResolvedRule, StandardChannel, StandardIssue } from './types'

// Everything a channel needs, checked before a push or a template fill. Errors block that unit (or the
// family); warnings are shown and let it through. Pure, so the product form runs it as the store types.

export interface ValidateContext {
  /** Brand approvals: the brand may be listed on this channel. */
  brandAllowed: boolean
  /** Brand approvals: the channel exempted this brand from GTINs. */
  gtinExempt: boolean
}

export const AMAZON_BANNED_TITLE = /[!$?_{}^¬¦]/g
const HSN = /^(\d{4}|\d{6}|\d{8})$/

export const familyKind = (f: CanonicalFamily, rule: Pick<ResolvedRule, 'kind'>): ProductKind => rule.kind ?? kindFromCategories(f.categoryPath)

const wordRepeats = (title: string) => {
  const small = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'for', 'with', 'in', 'on', 'to', 'by', 'x', '-', '&', '|', '/', '·'])
  const n = new Map<string, number>()
  for (const w of title.toLowerCase().split(/\s+/)) if (w && !small.has(w)) n.set(w, (n.get(w) ?? 0) + 1)
  return [...n.entries()].filter(([, c]) => c > 2).map(([w]) => w)
}

const unitPlace = (u: CanonicalUnit): FormPlace => (u.level === 'sub_variant' ? 'subvariants' : u.level === 'variant' ? 'variants' : 'pricing')

export function validateFamily(f: CanonicalFamily, channel: StandardChannel, rule: ResolvedRule, plan: ChannelPlan, ctx: ValidateContext): StandardIssue[] {
  const p = PROFILES[channel]
  const label = p.label
  const out: StandardIssue[] = []
  const add = (i: Omit<StandardIssue, 'channel'>) => out.push({ channel, ...i })
  const err = (field: string, code: string, message: string, place: FormPlace, unitKey?: string) => add({ field, code, message, place, unitKey, severity: 'error' })
  const warn = (field: string, code: string, message: string, place: FormPlace, unitKey?: string) => add({ field, code, message, place, unitKey, severity: 'warning' })
  if (plan.mode === 'exclude') return out
  if (f.isDigital) {
    err('is_digital', 'digital', `${label} doesn't take digital products.`, 'basics')
    return out
  }

  // Brand and category
  if (!ctx.brandAllowed) err('brand', 'brand_not_approved', `This brand isn't approved for ${label}. Approve it on the Brand approvals tab first.`, 'brand')
  if (!f.brand) (channel === 'amazon' || channel === 'flipkart' ? err : warn)('brand', 'brand_missing', `${label} needs a brand. Unbranded goods use the brand "Generic".`, 'basics')
  if (!f.categoryId) err('category_id', 'category_missing', 'Pick a category: it decides what each channel asks for.', 'basics')
  const kind = familyKind(f, rule)
  if ((channel === 'myntra' || channel === 'ajio') && !['apparel', 'footwear', 'general'].includes(kind))
    warn('channel_category', 'category_fit', `${label} lists fashion, beauty and home goods. Check it has a category for ${KINDS[kind].label.toLowerCase()} before sending these.`, 'category')
  if (channel === 'amazon' && !rule.channelCategory) warn('channel_category', 'product_type_default', 'No Amazon product type is set for this category; one is picked from the category name. Set it on the Conversions tab.', 'category')

  // Text
  if (!f.description) warn('description', 'description_missing', `${label} shows a description; this product has none.`, 'basics')
  else if (f.description.length > p.descriptionMax) warn('description', 'description_long', `${label} takes ${p.descriptionMax} characters of description; the rest is cut.`, 'basics')

  // Tax and compliance
  if (!f.hsn) err('hsn_code', 'hsn_missing', 'Every channel needs the HSN code.', 'pricing')
  else if (!HSN.test(f.hsn)) err('hsn_code', 'hsn_invalid', 'The HSN code must be 4, 6 or 8 digits.', 'pricing')
  if (f.gstRate == null) (channel === 'flipkart' ? err : warn)('gst_percentage', 'gst_missing', 'Set the GST rate: Flipkart needs it as a tax code.', 'pricing')
  if (!f.countryOfOrigin) err('country_of_origin', 'origin_missing', 'Country of origin is required by law on every channel.', 'details')
  else if (!/^[A-Z]{2}$/.test(f.countryOfOrigin)) err('country_of_origin', 'origin_invalid', 'Country of origin must be a two-letter country code (IN, CN, DE).', 'details')
  if (!f.manufacturer.name || !f.manufacturer.address) err('manufacturer', 'manufacturer_missing', "The manufacturer's name and address are required by law. Fill them here or on the brand.", 'details')
  const packerNeeded = channel !== 'ajio'
  if (packerNeeded && (!f.packer.name || !f.packer.address)) {
    const severe = channel === 'amazon' || channel === 'myntra'
    ;(severe ? err : warn)('packer', 'packer_missing', `${label} asks who packed it. If you pack it, use your business address.`, 'details')
  }
  if (f.countryOfOrigin && f.countryOfOrigin !== 'IN' && (!f.importer.name || !f.importer.address))
    err('importer', 'importer_missing', 'Imported goods need the importer\'s name and address.', 'details')
  if (f.netQuantity == null) warn('net_quantity', 'net_quantity_missing', 'Net quantity (pieces, grams…) is a Legal Metrology declaration; one piece is assumed.', 'details')

  // Attributes the product kind needs on this channel
  for (const key of requiredKeys(kind, channel, f.attributes)) {
    if (f.attributes[key]) continue
    const def = ATTRIBUTE_BY_KEY[key]
    err(key, 'attribute_missing', `${label} needs "${def?.label ?? key}" for ${KINDS[kind].label.toLowerCase()}. ${def?.help ?? ''}`.trim(), def?.column ? 'details' : 'channels')
  }

  // Images
  const famImgs = f.images.length
  const anyImgs = famImgs + f.units.reduce((n, u) => n + u.images.length, 0)
  if (!anyImgs) err('images', 'images_missing', `${label} needs at least one photo.`, 'media')
  else if (famImgs && famImgs < p.images.min) warn('images', 'images_few', `${label} wants at least ${p.images.min} photos; this product has ${famImgs}.`, 'media')
  const small = f.images.filter(i => {
    if (i.width == null || i.height == null) return false
    const long = Math.max(i.width, i.height)
    const short = Math.min(i.width, i.height)
    return (p.images.minLongest != null && long < p.images.minLongest) || (p.images.minShortest != null && short < p.images.minShortest)
  })
  if (small.length) {
    const need = [p.images.minShortest && `${p.images.minShortest} px on the short side`, p.images.minLongest && `${p.images.minLongest} px on the long side`].filter(Boolean).join(' and ')
    const first = f.images[0]
    const firstSmall = !!first && small.includes(first)
    ;(firstSmall && channel !== 'flipkart' ? err : warn)('images', 'images_small', `${small.length} photo${small.length === 1 ? ' is' : 's are'} smaller than ${label} takes (${need}).`, 'media')
  }

  // Units
  const exemptOk = rule.gtin === 'exempt_brands' && ctx.gtinExempt
  const seenGtin = new Map<string, string>()
  for (const x of f.strayGtins ?? [])
    warn('gtin', 'gtin_wrong_level', x.level === 'product'
      ? `The barcode ${x.gtin} is on the product, which sells as ${x.children} units, so it isn't sent. Move it to the variant or sub-variant it belongs to.`
      : `The barcode ${x.gtin} is on a variant with ${x.children} sub-variants, so it isn't sent. Move it to the sub-variant it belongs to.`, x.level === 'product' ? 'pricing' : 'variants')
  for (const g of plan.groups) {
    const combos = new Set<string>()
    for (const pu of g.units) {
      const u = pu.unit
      const k = u.key
      const place = unitPlace(u)
      if (!u.sku) err('sku', 'sku_missing', 'This unit has no SKU.', place, k)
      if (u.price == null || u.price <= 0) err('price', 'price_missing', 'This unit has no selling price.', place, k)
      if (u.mrp == null || u.mrp <= 0) err('mrp', 'mrp_missing', 'MRP is required on every channel.', place, k)
      else if (u.price != null && u.mrp < u.price) err('mrp', 'mrp_below_price', 'MRP is lower than the selling price.', place, k)
      if (p.wholeRupees && ((u.price != null && !Number.isInteger(u.price)) || (u.mrp != null && !Number.isInteger(u.mrp))))
        warn('price', 'whole_rupees', `${label} takes whole rupees; prices are rounded.`, place, k)
      if (u.gtin) {
        if (!validGtin(u.gtin)) err('gtin', 'gtin_invalid', `The barcode ${u.gtin} is not a valid GTIN (its check digit is wrong or its length isn't 8, 12, 13 or 14).`, place, k)
        else if (p.gtin === 'ean13' && gtinType(u.gtin) !== 'ean') err('gtin', 'gtin_not_ean13', `${label} needs a 13-digit EAN.`, place, k)
        const other = seenGtin.get(u.gtin)
        if (other && other !== k) err('gtin', 'gtin_duplicate', 'Two units share this barcode; each one needs its own.', place, k)
        seenGtin.set(u.gtin, k)
      } else if (p.gtin === 'ean13') err('gtin', 'gtin_missing', `${label} needs a 13-digit EAN on every size.`, place, k)
      else if (p.gtin === 'unless_exempt' && !exemptOk && !u.asin)
        err('gtin', 'gtin_missing', rule.gtin === 'exempt_brands' ? 'Amazon needs a barcode (GTIN). Find it on Amazon from Barcodes on this product, import the brand\'s EAN sheet or scan the pack; if the brand\'s goods carry no barcode, mark it GTIN-exempt on Brand approvals.' : 'Amazon needs a barcode (GTIN).', place, k)
      if (u.weightGrams == null || u.weightGrams <= 0) err('weight_grams', 'weight_missing', 'Package weight is missing.', place, k)
      else if (u.placeholderParcel)
        (rule.placeholderParcel === 'block' ? err : warn)('weight_grams', 'parcel_placeholder', 'Package weight and size are still the 500 g / 10 cm defaults.', place, k)
      if (!g.standalone) {
        if (pu.values.some(v => !v)) err('variant_name', 'axis_value_missing', `This unit has no value for ${g.axes.map(a => a.label).join(' / ')}.`, place, k)
        const combo = pu.values.join('\u0001').toLowerCase()
        if (combos.has(combo)) err('variant_name', 'axis_value_duplicate', `Two units in one ${label} family have the same ${g.axes.map(a => a.label).join(' / ')}: ${pu.values.join(' · ')}.`, place, k)
        combos.add(combo)
      }
      const title = pu.title
      if (title.length > p.titleMax) warn('name', 'title_long', `The ${label} title is ${title.length} characters; it is cut to ${p.titleMax}.`, 'basics', k)
      if (channel === 'amazon') {
        const brandChars = new Set((f.brand ?? '').match(AMAZON_BANNED_TITLE) ?? [])
        const banned = [...new Set(title.match(AMAZON_BANNED_TITLE) ?? [])].filter(c => !brandChars.has(c))
        if (banned.length) warn('name', 'title_chars', `Amazon bans ${banned.join(' ')} in titles; they are removed.`, 'basics', k)
        const reps = wordRepeats(title)
        if (reps.length) warn('name', 'title_repeats', `Amazon allows a word at most twice in a title: ${reps.join(', ')}.`, 'basics', k)
      }
    }
    if (channel === 'ajio' && g.id.length > p.styleCodeMax) err('style_code', 'style_code_long', `AJIO style codes are at most ${p.styleCodeMax} characters.`, 'channels')
  }
  return dedupe(out)
}

function dedupe(list: StandardIssue[]): StandardIssue[] {
  const seen = new Set<string>()
  return list.filter(i => {
    const k = `${i.code}|${i.field}|${i.unitKey ?? ''}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export const blocking = (issues: StandardIssue[]) => issues.filter(i => i.severity === 'error')

/** Units with a blocking issue of their own or on the whole family. */
export function blockedUnits(issues: StandardIssue[]): { family: boolean; units: Set<string> } {
  const errors = blocking(issues)
  return { family: errors.some(i => !i.unitKey), units: new Set(errors.filter(i => i.unitKey).map(i => i.unitKey!)) }
}
