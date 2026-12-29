import { isAxisKind } from './axes'
import { ATTRIBUTE_BY_KEY, normaliseValue } from './attributes'
import { isProductKind } from './kinds'
import { PROFILES } from './profiles'
import type { AxisKind, ConversionRule, FamilyMode, OverflowMode, ResolvedRule, RuleSettings, StandardChannel } from './types'

// Conversion rules: channel default -> category (nearest ancestor) -> product. Pure; rules-db.ts stores them.

export const FAMILY_MODES: FamilyMode[] = ['family', 'split', 'standalone', 'exclude']
export const OVERFLOW_MODES: OverflowMode[] = ['merge', 'split', 'standalone']

export const isFamilyMode = (m: unknown): m is FamilyMode => typeof m === 'string' && (FAMILY_MODES as string[]).includes(m)
const isOverflow = (m: unknown): m is OverflowMode => typeof m === 'string' && (OVERFLOW_MODES as string[]).includes(m)

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)

/** Settings as stored: only known keys with valid values. */
export function cleanSettings(input: unknown): RuleSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {}
  const s = input as Record<string, any>
  const out: RuleSettings = {}
  if (isOverflow(s.overflow)) out.overflow = s.overflow
  if (s.axisMap && typeof s.axisMap === 'object') {
    const map: Partial<Record<AxisKind, string>> = {}
    for (const [k, v] of Object.entries(s.axisMap)) {
      const t = text(v, 60)
      if (isAxisKind(k) && t) map[k] = t
    }
    if (Object.keys(map).length) out.axisMap = map
  }
  if (isProductKind(s.kind)) out.kind = s.kind
  if (s.defaults && typeof s.defaults === 'object') {
    const d: Record<string, string> = {}
    for (const [k, v] of Object.entries(s.defaults)) {
      const def = ATTRIBUTE_BY_KEY[k]
      const val = def ? normaliseValue(def, v) : null
      if (val) d[k] = val
    }
    if (Object.keys(d).length) out.defaults = d
  }
  const title = text(s.title, 200)
  if (title && /\{name\}|\{product\}/.test(title)) out.title = title
  if (s.images === 'unit_first' || s.images === 'family') out.images = s.images
  if (s.gtin === 'block' || s.gtin === 'exempt_brands') out.gtin = s.gtin
  if (s.placeholderParcel === 'block' || s.placeholderParcel === 'warn') out.placeholderParcel = s.placeholderParcel
  if (s.fields && typeof s.fields === 'object') {
    const f: Record<string, string> = {}
    for (const [k, v] of Object.entries(s.fields).slice(0, 80)) {
      const key = text(k, 100)
      const val = text(v, 500)
      if (key && val) f[key] = val
    }
    if (Object.keys(f).length) out.fields = f
  }
  return out
}

export function defaultRule(channel: StandardChannel): ResolvedRule {
  const d = PROFILES[channel].defaults
  return { ...d, axisMap: {}, kind: null, defaults: {}, channelCategory: null, fields: {}, from: { mode: 'default' } }
}

/**
 * The rule for one product: the channel's own row, then the category rows from the root down to the
 * product's category (so the nearest wins), then the product's row.
 */
export function resolveRule(channel: StandardChannel, rules: ConversionRule[], target: { productId: string; categoryIds: string[] }): ResolvedRule {
  const out = defaultRule(channel)
  const mine = rules.filter(r => r.channel === channel)
  const chain = [
    ...mine.filter(r => r.scope === 'channel'),
    ...[...target.categoryIds].reverse().flatMap(id => mine.filter(r => r.scope === 'category' && r.categoryId === id)),
    ...mine.filter(r => r.scope === 'product' && r.productId === target.productId),
  ]
  for (const r of chain) {
    const s = r.settings
    if (r.mode && !(r.scope === 'channel' && r.mode === 'exclude')) {
      out.mode = r.mode
      out.from.mode = r.scope
    }
    if (r.channelCategory) {
      out.channelCategory = r.channelCategory
      out.from.channelCategory = r.scope
    }
    if (s.overflow) out.overflow = s.overflow
    if (s.axisMap) out.axisMap = { ...out.axisMap, ...s.axisMap }
    if (s.kind) out.kind = s.kind
    if (s.defaults) out.defaults = { ...out.defaults, ...s.defaults }
    if (s.title) out.title = s.title
    if (s.images) out.images = s.images
    if (s.gtin) out.gtin = s.gtin
    if (s.placeholderParcel) out.placeholderParcel = s.placeholderParcel
    if (s.fields) out.fields = { ...out.fields, ...s.fields }
  }
  return out
}

export function ruleFromRow(r: any): ConversionRule {
  return {
    id: String(r.id),
    channel: r.channel,
    scope: r.scope,
    categoryId: r.category_id ?? null,
    productId: r.product_id ?? null,
    mode: isFamilyMode(r.mode) ? r.mode : null,
    channelCategory: r.channel_category ?? null,
    settings: cleanSettings(r.settings),
    updatedBy: r.updated_by ?? null,
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
  }
}
