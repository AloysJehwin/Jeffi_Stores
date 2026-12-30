import { labelledValue, packCount, parseMeasure } from './axes'
import { gtinType } from './gtin'
import { titleFor, type CanGroup } from './plan'
import { axisField } from './profiles'
import { AMAZON_BANNED_TITLE } from './validate'
import type { CanonicalFamily, CanonicalUnit, ChannelPlan, Party, PlannedAxis, PlannedGroup, ResolvedRule, StandardImage } from './types'

// Canonical family -> SP-API Listings Items payloads. Every SKU carries the full product facts
// (Amazon replicates them across a family); the parent has no offer, identifier or stock.

export interface AmazonListing {
  sku: string
  productType: string
  requirements: 'LISTING' | 'LISTING_OFFER_ONLY'
  attributes: Record<string, unknown>
}

export interface AmazonContext {
  marketplaceId: string
  productType: string
  /** The product type's variation_theme enum; null when the schema couldn't be read. */
  themes?: string[] | null
  /** Brand approvals: Amazon exempted this brand from GTINs. */
  gtinExempt: boolean
}

const CURRENCY = 'INR'
const LANG = 'en_IN'

// Category names -> product types, used until the store sets one on the Conversions tab.
const CATEGORY_PRODUCT_TYPE: Record<string, string> = {
  bolts: 'BOLTS', bolt: 'BOLTS', screws: 'SCREWS', screw: 'SCREWS', 'machine screws': 'SCREWS', 'self tapping screws': 'SCREWS',
  washers: 'WASHER', washer: 'WASHER', screwdrivers: 'SCREWDRIVER', screwdriver: 'SCREWDRIVER', 'drilling machines': 'DRILL',
  'drilling machine': 'DRILL', drill: 'DRILL', spanners: 'WRENCH', spanner: 'WRENCH', wrenches: 'WRENCH', wrench: 'WRENCH',
  nuts: 'NUTS', nut: 'NUTS', 'spirit levels': 'LEVEL', 'spirit level': 'LEVEL', levels: 'LEVEL',
  'cable lugs': 'ELECTRONIC_COMPONENT_TERMINAL', 'cable lug': 'ELECTRONIC_COMPONENT_TERMINAL', lugs: 'ELECTRONIC_COMPONENT_TERMINAL',
  lug: 'ELECTRONIC_COMPONENT_TERMINAL', terminals: 'ELECTRONIC_COMPONENT_TERMINAL', terminal: 'ELECTRONIC_COMPONENT_TERMINAL',
  'terminal blocks': 'TERMINAL_BLOCK', 'nut spinners': 'SCREWDRIVER', 'nut spinner': 'SCREWDRIVER', 'nut drivers': 'SCREWDRIVER',
  tools: 'HARDWARE_HANDLE', 'hand tools': 'HARDWARE_HANDLE', drills: 'DRILL', 'hammer drills': 'DRILL', 'rotary hammers': 'DRILL',
  'impact drills': 'DRILL', 'angle grinders': 'DISC_GRINDER_TOOL', grinders: 'DISC_GRINDER_TOOL', saws: 'SAW',
  belts: 'MECHANICAL_BELT', 'v belts': 'MECHANICAL_BELT', 'fan belts': 'MECHANICAL_BELT', hardware: 'HARDWARE_HANDLE', fasteners: 'HARDWARE_HANDLE',
}
// Checked against the amazon.in definitions API (2026-12-14). There is no POWER_TOOL type: a power tool
// takes its own (DRILL, DISC_GRINDER_TOOL, SAW…), set on the Conversions tab when the category doesn't say.
// PRODUCT can't be created, so the fallback is a type proven listable.
export const FALLBACK_PRODUCT_TYPE = 'HARDWARE_HANDLE'

/** The Conversions tab's product type, else one read from the category names (nearest first). */
export function amazonProductType(f: Pick<CanonicalFamily, 'categoryPath'>, rule: Pick<ResolvedRule, 'channelCategory'>): string {
  if (rule.channelCategory) return rule.channelCategory.trim().toUpperCase()
  for (const name of [...f.categoryPath].reverse()) {
    const hit = CATEGORY_PRODUCT_TYPE[name.toLowerCase().trim()]
    if (hit) return hit
  }
  return FALLBACK_PRODUCT_TYPE
}

// ── Variation themes ────────────────────────────────────────────────────────

