import { searchDefinitionsProductTypes, variationThemes } from '@/lib/amazon/product-types'
import { queryMany } from '@/lib/shared/db'
import { getMarketplaceId } from '@/lib/amazon/client'
import { getBusinessValues } from '@/lib/catalog/site-controls'
import { amazonCanGroup, amazonProductType, familyToAmazon, resolveTheme } from './amazon'
import { applyAmazonMap } from './field-maps/apply'
import { amazonFieldsFor, loadStoredRows } from './field-maps/store'
import { templateMapIssues } from './field-maps/template'
import { familyKind } from './validate'
import { loadChannelContext, loadFamilies, loadFamily, loadRules, prepareWith, type ChannelContext } from './load'
import { PROFILES } from './profiles'
import { defaultRule } from './rules'
import type { ConversionRule, FormPlace, ProductKind, ResolvedRule, StandardChannel, StandardIssue } from './types'

// What the Conversions tab shows: the rules with what they apply to, one product's conversion, and
// how ready the whole catalogue is for a channel.

export interface RuleView extends ConversionRule {
  /** Category or product name the rule applies to. */
  target: string | null
}

export interface ConversionsPayload {
  channel: StandardChannel
  defaults: ResolvedRule
  limits: { maxAxes: number; titleMax: number; images: { min: number; max: number }; wholeRupees: boolean }
  rules: RuleView[]
}

export async function conversionsPayload(channel: StandardChannel): Promise<ConversionsPayload> {
  const rules = await loadRules(channel)
  const ids = (scope: string) => rules.filter(r => r.scope === scope).map(r => (scope === 'category' ? r.categoryId : r.productId)).filter(Boolean)
  const [cats, prods] = await Promise.all([
    queryMany<{ id: string; name: string }>(`SELECT id::text, name FROM categories WHERE id = ANY($1::uuid[])`, [ids('category')]),
    queryMany<{ id: string; name: string }>(`SELECT id::text, name FROM products WHERE id = ANY($1::uuid[])`, [ids('product')]),
  ])
  const names = new Map([...cats, ...prods].map(x => [x.id, x.name]))
  const p = PROFILES[channel]
  return {
    channel,
    defaults: defaultRule(channel),
    limits: { maxAxes: p.maxAxes, titleMax: p.titleMax, images: { min: p.images.min, max: p.images.max }, wholeRupees: p.wholeRupees },
    rules: rules.map(r => ({ ...r, target: names.get((r.categoryId ?? r.productId) as string) ?? null })),
  }
}

/** Products by name or SKU, for picking one to preview or override. */
export async function searchProducts(q: string): Promise<{ id: string; name: string; sku: string | null }[]> {
  const term = q.trim().slice(0, 100)
  if (term.length < 2) return []
  return queryMany(
    `SELECT id::text, name, sku FROM products
      WHERE (name ILIKE '%' || $1 || '%' OR sku ILIKE $1 || '%') AND NOT COALESCE(is_draft, false)
      ORDER BY (sku ILIKE $1 || '%') DESC, name LIMIT 10`,
    [term.replace(/[%_\\]/g, m => `\\${m}`)]
  )
}

/** Amazon product types matching a phrase (read-only Product Type Definitions search). */
export async function searchAmazonProductTypes(q: string): Promise<{ name: string; displayName: string }[]> {
  const term = q.trim().slice(0, 100)
  if (term.length < 2) return []
  const types = await searchDefinitionsProductTypes({ itemName: term })
  return types.slice(0, 15).map((x: any) => ({ name: String(x.name), displayName: String(x.displayName ?? x.name) }))
}

export interface PreviewGroup {
  id: string
  linkId: string | null
  standalone: boolean
  axes: string[]
  fixed: string[]
  /** Amazon's variation theme for the group. */
  theme: string | null
  units: { key: string; sku: string | null; title: string; values: string[]; price: number | null }[]
}

export interface ProductPreview {
  productId: string
  name: string
  sku: string
  kind: ProductKind
  categoryPath: string[]
  axes: { label: string; kind: string }[]
  rule: ResolvedRule
  productType: string | null
  mode: string
  groups: PreviewGroup[]
  notes: string[]
  issues: StandardIssue[]
}

