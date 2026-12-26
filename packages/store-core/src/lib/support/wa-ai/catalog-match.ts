import 'server-only'
import { queryMany } from '@/lib/shared/db'
import { findSimilarProductIds } from '@/lib/shared/rag'
import { buildProductSearchClause } from '@/lib/catalog/search'
import { customerBaseUrl } from '@/lib/shared/customer-links'
import { askedSql } from '@/lib/queries/shared'
import type { CatalogMatch, ExtractedItem } from '../inbox-types'
import { unitDefaultOrderSql, unitScopeSql } from '@jeffi/api-contracts/src/selling-units'

// Catalog match for what a customer asked for: semantic search first (keyword + trigram when the vector store is
// down), then each candidate (a product, or one of its variants) is scored on how it reads AND on its numbers
// ("110 g" must prefer the 110 g variant over the 220 g one). Price and stock are the catalog's, never the model's.

type Dim = 'mass' | 'length' | 'volume' | 'count'
export interface Spec {
  dim: Dim
  /** In the dimension's base unit: g, mm, ml, pieces. */
  value: number
}

const UNITS: Record<string, [Dim, number]> = {
  g: ['mass', 1], gm: ['mass', 1], gms: ['mass', 1], gram: ['mass', 1], grams: ['mass', 1], gramme: ['mass', 1],
  mg: ['mass', 0.001],
  kg: ['mass', 1000], kgs: ['mass', 1000], kilo: ['mass', 1000], kilos: ['mass', 1000], kilogram: ['mass', 1000], kilograms: ['mass', 1000],
  mm: ['length', 1], millimeter: ['length', 1], millimetre: ['length', 1],
  cm: ['length', 10], centimeter: ['length', 10], centimetre: ['length', 10],
  m: ['length', 1000], mtr: ['length', 1000], mtrs: ['length', 1000], meter: ['length', 1000], metre: ['length', 1000], meters: ['length', 1000], metres: ['length', 1000],
  inch: ['length', 25.4], inches: ['length', 25.4],
  ft: ['length', 304.8], feet: ['length', 304.8], foot: ['length', 304.8],
  ml: ['volume', 1], millilitre: ['volume', 1], milliliter: ['volume', 1],
  l: ['volume', 1000], lt: ['volume', 1000], ltr: ['volume', 1000], ltrs: ['volume', 1000], litre: ['volume', 1000], liter: ['volume', 1000], litres: ['volume', 1000], liters: ['volume', 1000],
  pc: ['count', 1], pcs: ['count', 1], piece: ['count', 1], pieces: ['count', 1], nos: ['count', 1],
  dozen: ['count', 12], doz: ['count', 12],
}

const NUM = String.raw`(\d+(?:\.\d+)?(?:\s*\/\s*\d+)?)`
const WORD_UNITS = Object.keys(UNITS).sort((a, b) => b.length - a.length).join('|')
const SPEC_RE = new RegExp(`${NUM}\\s*(?:(["″”])|(${WORD_UNITS})(?![a-z]))`, 'gi')

const toNumber = (raw: string): number => {
  const [a, b] = raw.split('/').map(s => Number(s.trim()))
  return b ? a / b : a
}

/** Every number+unit pair in a text, normalised (g/gm/gms/gram -> g, kg -> 1000 g, inch/" -> 25.4 mm, ltr -> 1000 ml, dozen -> 12). */
export function extractSpecs(text: string): Spec[] {
  const out: Spec[] = []
  for (const m of String(text ?? '').toLowerCase().matchAll(SPEC_RE)) {
    const n = toNumber(m[1])
    if (!Number.isFinite(n) || n <= 0) continue
    if (m[2]) {
      // a double quote is inches
      out.push({ dim: 'length', value: n * 25.4 })
      continue
    }
    const [dim, factor] = UNITS[m[3]]
    out.push({ dim, value: n * factor })
  }
  return out
}

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(a, b) * 0.005

/**
 * How well a candidate's numbers fit the wanted ones, 0..1 (null when nothing numeric was asked). A matching value
 * scores 1, a different value in the same dimension 0.15, a candidate that states nothing in that dimension 0.5.
 */
export function specFit(wanted: Spec[], candidate: Spec[]): number | null {
  if (!wanted.length) return null
  let sum = 0
  for (const w of wanted) {
    const same = candidate.filter(c => c.dim === w.dim)
    if (!same.length) sum += 0.5
    else sum += same.some(c => close(c.value, w.value)) ? 1 : 0.15
  }
  return sum / wanted.length
}