// Spellings of one theme token across product types (JSON schemas and the older _NAME forms).
const TOKEN_SPELLINGS: Record<string, string[]> = {
  SIZE: ['SIZE_NAME', 'SIZE'],
  COLOR: ['COLOR_NAME', 'COLOR'],
  STYLE: ['STYLE_NAME', 'STYLE'],
  PATTERN: ['PATTERN_NAME', 'PATTERN'],
  MATERIAL: ['MATERIAL', 'MATERIAL_TYPE'],
  NUMBER_OF_ITEMS: ['NUMBER_OF_ITEMS', 'ITEM_PACKAGE_QUANTITY'],
  MODEL: ['MODEL_NAME', 'MODEL', 'MODEL_NUMBER'],
}
const SPELLING_TOKEN = new Map(Object.entries(TOKEN_SPELLINGS).flatMap(([t, list]) => list.map(s => [s, t] as const)))
const SPELLING_ATTR: Record<string, string> = {
  SIZE_NAME: 'size', SIZE: 'size', COLOR_NAME: 'color', COLOR: 'color', STYLE_NAME: 'style', STYLE: 'style',
  PATTERN_NAME: 'pattern', PATTERN: 'pattern', MATERIAL: 'material', MATERIAL_TYPE: 'material',
  NUMBER_OF_ITEMS: 'number_of_items', ITEM_PACKAGE_QUANTITY: 'item_package_quantity',
  MODEL_NAME: 'model_name', MODEL: 'model_number', MODEL_NUMBER: 'model_number',
}
const tokenOf = (spelling: string) => SPELLING_TOKEN.get(spelling) ?? spelling
const attrOfSpelling = (spelling: string) => SPELLING_ATTR[spelling] ?? spelling.toLowerCase()
/** The attribute a theme token fills when no schema says otherwise. */
const tokenAttr = (token: string) => attrOfSpelling(TOKEN_SPELLINGS[token.toUpperCase()]?.[0] ?? token.toUpperCase())

export interface ResolvedTheme {
  name: string
  /** The attribute each planned axis fills, in axis order. */
  attrs: string[]
}

/** The theme for these axes: from the product type's enum when known, else the long-standing _NAME spelling. */
export function resolveTheme(axes: PlannedAxis[], themes?: string[] | null): ResolvedTheme | null {
  const tokens = axes.map(a => a.attr.toUpperCase())
  if (!tokens.length || new Set(tokens).size !== tokens.length) return null
  if (!themes) {
    const spelled = tokens.map(t => TOKEN_SPELLINGS[t]?.[0] ?? t)
    return { name: spelled.join('/'), attrs: spelled.map(attrOfSpelling) }
  }
  const want = [...tokens].sort().join('/')
  for (const name of themes) {
    const parts = name.toUpperCase().split(/[/-]/).map(s => s.trim()).filter(Boolean)
    if (parts.length !== tokens.length || parts.map(tokenOf).sort().join('/') !== want) continue
    return { name, attrs: tokens.map(t => attrOfSpelling(parts.find(p => tokenOf(p) === t)!)) }
  }
  return null
}

export const amazonCanGroup = (themes?: string[] | null): CanGroup => axes => resolveTheme(axes, themes) != null

// ── Attribute builders ──────────────────────────────────────────────────────

type Attrs = Record<string, unknown>
const scalar = (value: unknown, m: string) => [{ value, marketplace_id: m }]
const textAttr = (value: string, m: string) => [{ value, language_tag: LANG, marketplace_id: m }]

const partyText = (p: Party) => [p.name, p.address].map(v => String(v ?? '').trim()).filter(Boolean).join(', ')

/** Title with the characters Amazon bans removed (unless the brand has them), cut at a word to 200. */
export function amazonTitle(title: string, brand: string | null): string {
  const keep = new Set((brand ?? '').match(AMAZON_BANNED_TITLE) ?? [])
  let t = title.replace(AMAZON_BANNED_TITLE, c => (keep.has(c) ? c : ' ')).replace(/\s+/g, ' ').trim()
  if (t.length > 200) t = t.slice(0, 201).replace(/\s+\S*$/, '').trim()
  return t
}

const CONDITION: Record<string, string> = { new: 'new_new', refurbished: 'refurbished_refurbished', used: 'used_good', open_box: 'used_like_new' }
const UNIT_TYPES: Record<string, string> = { pcs: 'count', pair: 'count', set: 'count', g: 'gram', kg: 'kilogram', ml: 'millilitre', l: 'litre' }

