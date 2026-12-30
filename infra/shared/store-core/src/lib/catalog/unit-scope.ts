// A variant's or sub-variant's own selling units: start them from a copy of the set it inherits, or drop them
// to inherit again. The rule itself lives in @jeffi/api-contracts/src/selling-units.
import { unitDefaultOrderSql, unitsInForce, type UnitLevel } from '@jeffi/api-contracts/src/selling-units'
import { assertUnitChangeAllowed, type UnitGuardRunner } from './selling-unit'

export interface UnitScopeRef {
  productId: string
  variantId: string
  subVariantId?: string | null
}

const COPY_COLS =
  'unit, factor, dimension, conversion_meta, is_base, is_purchase_default, price_override, display_label, notes, min_qty, max_qty, qty_step'

const ownWhere = (s: UnitScopeRef) =>
  s.subVariantId ? 'sub_variant_id = $1' : 'variant_id = $1 AND sub_variant_id IS NULL'
const ownKey = (s: UnitScopeRef) => s.subVariantId || s.variantId

/** The scope's own rows (empty when it inherits). */
export async function ownUnits(db: UnitGuardRunner, s: UnitScopeRef): Promise<any[]> {
  const r = await db.query(`SELECT * FROM product_units WHERE ${ownWhere(s)} ORDER BY ${unitDefaultOrderSql('product_units')}`, [
    ownKey(s),
  ])
  return r.rows
}

/** The set the scope would use without its own rows, and the level it comes from. */
export async function inheritedUnits(db: UnitGuardRunner, s: UnitScopeRef): Promise<{ units: any[]; from: UnitLevel | null }> {
  const r = await db.query(`SELECT * FROM product_units WHERE product_id = $1`, [s.productId])
  const parentVariant = s.subVariantId ? s.variantId : null
  const units = unitsInForce(r.rows, parentVariant, null)
  const from = !units.length ? null : units[0].variant_id ? 'variant' : 'product'
  return { units, from }
}

/** Gives the scope its own set as a copy of the inherited one (rules too). No-op when it already has one. */
export async function overrideUnits(db: UnitGuardRunner, s: UnitScopeRef): Promise<any[]> {
  const own = await ownUnits(db, s)
  if (own.length) return own
  const { units } = await inheritedUnits(db, s)
  const out: any[] = []
  for (const u of units) {
    const ins = await db.query(
      `INSERT INTO product_units (product_id, variant_id, sub_variant_id, ${COPY_COLS})
       SELECT product_id, $2::uuid, $3::uuid, ${COPY_COLS} FROM product_units WHERE id = $1
       RETURNING *`,
      [u.id, s.variantId, s.subVariantId ?? null]
    )
    const row = ins.rows[0]
    await db.query(
      `INSERT INTO product_unit_rules (product_unit_id, rule_type, config, is_active, priority)
       SELECT $2::uuid, rule_type, config, is_active, priority FROM product_unit_rules WHERE product_unit_id = $1`,
      [u.id, row.id]
    )
    out.push(row)
  }
  if (!s.subVariantId) {
    const base = out.find(r => r.is_base)
    await db.query(`UPDATE product_variants SET sell_unit_id = $1 WHERE id = $2`, [base?.id ?? null, s.variantId])
  }
  return out
}

/**
 * Drops the scope's own set so it inherits again. Refused (message returned) when stock recorded under it
 * can't be reread: serials in stock for the scope, or for a sub-variant that inherits this variant's set.
 */
export async function resetUnits(db: UnitGuardRunner, s: UnitScopeRef): Promise<string | null> {
  const own = await ownUnits(db, s)
  if (!own.length) return null
  const scopes: UnitScopeRef[] = [s]
  if (!s.subVariantId) {
    const subs = await db.query(
      `SELECT sv.id FROM product_sub_variants sv
        WHERE sv.variant_id = $1 AND NOT EXISTS (SELECT 1 FROM product_units u WHERE u.sub_variant_id = sv.id)`,
      [s.variantId]
    )
    for (const r of subs.rows) scopes.push({ ...s, subVariantId: r.id })
  }
  for (const sc of scopes) {
    const err = await assertUnitChangeAllowed(
      db,
      { productId: sc.productId, variantId: sc.variantId, subVariantId: sc.subVariantId ?? null },
      { remove: true }
    )
    if (err) return err
  }
  await db.query(`DELETE FROM product_units WHERE ${ownWhere(s)}`, [ownKey(s)])
  if (!s.subVariantId) await db.query(`UPDATE product_variants SET sell_unit_id = NULL WHERE id = $1`, [s.variantId])
  return null
}