/** How one product converts for the channel, and what it still lacks. */
export async function previewProduct(channel: StandardChannel, productId: string, cx?: ChannelContext): Promise<ProductPreview | null> {
  const raw = await loadFamily(productId)
  if (!raw) return null
  const ctx = cx ?? (await loadChannelContext(channel))
  let themes: string[] | null = null
  let productType: string | null = null
  if (channel === 'amazon') {
    productType = amazonProductType(raw, prepareWith(raw, channel, ctx).rule)
    themes = await variationThemes(productType)
  }
  const { family: f, rule, plan, issues } = prepareWith(raw, channel, ctx, channel === 'amazon' ? amazonCanGroup(themes) : undefined)
  return {
    productId: f.productId,
    name: f.name,
    sku: f.sku,
    kind: familyKind(f, rule),
    categoryPath: f.categoryPath,
    axes: f.axes.map(a => ({ label: a.label, kind: a.kind })),
    rule,
    productType,
    mode: plan.mode,
    groups: plan.groups.map(g => ({
      id: g.id,
      linkId: g.linkId,
      standalone: g.standalone,
      axes: g.axes.map(a => a.label),
      fixed: g.fixed.map(x => x.value),
      theme: channel === 'amazon' && !g.standalone ? resolveTheme(g.axes, themes)?.name ?? null : null,
      units: g.units.map(pu => ({ key: pu.unit.key, sku: pu.unit.sku, title: pu.title, values: pu.values, price: pu.unit.price })),
    })),
    notes: plan.notes,
    issues: [
      ...issues,
      ...(channel === 'amazon'
        ? productType ? await amazonMapIssues(f, plan, rule, productType, themes, ctx) : []
        : await templateMapIssues(channel, f.productId, rule.channelCategory)),
    ],
  }
}

/** What the field map still lacks for a product's Amazon listings (preview, product form). Quiet when Amazon
 * isn't connected or the product type's schema can't be read. */
async function amazonMapIssues(f: Parameters<typeof familyToAmazon>[0], plan: Parameters<typeof familyToAmazon>[1], rule: ResolvedRule, productType: string, themes: string[] | null, ctx: ChannelContext): Promise<StandardIssue[]> {
  try {
    const [marketplaceId, fields, rows, b] = await Promise.all([getMarketplaceId(), amazonFieldsFor(productType), loadStoredRows('amazon'), getBusinessValues().catch(() => null)])
    if (!fields) return []
    const gtinExempt = !!f.brandId && ctx.exempt.has(f.brandId)
    const listings = familyToAmazon(f, plan, rule, { marketplaceId, productType, themes, gtinExempt })
    const business = b && (b.sellerName || b.sellerAddress) ? { name: b.sellerName || null, address: b.sellerAddress || null } : null
    return applyAmazonMap(f, listings, productType, { rows, fields, business, marketplaceId }).issues
  } catch {
    return []
  }
}

export interface ReadinessGap {
  code: string
  field: string
  place: FormPlace
  severity: 'error' | 'warning'
  /** One product's message, as an example. */
  example: string
  products: number
}

export interface Readiness {
  channel: StandardChannel
  products: number
  ready: number
  withWarnings: number
  blocked: number
  excluded: number
  units: number
  unitsBlocked: number
  gaps: ReadinessGap[]
  blockedProducts: { productId: string; name: string; sku: string; errors: string[] }[]
}

const BATCH = 200

/** Every active product checked for the channel (Amazon without its live themes; a push re-checks). */
export async function channelReadiness(channel: StandardChannel): Promise<Readiness> {
  const ids = (await queryMany<{ id: string }>(`SELECT id::text FROM products WHERE COALESCE(is_active, true) AND NOT COALESCE(is_draft, false) ORDER BY name`)).map(r => r.id)
  const cx = await loadChannelContext(channel)
  const out: Readiness = { channel, products: 0, ready: 0, withWarnings: 0, blocked: 0, excluded: 0, units: 0, unitsBlocked: 0, gaps: [], blockedProducts: [] }
  const gaps = new Map<string, ReadinessGap & { seen: Set<string> }>()
  for (let i = 0; i < ids.length; i += BATCH) {
    for (const raw of await loadFamilies(ids.slice(i, i + BATCH))) {
      const { family: f, plan, issues } = prepareWith(raw, channel, cx)
      out.products++
      if (plan.mode === 'exclude') {
        out.excluded++
        continue
      }
      out.units += f.units.length
      const errors = issues.filter(x => x.severity === 'error')
      const familyBlocked = errors.some(x => !x.unitKey)
      const unitKeys = new Set(errors.filter(x => x.unitKey).map(x => x.unitKey))
      out.unitsBlocked += familyBlocked ? f.units.length : unitKeys.size
      if (errors.length) {
        out.blocked++
        if (out.blockedProducts.length < 100)
          out.blockedProducts.push({ productId: f.productId, name: f.name, sku: f.sku, errors: [...new Set(errors.map(x => x.message))].slice(0, 5) })
      } else if (issues.length) out.withWarnings++
      else out.ready++
      for (const x of issues) {
        const k = `${x.severity}:${x.code}:${x.field}`
        const g = gaps.get(k) ?? { code: x.code, field: x.field, place: x.place, severity: x.severity, example: x.message, products: 0, seen: new Set<string>() }
        if (!g.seen.has(f.productId)) {
          g.seen.add(f.productId)
          g.products++
        }
        gaps.set(k, g)
      }
    }
  }
  out.gaps = [...gaps.values()]
    .sort((a, b) => (a.severity === b.severity ? b.products - a.products : a.severity === 'error' ? -1 : 1))
    .slice(0, 40)
    .map(({ seen: _seen, ...g }) => g)
  return out
}