function dimsMm(f: CanonicalFamily, u: CanonicalUnit | null): { length: number; width: number } | null {
  const nums = (String(f.dimensions ?? '').match(/[\d.]+/g) ?? []).map(Number).filter(n => n > 0)
  if (nums.length >= 2) return { length: nums[0], width: nums[1] }
  if (u && !u.placeholderParcel && u.lengthCm && u.breadthCm) return { length: u.lengthCm * 10, width: u.breadthCm * 10 }
  return null
}

function weightKg(f: CanonicalFamily, u: CanonicalUnit | null): number | null {
  if (f.itemWeightKg) return f.itemWeightKg
  const g = u?.weightGrams ?? f.units.find(x => x.weightGrams)?.weightGrams ?? null
  return g && g > 0 ? g / 1000 : null
}

function imageAttrs(list: StandardImage[], m: string): Attrs {
  const out: Attrs = {}
  const [main, ...rest] = list
  if (main) out.main_product_image_locator = [{ media_location: main.url, marketplace_id: m }]
  rest.slice(0, 8).forEach((img, i) => {
    out[`other_product_image_locator_${i + 1}`] = [{ media_location: img.url, marketplace_id: m }]
  })
  return out
}

const yes = (v: string | undefined) => (v === 'yes' ? true : v === 'no' ? false : undefined)

/** Facts shared by every SKU of the family (Amazon wants them on parent and children alike). */
function common(f: CanonicalFamily, ctx: AmazonContext): Attrs {
  const m = ctx.marketplaceId
  const a = f.attributes
  const out: Attrs = {
    condition_type: scalar(CONDITION[f.condition] ?? 'new_new', m),
    item_type_name: textAttr(a.item_type_keyword ?? f.categoryPath[f.categoryPath.length - 1] ?? f.name, m),
  }
  if (f.description) out.product_description = textAttr(f.description.slice(0, 2000), m)
  if (f.brand) out.brand = textAttr(f.brand, m)
  const maker = f.manufacturer.name ?? f.brand
  if (maker) out.manufacturer = textAttr(maker, m)
  if (f.countryOfOrigin) out.country_of_origin = scalar(f.countryOfOrigin, m)
  const contact = (p: Party) => (partyText(p) ? textAttr(partyText(p), m) : undefined)
  const blocks: [string, Party][] = [['rtip_manufacturer_contact_information', f.manufacturer], ['packer_contact_information', f.packer], ['importer_contact_information', f.importer]]
  for (const [key, party] of blocks) {
    const v = contact(party)
    if (v) out[key] = v
  }
  const hsn = (f.hsn ?? '').replace(/\D/g, '')
  if (hsn.length >= 4) out.external_product_information = [{ entity: 'HSN', value: hsn.slice(0, 8), marketplace_id: m }]
  const n = Number(f.netQuantity)
  const type = UNIT_TYPES[String(f.netQuantityUnit ?? '')]
  out.unit_count = [{ value: n > 0 && type ? n : 1, type: { value: n > 0 && type ? type : 'count', language_tag: LANG }, marketplace_id: m }]
  if (a.included_components) out.included_components = textAttr(a.included_components.split(/\n+/).map(s => s.trim()).filter(Boolean).join(', '), m)
  if (a.colour) out.color = textAttr(a.colour, m)
  if (a.material) out.material = textAttr(a.material, m)
  if (a.finish) out.finish_type = textAttr(a.finish, m)
  if (a.model_number) out.model_name = textAttr(a.model_number, m)
  if (f.partNumber) out.part_number = scalar(f.partNumber, m)
  if (f.safetyWarnings) out.safety_warning = textAttr(f.safetyWarnings.slice(0, 1000), m)
  if (f.warrantyMonths && f.warrantyMonths > 0)
    out.warranty_description = textAttr(`${f.warrantyMonths} month${f.warrantyMonths === 1 ? '' : 's'}${f.warrantyType ? ` ${f.warrantyType}` : ''} warranty`, m)
  if (f.keywords.length) out.generic_keyword = textAttr(f.keywords.join(' ').slice(0, 250), m)
  const bullets = f.highlights.slice(0, 5)
  if (bullets.length) out.bullet_point = bullets.map(b => ({ value: b, language_tag: LANG, marketplace_id: m }))

  // Batteries and dangerous goods: answered by the store for power and measuring tools, else none.
  const required = yes(a.batteries_required)
  out.batteries_required = scalar(required ?? false, m)
  const included = yes(a.batteries_included)
  if (included != null) out.batteries_included = scalar(included, m)
  if (a.battery_type) out.battery = [{ cell_composition: [{ value: a.battery_type }], marketplace_id: m }]
  if (a.battery_type !== 'lithium_ion') out.supplier_declared_dg_hz_regulation = scalar('not_applicable', m)

  if (a.power_source) out.power_source_type = textAttr(a.power_source, m)
  const volts = parseMeasure(a.voltage)
  if (volts) out.voltage = [{ value: volts.value, unit: 'volts', marketplace_id: m }]
  const watts = parseMeasure(a.wattage)
  if (watts) out.wattage = [{ value: watts.unit === 'kW' ? watts.value * 1000 : watts.value, unit: 'watts', marketplace_id: m }]
  if (a.number_of_pieces) out.number_of_pieces = scalar(Number(a.number_of_pieces), m)
  for (const [key, attr] of [['special_feature', 'special_feature'], ['usage', 'specific_uses_for_product'], ['pattern', 'pattern'], ['fabric', 'fabric_type']] as const) {
    if (a[key]) out[attr] = textAttr(a[key], m)
  }
  if (a.gender) out.target_gender = scalar(a.gender, m)
  return out
}