// ── Drafts: product_drafts.units holds rows of every scope (plus `_cleared` sentinels); a scope the draft never
// touched still shows its live rows.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const noId = (x: unknown) => !x || x === 'null'

export function draftScopeMatch(u: any, variantId: string | null, subVariantId: string | null): boolean {
  if (subVariantId) return u.sub_variant_id === subVariantId
  if (variantId) return u.variant_id === variantId && noId(u.sub_variant_id)
  return noId(u.variant_id) && noId(u.sub_variant_id)
}

const scopeKey = (u: any) =>
  !noId(u.sub_variant_id) ? `s:${u.sub_variant_id}` : !noId(u.variant_id) ? `v:${u.variant_id}` : 'p'

/** What publish would leave: the draft's rows, plus live rows of scopes the draft hasn't touched. */
export async function effectiveDraftUnits(db: UnitGuardRunner, productId: string, draft: any[]): Promise<any[]> {
  const touched = new Set(draft.map(scopeKey))
  const live: any[] = (await db.query(`SELECT * FROM product_units WHERE product_id = $1`, [productId]))?.rows ?? []
  const rows = [...draft.filter(u => !u._cleared), ...live.filter(r => !touched.has(scopeKey(r)))]
  // Draft rows may lack a sub-variant's variant id; unitsInForce reads sub-variant rows by sub_variant_id only.
  return rows.map(r => ({
    ...r,
    variant_id: noId(r.variant_id) ? null : r.variant_id,
    sub_variant_id: noId(r.sub_variant_id) ? null : r.sub_variant_id,
  }))
}

const DRAFT_FIELDS = [
  'unit', 'factor', 'dimension', 'conversion_meta', 'is_base', 'is_purchase_default', 'price_override',
  'display_label', 'notes', 'min_qty', 'max_qty', 'qty_step',
] as const

/**
 * Gives a draft scope rows of its own: a copy of the set in force for it (its live rows keep their ids, an
 * inherited set gets new ones). Unchanged when the scope already has draft rows.
 */
export async function materializeDraftScope(
  db: UnitGuardRunner,
  productId: string,
  draft: any[],
  variantId: string | null,
  subVariantId: string | null
): Promise<any[]> {
  if (draft.some(u => !u._cleared && draftScopeMatch(u, variantId, subVariantId))) return draft
  const eff = await effectiveDraftUnits(db, productId, draft)
  const set = unitsInForce(eff, variantId, subVariantId)
  const stamp = Date.now()
  const copies = set.map((r, i) => {
    const own = draftScopeMatch(r, variantId, subVariantId)
    const row: any = { id: own && r.id ? r.id : `draft-${stamp}-${i}-${Math.random().toString(36).slice(2, 8)}` }
    for (const f of DRAFT_FIELDS) row[f] = r[f] ?? null
    row.variant_id = variantId
    row.sub_variant_id = subVariantId
    return row
  })
  return [...draft, ...copies]
}

/** The scope's draft view: its own rows, or the set it inherits and where from. */
export async function draftScopeUnits(
  db: UnitGuardRunner,
  productId: string,
  draft: any[],
  variantId: string | null,
  subVariantId: string | null
): Promise<{ units: any[]; inherited: boolean; inherited_from: UnitLevel | null }> {
  const eff = await effectiveDraftUnits(db, productId, draft)
  const own = eff.filter(u => draftScopeMatch(u, variantId, subVariantId))
  if (own.length || (!variantId && !subVariantId))
    return { units: unitsInForce(own, variantId, subVariantId), inherited: false, inherited_from: null }
  const units = unitsInForce(eff, subVariantId ? variantId : null, null)
  return { units, inherited: true, inherited_from: !units.length ? null : units[0].variant_id ? 'variant' : 'product' }
}

export const isLiveId = (v: string | null) => !v || UUID_RE.test(v)
