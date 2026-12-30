import { loadBrandGate } from '@/lib/channels/brand-approvals'
import { fetchProductsByIds } from '@/lib/merchant/product-fetch'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { familyFromRow } from './family'
import { prepareFamily, type Prepared } from './prepare'
import { cleanSettings, isFamilyMode, ruleFromRow } from './rules'
import type { CanGroup } from './plan'
import type { CanonicalFamily, ConversionRule, FamilyMode, RuleSettings, StandardChannel } from './types'

// The standard's database side: families from the catalogue, conversion rules, GTIN-exempt brands.

const BATCH = 200

/** Canonical families for these products, in batches so a whole catalogue never loads at once. */
export async function loadFamilies(productIds: string[]): Promise<CanonicalFamily[]> {
  const out: CanonicalFamily[] = []
  for (let i = 0; i < productIds.length; i += BATCH) {
    const rows = await fetchProductsByIds(productIds.slice(i, i + BATCH))
    for (const r of rows) out.push(familyFromRow(r))
  }
  return out
}

export async function loadFamily(productId: string): Promise<CanonicalFamily | null> {
  return (await loadFamilies([productId]))[0] ?? null
}

export async function loadRules(channel?: StandardChannel): Promise<ConversionRule[]> {
  const rows = await queryMany<any>(
    `SELECT * FROM channel_conversion_rules WHERE ($1::text IS NULL OR channel = $1) ORDER BY scope, updated_at DESC`,
    [channel ?? null]
  )
  return rows.map(ruleFromRow)
}

/** Brands the channel exempted from GTINs (Brand approvals). */
export async function loadGtinExempt(channel: StandardChannel): Promise<Set<string>> {
  const rows = await queryMany<{ brand_id: string }>(`SELECT brand_id::text FROM channel_brand_approvals WHERE channel = $1 AND gtin_exempt`, [channel])
  return new Set(rows.map(r => r.brand_id))
}

export interface ChannelContext {
  rules: ConversionRule[]
  allows: (brandId: string | null) => boolean
  exempt: Set<string>
}

export async function loadChannelContext(channel: StandardChannel): Promise<ChannelContext> {
  const [rules, gate, exempt] = await Promise.all([loadRules(channel), loadBrandGate(channel), loadGtinExempt(channel)])
  return { rules, allows: id => gate.allows(id), exempt }
}

export function prepareWith(f: CanonicalFamily, channel: StandardChannel, cx: ChannelContext, canGroup?: CanGroup): Prepared {
  return prepareFamily(f, channel, cx.rules, { brandAllowed: cx.allows(f.brandId), gtinExempt: !!f.brandId && cx.exempt.has(f.brandId), canGroup })
}

/** Families for some products, converted and checked for one channel. */
export async function prepareProducts(channel: StandardChannel, productIds: string[], cx?: ChannelContext): Promise<Map<string, Prepared>> {
  const ctx = cx ?? (await loadChannelContext(channel))
  const out = new Map<string, Prepared>()
  for (const f of await loadFamilies(productIds)) out.set(f.productId, prepareWith(f, channel, ctx))
  return out
}

// ── Rules ───────────────────────────────────────────────────────────────────

export interface RuleInput {
  scope: 'channel' | 'category' | 'product'
  categoryId?: string | null
  productId?: string | null
  mode?: FamilyMode | null
  channelCategory?: string | null
  settings?: RuleSettings
}

const ZERO = `'00000000-0000-0000-0000-000000000000'::uuid`

/** Creates or replaces the one rule a scope has. */
export async function saveRule(channel: StandardChannel, input: RuleInput, by: string | null): Promise<ConversionRule> {
  const categoryId = input.scope === 'category' ? input.categoryId ?? null : null
  const productId = input.scope === 'product' ? input.productId ?? null : null
  if (input.scope === 'category' && !categoryId) throw new Error('Pick a category.')
  if (input.scope === 'product' && !productId) throw new Error('Pick a product.')
  if (input.scope === 'channel' && input.mode === 'exclude') throw new Error('"Don\'t list" is set per category or product.')
  const mode = isFamilyMode(input.mode) ? input.mode : null
  const channelCategory = typeof input.channelCategory === 'string' && input.channelCategory.trim() ? input.channelCategory.trim().slice(0, 200) : null
  const row = await queryOne<any>(
    `INSERT INTO channel_conversion_rules (channel, scope, category_id, product_id, mode, channel_category, settings, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, now())
     ON CONFLICT (channel, scope, COALESCE(category_id, product_id, ${ZERO})) DO UPDATE SET
       mode = EXCLUDED.mode, channel_category = EXCLUDED.channel_category, settings = EXCLUDED.settings,
       updated_by = EXCLUDED.updated_by, updated_at = now()
     RETURNING *`,
    [channel, input.scope, categoryId, productId, mode, channelCategory, JSON.stringify(cleanSettings(input.settings)), by]
  )
  return ruleFromRow(row)
}

export async function deleteRule(channel: StandardChannel, id: string): Promise<boolean> {
  const res: any = await query(`DELETE FROM channel_conversion_rules WHERE channel = $1 AND id = $2`, [channel, id])
  return (res?.rowCount ?? 0) > 0
}