/** Weight, size and model of one SKU; the parent (no unit) takes the family's. */
function unitFacts(f: CanonicalFamily, u: CanonicalUnit | null, ctx: AmazonContext): Attrs {
  const m = ctx.marketplaceId
  const out: Attrs = {}
  const kg = weightKg(f, u)
  if (kg) out.item_weight = [{ value: Number(kg.toFixed(3)), unit: 'kilograms', marketplace_id: m }]
  const dims = dimsMm(f, u)
  if (dims) out.item_length_width = [{ length: { value: dims.length, unit: 'millimeters' }, width: { value: dims.width, unit: 'millimeters' }, marketplace_id: m }]
  const model = u?.mpn ?? f.modelNumber ?? u?.sku ?? f.sku
  if (model) out.model_number = scalar(model, m)
  return out
}

function identity(u: CanonicalUnit, ctx: AmazonContext): Attrs {
  const m = ctx.marketplaceId
  const type = gtinType(u.gtin)
  if (u.gtin && type) return { externally_assigned_product_identifier: [{ type: type === 'upc' ? 'upc' : type === 'ean' ? 'ean' : 'gtin', value: u.gtin, marketplace_id: m }] }
  if (ctx.gtinExempt) return { supplier_declared_has_product_identifier_exemption: scalar(true, m) }
  return {}
}

/** MRP on amazon.in sits beside our_price and must be at least it. */
export function purchasableOffer(price: number, mrp: number | null, m: string) {
  const p = Number(price.toFixed(2))
  return [
    {
      marketplace_id: m,
      currency: CURRENCY,
      our_price: [{ schedule: [{ value_with_tax: p }] }],
      maximum_retail_price: [{ schedule: [{ value_with_tax: Number(Math.max(p, mrp ?? p).toFixed(2)) }] }],
    },
  ]
}

/** Tracked stock sends its count; untracked shows 10 while in stock. */
function availability(f: CanonicalFamily, u: CanonicalUnit) {
  const inStock = u.active && u.stockStatus !== 'Out of Stock'
  const tracked = f.inventorySync ? Math.max(0, Math.floor(u.quantity ?? 0)) : 10
  return [{ fulfillment_channel_code: 'DEFAULT', quantity: inStock ? tracked : 0 }]
}

function valueAttr(attr: string, value: string, m: string) {
  if (attr === 'number_of_items' || attr === 'item_package_quantity') {
    const n = packCount(value)
    return n ? scalar(n, m) : null
  }
  if (attr === 'model_number') return scalar(value, m)
  return attr === 'size' ? scalar(value, m) : textAttr(value, m)
}

const unitImages = (f: CanonicalFamily, u: CanonicalUnit, rule: ResolvedRule) => {
  const list = rule.images === 'family' ? f.images : [...u.images, ...f.images]
  return [...new Map(list.map(i => [i.url, i])).values()]
}

function offerAttrs(f: CanonicalFamily, u: CanonicalUnit, m: string): Attrs {
  return { purchasable_offer: purchasableOffer(u.price ?? 0, u.mrp, m), fulfillment_availability: availability(f, u) }
}

