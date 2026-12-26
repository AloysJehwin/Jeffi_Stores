import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, query } from '@/lib/shared/db'
import { assertUnitChangeAllowed, changedUnitFields, isPackCalledUnit } from '@/lib/catalog/selling-unit'
import { DIGITAL_UNIT_MESSAGE } from '@/lib/catalog/digital-units'
import { actorOf, draftLockResponse, epochFrom, withDraftWrite } from '@/lib/admin/draft-locks'
import { productDraftIdFor } from '@/lib/catalog/product-draft-id'
import { adminApi } from '@/lib/i18n/api-text'
import { draftScopeMatch, draftScopeUnits, materializeDraftScope } from '@/lib/catalog/unit-scope'
import { unitDefaultOrderSql, unitScopeSql } from '@jeffi/api-contracts/src/selling-units'

// Write the units column under the draft lock: a 423 response when someone else holds the draft.
async function saveUnits(
  req: NextRequest,
  admin: { adminId?: string; role?: string; scopes?: string[] },
  draftId: string | null,
  units: unknown[]
): Promise<NextResponse | null> {
  if (!draftId) return NextResponse.json({ error: await adminApi('draftNotFound') }, { status: 404 })
  try {
    await withDraftWrite(
      actorOf(admin),
      'product',
      draftId,
      db =>
        db.query(`UPDATE product_drafts SET units = $2::jsonb, updated_at = NOW() WHERE id = $1`, [
          draftId,
          JSON.stringify(units),
        ]),
      { epoch: epochFrom(req), assertAfter: true }
    )
    return null
  } catch (err) {
    const locked = draftLockResponse(err)
    if (locked) return locked
    throw err
  }
}

export const dynamic = 'force-dynamic'

interface Params {
  params: Promise<{ id: string }>
}

// Live default unit in force at a scope (own or inherited set), or null. Used to detect a real base-unit CHANGE so
// the block only fires when load-bearing fields differ from what stock was recorded under.
// Draft-only variants/sub-variants carry non-UUID ids (draft-sv-..., temp-...); they have no
// live product_units rows, and casting them to uuid would throw.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const liveId = (v: string | null) => !v || UUID_RE.test(v)

async function liveBaseUnit(productId: string, variantId: string | null, subVariantId: string | null) {
  if (!liveId(variantId) || !liveId(subVariantId)) return null
  return queryOne<{ unit: string; factor: string; dimension: string; qty_step: string; display_label: string | null }>(
    `SELECT pu.unit, pu.factor::text, pu.dimension, pu.qty_step::text, pu.display_label
       FROM product_units pu
      WHERE ${unitScopeSql('pu', '$1', '$2', '$3')}
      ORDER BY ${unitDefaultOrderSql('pu')}
      LIMIT 1`,
    [productId, variantId, subVariantId]
  )
}

async function getAllDraftUnits(draftId: string | null): Promise<any[]> {
  if (!draftId) return []
  const row = await queryOne<{ units: any[] }>(`SELECT units FROM product_drafts WHERE id = $1`, [draftId])
  return Array.isArray(row?.units) ? row!.units : []
}

const scopeMatch = draftScopeMatch

// GET — the scope's units from draft.units: its own rows, else the set it inherits (`inherited: true`).
export async function GET(req: NextRequest, { params }: Params) {
  const { id } = await params
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'products:read')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  const draftId = await productDraftIdFor(req, id, admin.adminId)

  const variantId = req.nextUrl.searchParams.get('variant_id')
  const subVariantId = req.nextUrl.searchParams.get('sub_variant_id')

  const raw = await getAllDraftUnits(draftId)
  // Ensure stable ids
  let changed = false
  const all = raw.map((u: any, i: number) => {
    if (!u.id) {
      changed = true
      return { ...u, id: `draft-unit-${i}` }
    }
    return u
  })
  if (changed) {
    await query(`UPDATE product_drafts SET units = $2::jsonb, updated_at = NOW() WHERE id = $1`, [
      draftId,
      JSON.stringify(all),
    ])
  }

  // Own rows (the draft's, or live ones for a scope the draft never touched), else the set it inherits.
  const view = await draftScopeUnits({ query }, id, all, variantId, subVariantId)
  const base = view.units.find((u: any) => u.is_base) ?? view.units[0] ?? null
  return NextResponse.json({
    units: view.units,
    inherited: view.inherited,
    inherited_from: view.inherited_from,
    rules: base ? [{ unit: (base as any).unit, dimension: (base as any).dimension }] : [],
  })
}