const STOP = new Set(['a', 'an', 'the', 'of', 'for', 'and', 'with', 'in', 'to', 'pack', 'set', 'size', 'new', 'good', 'quality'])
const tokens = (s: string): string[] =>
  String(s ?? '')
    .toLowerCase()
    .replace(SPEC_RE, ' ')
    .split(/[^a-z0-9]+/)
    .filter(t => t.length > 1 && !/^\d+$/.test(t) && !STOP.has(t))

/** Share of the wanted words found in the candidate's name (light stemming so "hammers" finds "hammer"). */
export function nameOverlap(wanted: string, candidate: string): number {
  const w = [...new Set(tokens(wanted))]
  if (!w.length) return 0
  const c = tokens(candidate).map(t => t.replace(/(es|s)$/, ''))
  return w.filter(t => c.includes(t.replace(/(es|s)$/, '')) || c.some(x => x.length > 3 && t.length > 3 && (x.startsWith(t.replace(/(es|s)$/, '')) || t.replace(/(es|s)$/, '').startsWith(x)))).length / w.length
}

/** 0..1: semantic rank (0 = best), word overlap and, when numbers were asked, how well they fit. */
export function scoreCandidate(p: { rank: number; overlap: number; fit: number | null; variantHint?: boolean }): number {
  const sem = Math.max(0.3, 1 - 0.12 * p.rank)
  const raw = p.fit == null ? 0.6 * sem + 0.4 * p.overlap : 0.4 * sem + 0.25 * p.overlap + 0.35 * p.fit
  return Math.round(Math.min(1, raw + (p.variantHint ? 0.03 : 0)) * 1000) / 1000
}

export function isInStock(m: Pick<CatalogMatch, 'stockStatus' | 'stockQty'>): boolean {
  return !/out/i.test(m.stockStatus ?? '') && (m.stockQty == null || m.stockQty > 0)
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('rag-timeout')), ms)
    p.then(v => (clearTimeout(t), resolve(v)), e => (clearTimeout(t), reject(e)))
  })
}

/** Active product ids for a description, best first, plus the variants the vector search pointed at. */
async function resolveProducts(q: string, limit: number): Promise<{ ids: string[]; variantHints: Set<string> }> {
  const ids: string[] = []
  const variantHints = new Set<string>()
  try {
    const similar = await withTimeout(findSimilarProductIds(q, limit * 3), 6000)
    const variantIds: string[] = []
    for (const r of similar) {
      if (r.matchedVia === 'products' && r.productId && !ids.includes(r.productId)) ids.push(r.productId)
      else if (r.matchedVia === 'product_variants' && r.variantId) variantIds.push(r.variantId)
    }
    if (variantIds.length) {
      const vp = await queryMany<{ id: string; product_id: string }>(`SELECT id::text, product_id::text FROM product_variants WHERE id = ANY($1::uuid[])`, [variantIds])
      for (const r of vp) {
        variantHints.add(r.id)
        if (!ids.includes(r.product_id)) ids.push(r.product_id)
      }
    }
  } catch {
    // vector store unavailable: keyword search below
  }
  if (!ids.length) {
    const sc = buildProductSearchClause(q, 'p.name', 'p.sku', 'p.search_vector', 1, { idCol: 'p.id::text' })
    const rows = await queryMany<{ id: string }>(
      `SELECT p.id::text FROM products p WHERE p.is_active = TRUE AND ${sc.clause} ORDER BY similarity(p.name, $${sc.nextIdx}::text) DESC LIMIT $${sc.nextIdx + 1}`,
      [...sc.params, q, limit * 2]
    ).catch(() => [])
    for (const r of rows) if (!ids.includes(r.id)) ids.push(r.id)
  }
  return { ids: ids.slice(0, limit), variantHints }
}

const round2 = (n: number) => Math.round(n * 100) / 100
// The default unit of the set in force for a product or variant.
const defaultUnitSql = (product: string, variant: string) =>
  `(SELECT pu.unit FROM product_units pu WHERE ${unitScopeSql('pu', product, variant, 'NULL')} ORDER BY ${unitDefaultOrderSql('pu')} LIMIT 1)`
const numOrNull = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

