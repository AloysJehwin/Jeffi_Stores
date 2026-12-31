// A catalogue CSV for one supplier, line by line: matched to a leaf by the supplier's code, then by our SKU,
// it becomes a new link, an edit of the live one, or nothing. The preview and the import run the same plan.
import type { PoolClient } from 'pg'
import { addLink, changedFields, DEFAULT_LINK, onListSql, pricedPatch, saveLink, type Leaf, type LinkFields, type LinkRow } from './supplier-catalogue'
import type { ImportLine } from './catalogue-csv'

export type ImportStatus = 'new' | 'update' | 'same' | 'error'

export interface PlannedLine {
  line: number
  sku: string | null
  supplier_sku: string | null
  product_id: string | null
  product_name: string | null
  leaf_name: string | null
  status: ImportStatus
  /** A bad field, or noMatch, ambiguous, duplicate, noCost. */
  error: string | null
  changes: (keyof LinkFields)[]
  unit_cost: number | null
  old_unit_cost: number | null
}

type Action = { kind: 'new'; leaf: Leaf; fields: LinkFields } | { kind: 'update'; link: LinkRow; patch: Partial<LinkFields> }
type Named = { product_name: string; leaf_name: string | null }
export type Rows = (sql: string, params: unknown[]) => Promise<Record<string, any>[]>

const CURRENT_SQL = `
SELECT DISTINCT ON (ps.product_id, ps.variant_id, ps.sub_variant_id)
       ps.id, ps.product_id, ps.variant_id, ps.sub_variant_id, ps.supplier_id, ps.unit_cost, ps.list_price, ps.discount_pct, ps.gst_inclusive,
       ps.purchase_unit, ps.purchase_unit_factor, ps.moq, ps.lead_time_days, ps.is_preferred, ps.notes, ps.supplier_sku,
       p.name AS product_name, NULLIF(CONCAT_WS(' / ', pv.variant_name, sv.sub_variant_name), '') AS leaf_name
FROM product_suppliers ps
JOIN products p ON p.id = ps.product_id
LEFT JOIN product_sub_variants sv ON sv.id = ps.sub_variant_id
LEFT JOIN product_variants pv ON pv.id = COALESCE(ps.variant_id, sv.variant_id)
WHERE ps.supplier_id = $1 AND ps.is_active = TRUE AND ${onListSql('ps')}
ORDER BY ps.product_id, ps.variant_id, ps.sub_variant_id, ps.effective_date DESC, ps.created_at DESC`

// Sellable leaves by SKU (case ignored). A sub-variant leaf's link has no variant_id.
const LEAVES_BY_SKU_SQL = `
SELECT p.id AS product_id, NULL::uuid AS variant_id, NULL::uuid AS sub_variant_id, UPPER(p.sku) AS sku,
       p.name AS product_name, NULL::text AS leaf_name
  FROM products p WHERE UPPER(p.sku) = ANY($1::text[]) AND COALESCE(p.has_variants, FALSE) = FALSE
UNION ALL
SELECT p.id, pv.id, NULL::uuid, UPPER(pv.sku), p.name, pv.variant_name
  FROM product_variants pv JOIN products p ON p.id = pv.product_id
 WHERE UPPER(pv.sku) = ANY($1::text[]) AND pv.is_active = TRUE
   AND NOT EXISTS (SELECT 1 FROM product_sub_variants x WHERE x.variant_id = pv.id AND x.is_active = TRUE)
UNION ALL
SELECT p.id, NULL::uuid, sv.id, UPPER(sv.sku), p.name, pv.variant_name || ' / ' || sv.sub_variant_name
  FROM product_sub_variants sv JOIN product_variants pv ON pv.id = sv.variant_id JOIN products p ON p.id = pv.product_id
 WHERE UPPER(sv.sku) = ANY($1::text[]) AND sv.is_active = TRUE`

const leafKey = (l: Leaf) => `${l.product_id}:${l.variant_id ?? ''}:${l.sub_variant_id ?? ''}`
const up = (s: string | null | undefined) => (s ? s.trim().toUpperCase() : '')

export async function planImport(rows: Rows, supplierId: string, lines: ImportLine[]) {
  const current = (await rows(CURRENT_SQL, [supplierId])) as (LinkRow & Named)[]
  const byCode = new Map(current.filter(c => c.supplier_sku).map(c => [up(c.supplier_sku), c]))
  const byLeaf = new Map(current.map(c => [leafKey(c), c]))
  const skus = [...new Set(lines.map(l => up(l.sku)).filter(Boolean))]
  const bySku = new Map<string, (Leaf & Named)[]>()
  for (const r of skus.length ? ((await rows(LEAVES_BY_SKU_SQL, [skus])) as (Leaf & Named & { sku: string })[]) : [])
    bySku.set(r.sku, [...(bySku.get(r.sku) ?? []), r])

  const planned: PlannedLine[] = []
  const actions: Action[] = []
  const seen = new Set<string>()
  for (const l of lines) {
    const out: PlannedLine = {
      line: l.line, sku: l.sku, supplier_sku: l.supplier_sku, product_id: null, product_name: null, leaf_name: null,
      status: 'error', error: l.error, changes: [], unit_cost: l.patch.unit_cost ?? null, old_unit_cost: null,
    }
    planned.push(out)
    if (l.error) continue
    let link: (LinkRow & Named) | undefined = l.supplier_sku ? byCode.get(up(l.supplier_sku)) : undefined
    let leaf: (Leaf & Named) | undefined = link
    if (!leaf && l.sku) {
      const found = bySku.get(up(l.sku)) ?? []
      if (found.length > 1) {
        out.error = 'ambiguous'
        continue
      }
      leaf = found[0]
      link = leaf ? byLeaf.get(leafKey(leaf)) : undefined
    }
    if (!leaf) {
      out.error = 'noMatch'
      continue
    }
    Object.assign(out, { product_id: leaf.product_id, product_name: leaf.product_name, leaf_name: leaf.leaf_name })
    if (seen.has(leafKey(leaf))) {
      out.error = 'duplicate'
      continue
    }
    seen.add(leafKey(leaf))
    const patch = pricedPatch(link ?? null, l.patch)
    if (patch?.unit_cost != null) out.unit_cost = patch.unit_cost
    if (link && patch) {
      const changes = changedFields(link, patch)
      Object.assign(out, { status: changes.length ? 'update' : 'same', changes, old_unit_cost: Number(link.unit_cost) })
      if (changes.length)
        actions.push({ kind: 'update', link, patch: Object.fromEntries(changes.map(k => [k, patch[k]])) as Partial<LinkFields> })
    } else if (patch?.unit_cost == null) {
      out.error = 'noCost'
    } else {
      out.status = 'new'
      const { product_id, variant_id, sub_variant_id } = leaf
      actions.push({
        kind: 'new',
        leaf: { product_id, variant_id, sub_variant_id },
        fields: { ...DEFAULT_LINK, ...patch, unit_cost: patch.unit_cost },
      })
    }
  }
  const counts = { new: 0, update: 0, same: 0, error: 0 }
  for (const p of planned) counts[p.status]++
  return { planned, actions, counts }
}

export async function applyImport(client: PoolClient, supplierId: string, actions: Action[]) {
  let added = 0
  let updated = 0
  for (const a of actions) {
    if (a.kind === 'new') {
      await addLink(client, supplierId, a.leaf, a.fields, 'price_list')
      added++
    } else {
      await saveLink(client, a.link, a.patch)
      updated++
    }
  }
  return { added, updated }
}
