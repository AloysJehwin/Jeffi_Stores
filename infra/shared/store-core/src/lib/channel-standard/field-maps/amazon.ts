import { mapValue, offList, type ChannelField, type ResolvedRow } from './maps'

// Amazon: the right column comes from the product type's JSON schema; a map row becomes the attribute value.

/** Filled by the standard itself: identifiers, offer, family links, images, titles, contacts, parcel. */
const STANDARD = new Set([
  'externally_assigned_product_identifier', 'merchant_suggested_asin', 'supplier_declared_has_product_identifier_exemption',
  'purchasable_offer', 'list_price', 'fulfillment_availability', 'condition_type', 'skip_offer', 'merchant_shipping_group',
  'child_parent_sku_relationship', 'parentage_level', 'variation_theme',
  'main_product_image_locator', 'swatch_product_image_locator',
  'item_name', 'product_description', 'bullet_point', 'generic_keyword',
  'rtip_manufacturer_contact_information', 'packer_contact_information', 'importer_contact_information',
  'item_package_dimensions', 'item_package_weight', 'item_length_width', 'item_weight',
  'external_product_information', 'unit_count', 'product_tax_code',
])
const isStandard = (name: string) => STANDARD.has(name) || /^other_product_image_locator_\d+$/.test(name)

const PRIMITIVE = new Set(['string', 'number', 'integer', 'boolean'])

/** Schema titles Amazon's own validator words differently. */
const LABELS: Record<string, string> = { country_of_origin: 'Country of Origin' }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Enough JSON Schema for Amazon's if-clauses: required, properties, items, contains, enum, const, not, allOf,
 * anyOf, oneOf. Other keywords count as met. */
export function holds(s: any, v: unknown): boolean {
  if (s === true || s == null) return true
  if (s === false) return false
  if (Array.isArray(s.enum) && !s.enum.some((e: unknown) => e === v)) return false
  if (s.const !== undefined && s.const !== v) return false
  if (isObj(v)) {
    if (Array.isArray(s.required) && s.required.some((k: string) => v[k] === undefined)) return false
    if (isObj(s.properties)) for (const [k, p] of Object.entries(s.properties)) if (v[k] !== undefined && !holds(p, v[k])) return false
  }
  if (Array.isArray(v)) {
    if (s.items && !Array.isArray(s.items) && !v.every(x => holds(s.items, x))) return false
    if (s.contains && !v.some(x => holds(s.contains, x))) return false
  }
  if (s.not && holds(s.not, v)) return false
  if (Array.isArray(s.allOf) && !s.allOf.every((x: unknown) => holds(x, v))) return false
  if (Array.isArray(s.anyOf) && !s.anyOf.some((x: unknown) => holds(x, v))) return false
  if (Array.isArray(s.oneOf) && s.oneOf.filter((x: unknown) => holds(x, v)).length !== 1) return false
  return true
}