function groupListings(f: CanonicalFamily, g: PlannedGroup, parentSku: string, rule: ResolvedRule, ctx: AmazonContext, base: Attrs): AmazonListing[] {
  const m = ctx.marketplaceId
  const out: AmazonListing[] = []
  if (g.standalone) {
    const pu = g.units[0]
    const u = pu.unit
    const sku = u.sku ?? parentSku
    // A unit listed alone still says what it is: its values go in the attributes their kinds map to.
    const byAttr = new Map<string, string[]>()
    f.axes.forEach((a, i) => {
      const v = u.values[i]
      if (!v) return
      const attr = tokenAttr(axisField('amazon', a.kind, rule.axisMap))
      byAttr.set(attr, [...(byAttr.get(attr) ?? []), byAttr.has(attr) ? labelledValue(a, v) : v])
    })
    const axisValues: Attrs = {}
    for (const [attr, vals] of byAttr) {
      const v = valueAttr(attr, vals.join(' · '), m)
      if (v) axisValues[attr] = v
    }
    out.push({
      sku,
      productType: ctx.productType,
      requirements: 'LISTING',
      attributes: { ...base, ...unitFacts(f, u, ctx), ...identity(u, ctx), ...imageAttrs(unitImages(f, u, rule), m), item_name: textAttr(amazonTitle(pu.title, f.brand), m), ...axisValues, ...offerAttrs(f, u, m) },
    })
    return out
  }
  const theme = resolveTheme(g.axes, ctx.themes)!
  const fixed: Attrs = {}
  for (const x of g.fixed) {
    const attr = tokenAttr(x.attr)
    const v = x.value && !theme.attrs.includes(attr) ? valueAttr(attr, x.value, m) : null
    if (v) fixed[attr] = v
  }
  const parentTitle = amazonTitle(titleFor(f, rule.title, g.fixed.map(x => x.value)), f.brand)
  out.push({
    sku: parentSku,
    productType: ctx.productType,
    requirements: 'LISTING',
    attributes: {
      ...base,
      ...unitFacts(f, null, ctx),
      ...(ctx.gtinExempt ? { supplier_declared_has_product_identifier_exemption: scalar(true, m) } : {}),
      ...imageAttrs(f.images, m),
      ...fixed,
      item_name: textAttr(parentTitle, m),
      parentage_level: scalar('parent', m),
      variation_theme: [{ name: theme.name, marketplace_id: m }],
    },
  })
  for (const pu of g.units) {
    const u = pu.unit
    if (!u.sku) continue
    const axisValues: Attrs = {}
    theme.attrs.forEach((attr, i) => {
      const v = valueAttr(attr, pu.values[i] ?? '', m)
      if (v) axisValues[attr] = v
    })
    out.push({
      sku: u.sku,
      productType: ctx.productType,
      requirements: 'LISTING',
      attributes: {
        ...base,
        ...unitFacts(f, u, ctx),
        ...identity(u, ctx),
        ...imageAttrs(unitImages(f, u, rule), m),
        ...fixed,
        ...axisValues,
        item_name: textAttr(amazonTitle(pu.title, f.brand), m),
        ...offerAttrs(f, u, m),
        parentage_level: scalar('child', m),
        child_parent_sku_relationship: [{ parent_sku: parentSku, child_relationship_type: 'variation', marketplace_id: m }],
        variation_theme: [{ name: theme.name, marketplace_id: m }],
      },
    })
  }
  return out
}

/**
 * Listings for a planned family. `skip` holds unit keys not to create (blocked, or offered on an
 * existing ASIN instead); a group left with no units sends no parent either.
 */
export function familyToAmazon(f: CanonicalFamily, plan: ChannelPlan, rule: ResolvedRule, ctx: AmazonContext, skip: Set<string> = new Set()): AmazonListing[] {
  if (f.isDigital || plan.mode === 'exclude') return []
  const base = common(f, ctx)
  const families = plan.groups.filter(g => !g.standalone)
  const out: AmazonListing[] = []
  for (const g of plan.groups) {
    const units = g.units.filter(pu => !skip.has(pu.unit.key) && pu.unit.price != null)
    if (!units.length) continue
    const parentSku = families.length > 1 ? g.id : f.sku
    if (!g.standalone && !resolveTheme(g.axes, ctx.themes)) continue
    out.push(...groupListings(f, { ...g, units }, parentSku, rule, ctx, base))
  }
  return out
}

/** An offer on an existing ASIN: the root PRODUCT type with only offer attributes. */
export function amazonOfferListing(f: CanonicalFamily, u: CanonicalUnit, asin: string, marketplaceId: string): AmazonListing {
  return {
    sku: u.sku ?? f.sku,
    productType: 'PRODUCT',
    requirements: 'LISTING_OFFER_ONLY',
    attributes: {
      merchant_suggested_asin: scalar(asin, marketplaceId),
      condition_type: scalar(CONDITION[f.condition] ?? 'new_new', marketplaceId),
      ...offerAttrs(f, u, marketplaceId),
    },
  }
}