// POST — add a unit for this scope into draft.units JSONB
export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'products:write')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  const draftId = await productDraftIdFor(req, id, admin.adminId)

  const digital = await queryOne<{ is_digital: boolean }>(
    `SELECT COALESCE(NULLIF(d.fields->>'is_digital', '')::boolean, p.is_digital, false) AS is_digital
       FROM products p LEFT JOIN product_drafts d ON d.id = $2::uuid WHERE p.id = $1`,
    [id, draftId]
  )
  if (digital?.is_digital) return NextResponse.json({ error: DIGITAL_UNIT_MESSAGE }, { status: 409 })

  const variantId = req.nextUrl.searchParams.get('variant_id')
  const subVariantId = req.nextUrl.searchParams.get('sub_variant_id')

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: await adminApi('invalidJsonBody') }, { status: 400 })
  const override = body.override === true

  // { action: 'override' }: the scope gets its own set, a copy of the one it inherits.
  if (body.action === 'override') {
    const next = await materializeDraftScope({ query }, id, await getAllDraftUnits(draftId), variantId, subVariantId)
    const locked = await saveUnits(req, admin, draftId, next)
    if (locked) return locked
    return NextResponse.json({ units: next.filter((u: any) => !u._cleared && scopeMatch(u, variantId, subVariantId)), inherited: false })
  }

  if (isPackCalledUnit(body.unit, body.factor)) return NextResponse.json({ error: await adminApi('packCalledUnit') }, { status: 400 })

  // Block a base-unit change when stock recorded under the current unit would be
  // reinterpreted — unless the admin overrides (which schedules a stock wipe on publish).
  if (body.is_base && !override) {
    const live = await liveBaseUnit(id, variantId || null, subVariantId || null)
    if (live) {
      const reason = await assertUnitChangeAllowed(
        { query },
        {
          productId: id,
          variantId: variantId || null,
          subVariantId: subVariantId || null,
          label: live.display_label || live.unit,
        },
        changedUnitFields({ factor: body.factor, dimension: body.dimension, qty_step: body.qty_step }, live)
      )
      if (reason) return NextResponse.json({ error: reason, canOverride: true }, { status: 409 })
    }
  }

  // The scope's whole set goes into the draft first, so the new unit joins it rather than replacing it.
  const all = await materializeDraftScope({ query }, id, await getAllDraftUnits(draftId), variantId, subVariantId)
  const newUnit = {
    ...body,
    override: undefined,
    ...(override ? { _reset_stock_on_publish: true } : {}),
    id: `draft-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    variant_id: variantId || null,
    sub_variant_id: subVariantId || null,
  }

  let updated: any[]
  if (body.is_base) {
    // Replace existing base unit in this scope
    const idx = all.findIndex((u: any) => u.is_base && scopeMatch(u, variantId, subVariantId))
    if (idx >= 0) {
      updated = [...all]
      updated[idx] = newUnit
    } else updated = [...all, newUnit]
  } else {
    // Same name in the scope: replace it rather than add a second row.
    const name = String(body.unit ?? '').trim().toLowerCase()
    const idx = all.findIndex(
      (u: any) => !u._cleared && scopeMatch(u, variantId, subVariantId) && String(u.unit ?? '').toLowerCase() === name
    )
    updated = idx >= 0 ? all.map((u: any, i: number) => (i === idx ? { ...newUnit, is_base: !!u.is_base } : u)) : [...all, newUnit]
  }

  const locked = await saveUnits(req, admin, draftId, updated)
  if (locked) return locked
  return NextResponse.json({ success: true, unit: newUnit })
}

// DELETE — remove a unit by id from draft.units
export async function DELETE(req: NextRequest, { params }: Params) {
  const { id } = await params
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'products:write')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  const draftId = await productDraftIdFor(req, id, admin.adminId)

  const variantId = req.nextUrl.searchParams.get('variant_id')
  const subVariantId = req.nextUrl.searchParams.get('sub_variant_id')
  const delBody = await req.json().catch(() => null)

  // { reset: true }: the variant or sub-variant drops its own set and inherits again.
  if (delBody?.reset === true) {
    if (!variantId && !subVariantId) return NextResponse.json({ error: await adminApi('invalidRequest') }, { status: 400 })
    const override = delBody.override === true
    if (!override && liveId(variantId) && liveId(subVariantId)) {
      const own = await queryOne<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM product_units
          WHERE ${subVariantId ? 'sub_variant_id = $1' : 'variant_id = $1 AND sub_variant_id IS NULL'}`,
        [subVariantId || variantId]
      )
      if (own?.n) {
        const reason = await assertUnitChangeAllowed(
          { query },
          { productId: id, variantId: variantId || null, subVariantId: subVariantId || null },
          { remove: true }
        )
        if (reason) return NextResponse.json({ error: reason, canOverride: true }, { status: 409 })
      }
    }
    const all = await getAllDraftUnits(draftId)
    const next = [
      ...all.filter((u: any) => !scopeMatch(u, variantId, subVariantId)),
      {
        _cleared: true,
        ...(override ? { _reset_stock_on_publish: true } : {}),
        id: `cleared-${Date.now()}`,
        variant_id: variantId || null,
        sub_variant_id: subVariantId || null,
      },
    ]
    const locked = await saveUnits(req, admin, draftId, next)
    if (locked) return locked
    const view = await draftScopeUnits({ query }, id, next, variantId, subVariantId)
    return NextResponse.json({ success: true, ...view })
  }

  if (!delBody?.unitId) return NextResponse.json({ error: 'unitId required' }, { status: 400 })
  const { unitId } = delBody
  // A unit shown from live rows isn't in the draft yet: bring the scope's set in (live ids kept), then drop it.
  let all = await getAllDraftUnits(draftId)
  if (!all.some((u: any) => u.id === unitId)) all = await materializeDraftScope({ query }, id, all, variantId, subVariantId)
  const updated = all.filter((u: any) => u.id !== unitId)

  const locked = await saveUnits(req, admin, draftId, updated)
  if (locked) return locked
  return NextResponse.json({ success: true })
}
