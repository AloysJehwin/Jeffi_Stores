import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, query, queryMany } from '@/lib/shared/db'
import { assertUnitChangeAllowed, changedUnitFields } from '@/lib/catalog/selling-unit'
import { DIGITAL_UNIT_MESSAGE } from '@/lib/catalog/digital-units'
import { actorOf, draftLockResponse, epochFrom, withDraftWrite } from '@/lib/admin/draft-locks'
import { productDraftIdFor } from '@/lib/catalog/product-draft-id'
import { adminApi } from '@/lib/i18n/api-text'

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

// Live base unit at a scope, or null. Used to detect a real base-unit CHANGE so
// the block only fires when load-bearing fields differ from what stock was recorded under.
// Draft-only variants/sub-variants carry non-UUID ids (draft-sv-..., temp-...); they have no
// live product_units rows, and casting them to uuid would throw.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const liveId = (v: string | null) => !v || UUID_RE.test(v)

async function liveBaseUnit(productId: string, variantId: string | null, subVariantId: string | null) {
  if (!liveId(variantId) || !liveId(subVariantId)) return null
  return queryOne<{ unit: string; factor: string; dimension: string; qty_step: string; display_label: string | null }>(
    `SELECT unit, factor::text, dimension, qty_step::text, display_label
       FROM product_units
      WHERE product_id = $1 AND is_base = true
        AND variant_id IS NOT DISTINCT FROM $2::uuid
        AND sub_variant_id IS NOT DISTINCT FROM $3::uuid
      LIMIT 1`,
    [productId, variantId, subVariantId]
  )
}

async function getAllDraftUnits(draftId: string | null): Promise<any[]> {
  if (!draftId) return []
  const row = await queryOne<{ units: any[] }>(`SELECT units FROM product_drafts WHERE id = $1`, [draftId])
  return Array.isArray(row?.units) ? row!.units : []
}

function scopeMatch(u: any, variantId: string | null, subVariantId: string | null): boolean {
  if (subVariantId) return u.sub_variant_id === subVariantId
  if (variantId) return u.variant_id === variantId && !u.sub_variant_id
  return !u.variant_id && !u.sub_variant_id
}

// GET — return units for this scope from draft.units JSONB,
// falling back to live product_units if the draft has none for this scope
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

  let units = all.filter((u: any) => !u._cleared && scopeMatch(u, variantId, subVariantId))
  const wasCleared = all.some((u: any) => u._cleared && scopeMatch(u, variantId, subVariantId))

  // Only fall back to live product_units if this scope was never touched in the draft
  if (units.length === 0 && !wasCleared && liveId(variantId) && liveId(subVariantId)) {
    const liveUnits = await queryMany(
      `SELECT * FROM product_units WHERE product_id = $1
       AND ($2::uuid IS NULL OR variant_id = $2::uuid)
       AND ($3::uuid IS NULL OR sub_variant_id = $3::uuid)
       AND ($2::uuid IS NOT NULL OR variant_id IS NULL)
       AND ($3::uuid IS NOT NULL OR sub_variant_id IS NULL)`,
      [id, variantId || null, subVariantId || null]
    )
    units = liveUnits
  }

  const base = units.find((u: any) => u.is_base) ?? null
  return NextResponse.json({
    units,
    inherited: false,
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

  const all = await getAllDraftUnits(draftId)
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
    updated = [...all, newUnit]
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

  const delBody = await req.json().catch(() => null)
  if (!delBody?.unitId) return NextResponse.json({ error: 'unitId required' }, { status: 400 })
  const { unitId } = delBody
  const all = await getAllDraftUnits(draftId)
  const updated = all.filter((u: any) => u.id !== unitId)

  const locked = await saveUnits(req, admin, draftId, updated)
  if (locked) return locked
  return NextResponse.json({ success: true })
}