/** The product type's attributes as fields; null when the schema has none. */
export function amazonFields(schema: any): ChannelField[] | null {
  const props = schema?.properties
  if (!props || typeof props !== 'object') return null
  const always = new Set<string>(Array.isArray(schema.required) ? schema.required : [])
  // Field -> the if-clauses that require it: if/then, and if/else as not-if. Nested allOf groups count; rules
  // under anyOf/oneOf only mark the field conditional.
  const when = new Map<string, unknown[]>()
  const loose = new Set<string>()
  const add = (name: string, cond: unknown) => when.set(name, [...(when.get(name) ?? []), cond])
  const walk = (node: any, strict: boolean) => {
    if (!node || typeof node !== 'object') return
    if (node.if) {
      for (const r of node.then?.required ?? []) strict ? add(r, node.if) : loose.add(r)
      for (const r of node.else?.required ?? []) strict ? add(r, { not: node.if }) : loose.add(r)
    }
    for (const n of node.allOf ?? []) walk(n, strict)
    for (const k of ['anyOf', 'oneOf']) for (const n of node[k] ?? []) walk(n, false)
  }
  walk(schema, true)
  const out: ChannelField[] = []
  for (const [name, p] of Object.entries<any>(props)) {
    const value = p?.items?.properties?.value
    const options: string[] | null = value?.enum ?? value?.anyOf?.find((x: any) => Array.isArray(x?.enum))?.enum ?? null
    const kind: ChannelField['kind'] = value?.type === 'boolean' ? 'boolean' : value?.type === 'number' || value?.type === 'integer' ? 'number' : 'text'
    const rules = always.has(name) ? [true] : when.get(name)
    const required = !!rules?.some(r => holds(r, {}))
    out.push({
      name,
      label: LABELS[name] ?? String(p?.title || name),
      description: p?.description ? String(p.description).slice(0, 400) : null,
      required,
      conditional: !required && (!!rules || loose.has(name)),
      options: options?.length ? options.map(String).slice(0, 500) : null,
      strict: Array.isArray(value?.enum),
      kind,
      mode: isStandard(name) ? 'standard' : value && PRIMITIVE.has(value.type ?? (options ? 'string' : '')) ? 'map' : 'complex',
      lang: !!p?.items?.properties?.language_tag,
      ...(rules ? { when: rules } : {}),
    })
  }
  return out.sort((a, b) => Number(b.required) - Number(a.required) || Number(b.conditional) - Number(a.conditional) || a.label.localeCompare(b.label))
}

/** One attribute value in SP-API shape, or null when the text isn't a value of that kind. */
export function amazonAttr(field: ChannelField, text: string, marketplaceId: string): unknown[] | null {
  let value: string | number | boolean = text.slice(0, 1000)
  if (field.kind === 'number') {
    const n = Number(text.replace(/,/g, '').match(/-?\d+(\.\d+)?/)?.[0])
    if (!Number.isFinite(n)) return null
    value = n
  } else if (field.kind === 'boolean') {
    if (/^(y|yes|true|1)$/i.test(text.trim())) value = true
    else if (/^(n|no|false|0)$/i.test(text.trim())) value = false
    else return null
  }
  return [{ value, ...(field.lang ? { language_tag: 'en_IN' } : {}), marketplace_id: marketplaceId }]
}

const filled = (v: unknown) => Array.isArray(v) ? v.some(x => x != null && (typeof x !== 'object' || Object.values(x as object).some(y => y !== '' && y != null))) : v != null && v !== ''

export interface OverlayResult {
  /** Required fields still blank after the map. */
  missing: ChannelField[]
  /** Values a strict field won't take. */
  invalid: Array<{ field: ChannelField; value: string }>
}

/** Applies the map to one listing's attributes: a store's row replaces the converter's value, a default only
 * fills a blank. Parents are only filled, never checked (Amazon asks little of them). */
export function overlayAmazon(
  attributes: Record<string, unknown>,
  values: Record<string, string>,
  rows: Map<string, ResolvedRow>,
  fields: ChannelField[],
  marketplaceId: string,
  check: boolean
): OverlayResult {
  const byName = new Map(fields.map(f => [f.name, f]))
  const invalid: OverlayResult['invalid'] = []
  for (const [name, row] of rows) {
    const field = byName.get(name)
    if (!field || field.mode !== 'map') continue
    if (row.origin === 'default' && filled(attributes[name])) continue
    const v = mapValue(row, values, field)
    if (!v) continue
    if (offList(v, field)) {
      invalid.push({ field, value: v })
      continue
    }
    const attr = amazonAttr(field, v, marketplaceId)
    if (attr) attributes[name] = attr
  }
  // Required as Amazon will judge this listing: its if-clauses run against the attributes being sent.
  const needed = (f: ChannelField) => (f.when ? f.when.some(r => holds(r, attributes)) : f.required)
  const missing = check ? fields.filter(f => f.mode === 'map' && needed(f) && !filled(attributes[f.name])) : []
  return { missing, invalid: check ? invalid : [] }
}