/** Match one extracted item: its top candidates, best first. */
export async function matchOne(item: Pick<ExtractedItem, 'text' | 'name' | 'specs'>, base: string, perItem = 3): Promise<CatalogMatch[]> {
  const specText = Object.values(item.specs ?? {}).join(' ')
  const wantedText = [item.name || item.text, specText].filter(Boolean).join(' ')
  if (!wantedText.trim()) return []
  const wanted = extractSpecs(`${item.text} ${item.name} ${specText}`)
  const { ids, variantHints } = await resolveProducts(wantedText, 6)
  if (!ids.length) return []

  const products = await queryMany<any>(
    `SELECT p.id::text, p.name, p.slug, p.sku, p.base_price::text AS price, p.mrp::text AS mrp, p.stock_status,
            p.inventory_quantity::text AS qty, p.net_quantity_unit, ${askedSql('NULL::uuid')} AS asked,
            ${defaultUnitSql('p.id', 'NULL')} AS sell_unit,
            (SELECT COALESCE(pi.thumbnail_url, pi.image_url) FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC NULLS LAST, pi.display_order ASC NULLS LAST LIMIT 1) AS image_url
       FROM products p WHERE p.id = ANY($1::uuid[]) AND p.is_active = TRUE`,
    [ids]
  )
  const variants = await queryMany<any>(
    `SELECT pv.id::text, pv.product_id::text, pv.variant_name, pv.sku, pv.price::text, pv.mrp::text, pv.attributes::text AS attributes,
            pv.unit, pv.numeric_value::text AS numeric_value, pv.inventory_quantity::text AS qty, pv.stock_status,
            ${defaultUnitSql('pv.product_id', 'pv.id')} AS sell_unit, ${askedSql('pv.id')} AS asked
       FROM product_variants pv JOIN products p ON p.id = pv.product_id AND p.has_variants
      WHERE pv.product_id = ANY($1::uuid[]) AND pv.is_active = TRUE`,
    [ids]
  )

  const scored: CatalogMatch[] = []
  for (const p of products) {
    const rank = ids.indexOf(p.id)
    const pv = variants.filter(v => v.product_id === p.id)
    const baseUnit = p.sell_unit || p.net_quantity_unit || null
    if (!pv.length) {
      const m: CatalogMatch = {
        productId: p.id, variantId: null, name: p.name, sku: p.sku ?? null,
        price: round2(Number(p.price)), asked: p.asked ?? undefined, mrp: numOrNull(p.mrp), stockStatus: p.stock_status ?? 'In Stock', stockQty: numOrNull(p.qty),
        unit: baseUnit, imageUrl: p.image_url ?? null, url: `${base}/products/${encodeURIComponent(p.slug)}`,
        score: scoreCandidate({ rank, overlap: nameOverlap(wantedText, p.name), fit: specFit(wanted, extractSpecs(p.name)) }),
      }
      scored.push(m)
      continue
    }
    for (const v of pv) {
      const own = [v.variant_name, v.attributes ? Object.values(safeJson(v.attributes)).join(' ') : '', v.numeric_value && v.unit ? `${v.numeric_value} ${v.unit}` : ''].join(' ')
      const label = `${p.name} ${v.variant_name}`.trim()
      scored.push({
        productId: p.id, variantId: v.id, name: label, sku: v.sku ?? p.sku ?? null,
        price: round2(Number(v.price ?? p.price)), asked: v.asked ?? undefined, mrp: numOrNull(v.mrp ?? p.mrp), stockStatus: v.stock_status ?? 'In Stock', stockQty: numOrNull(v.qty),
        unit: v.sell_unit || v.unit || p.net_quantity_unit || null, imageUrl: p.image_url ?? null, url: `${base}/products/${encodeURIComponent(p.slug)}`,
        score: scoreCandidate({
          rank,
          overlap: nameOverlap(wantedText, label),
          fit: specFit(wanted, [...extractSpecs(own), ...extractSpecs(p.name)]),
          variantHint: variantHints.has(v.id),
        }),
      })
    }
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, perItem)
}

function safeJson(s: string): Record<string, unknown> {
  try {
    const o = JSON.parse(s)
    return o && typeof o === 'object' ? o : {}
  } catch {
    return {}
  }
}

/** Attach catalog matches to the extracted items (a failed search leaves an item unmatched, not the whole read failed). */
export async function matchItems<T extends Omit<ExtractedItem, 'matches'>>(items: T[]): Promise<Array<T & { matches: CatalogMatch[] }>> {
  if (!items.length) return []
  const base = await customerBaseUrl().catch(() => '')
  const out: Array<T & { matches: CatalogMatch[] }> = []
  for (const it of items) out.push({ ...it, matches: await matchOne(it, base).catch(() => []) })
  return out
}
