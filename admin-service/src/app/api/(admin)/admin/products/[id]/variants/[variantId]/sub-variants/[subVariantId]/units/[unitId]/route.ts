import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, withTransaction, query } from '@/lib/shared/db'
import {
  assertUnitChangeAllowed,
  validateSerializedUnitStep,
  changedUnitFields,
  isPackCalledUnit,
  validateUnitQuantityBounds,
} from '@/lib/catalog/selling-unit'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

interface Params {
  params: Promise<{ id: string; variantId: string; subVariantId: string; unitId: string }>
}

async function ensureUnitOwnership(unitId: string, subVariantId: string) {
  return queryOne<{
    id: string
    unit: string
    is_base: boolean
    product_id: string
    variant_id: string | null
    factor: string
    dimension: string
    qty_step: string
    min_qty: string
    max_qty: string | null
  }>(
    `SELECT id, unit, is_base, product_id, variant_id, factor::text, dimension, qty_step::text, min_qty::text, max_qty::text
       FROM product_units WHERE id = $1 AND sub_variant_id = $2`,
    [unitId, subVariantId]
  )
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const { unitId, subVariantId } = await params
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'products:write')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }

  const existing = await ensureUnitOwnership(unitId, subVariantId)
  if (!existing) return NextResponse.json({ error: await adminApi('unitNotFound') }, { status: 404 })

  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: await adminApi('invalidJson') }, { status: 400 })

  const guardErr = await assertUnitChangeAllowed(
    { query },
    { productId: existing.product_id, variantId: existing.variant_id, subVariantId, label: existing.unit },
    changedUnitFields(body, existing)
  )
  if (guardErr) return NextResponse.json({ error: guardErr }, { status: 409 })

  const updates: string[] = []
  const vals: unknown[] = []
  let i = 1

  if (body.unit !== undefined) {
    const u = String(body.unit).trim()
    if (!u) return NextResponse.json({ error: await adminApi('unitCannotBeEmpty') }, { status: 400 })
    updates.push(`unit = $${i++}`)
    vals.push(u)
  }
  if (body.factor !== undefined) {
    const f = Number(body.factor)
    if (!Number.isFinite(f) || f <= 0) return NextResponse.json({ error: await adminApi('factorMustBePositive') }, { status: 400 })
    updates.push(`factor = $${i++}`)
    vals.push(f)
  }
  if (body.display_label !== undefined) {
    updates.push(`display_label = $${i++}`)
    vals.push(body.display_label ? String(body.display_label).slice(0, 80) : null)
  }
  if (body.notes !== undefined) {
    updates.push(`notes = $${i++}`)
    vals.push(body.notes ? String(body.notes).slice(0, 500) : null)
  }
  if (body.dimension !== undefined) {
    const allowed = ['count', 'length', 'area', 'volume', 'weight', 'custom']
    if (!allowed.includes(body.dimension)) {
      return NextResponse.json({ error: await adminApi('dimensionMustBeOneOf', { value: String(allowed.join(', ')) }) }, { status: 400 })
    }
    updates.push(`dimension = $${i++}`)
    vals.push(body.dimension)
  }
  if (body.conversion_meta !== undefined) {
    if (body.conversion_meta === null) {
      updates.push(`conversion_meta = NULL`)
    } else {
      updates.push(`conversion_meta = $${i++}`)
      vals.push(JSON.stringify(body.conversion_meta))
    }
  }
  if (body.min_qty !== undefined) {
    const v = Number(body.min_qty)
    if (!Number.isFinite(v) || v <= 0) return NextResponse.json({ error: await adminApi('minQtyMustBePositive') }, { status: 400 })
    updates.push(`min_qty = $${i++}`)
    vals.push(v)
  }
  if (body.max_qty !== undefined) {
    if (body.max_qty === null) updates.push(`max_qty = NULL`)
    else {
      const v = Number(body.max_qty)
      if (!Number.isFinite(v) || v <= 0)
        return NextResponse.json({ error: await adminApi('maxQtyMustBePositive') }, { status: 400 })
      updates.push(`max_qty = $${i++}`)
      vals.push(v)
    }
  }
  if (body.qty_step !== undefined) {
    const v = Number(body.qty_step)
    if (!Number.isFinite(v) || v <= 0) return NextResponse.json({ error: await adminApi('qtyStepMustBePositive') }, { status: 400 })
    const serialRow = await queryOne<{ serialized: boolean }>(`SELECT serialized FROM products WHERE id = $1`, [
      existing.product_id,
    ])
    if (serialRow?.serialized) {
      const stepErr = validateSerializedUnitStep(v)
      if (stepErr) return NextResponse.json({ error: stepErr }, { status: 400 })
    }
    updates.push(`qty_step = $${i++}`)
    vals.push(v)
  }

  if (isPackCalledUnit(body.unit ?? existing.unit, body.factor ?? existing.factor))
    return NextResponse.json({ error: await adminApi('packCalledUnit') }, { status: 400 })

  // Validate the MERGED result: a PATCH that moves only one of the three can
  // still leave min/max off the qty_step grid.
  {
    const mergedStep = body.qty_step !== undefined ? Number(body.qty_step) : parseFloat(existing.qty_step ?? '')
    const mergedMin = body.min_qty !== undefined ? Number(body.min_qty) : parseFloat(existing.min_qty ?? '')
    const mergedMax =
      body.max_qty !== undefined
        ? body.max_qty === null
          ? null
          : Number(body.max_qty)
        : existing.max_qty == null
          ? null
          : parseFloat(existing.max_qty)
    if (Number.isFinite(mergedStep) && Number.isFinite(mergedMin)) {
      const boundsErr = validateUnitQuantityBounds({ qty_step: mergedStep, min_qty: mergedMin, max_qty: mergedMax })
      if (boundsErr) return NextResponse.json({ error: boundsErr }, { status: 400 })
    }
  }

  const setBase = body.is_base === true

  try {
    const updated = await withTransaction(async client => {
      if (setBase) {
        await client.query(`UPDATE product_units SET is_base = FALSE WHERE sub_variant_id = $1`, [subVariantId])
        updates.push(`is_base = TRUE`)
      }
      if (updates.length === 0) {
        const cur = await client.query(`SELECT * FROM product_units WHERE id = $1`, [unitId])
        return cur.rows[0]
      }
      updates.push(`updated_at = NOW()`)
      vals.push(unitId)
      const res = await client.query(
        `UPDATE product_units SET ${updates.join(', ')} WHERE id = $${i} RETURNING *`,
        vals
      )
      return res.rows[0]
    })
    return NextResponse.json({ unit: updated })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unknown error'
    if (msg.includes('duplicate key')) {
      return NextResponse.json({ error: await adminApi('aUnitWithThisNameAlreadyExists2') }, { status: 409 })
    }
    return NextResponse.json({ error: 'Failed to update unit' }, { status: 500 })
  }
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { unitId, subVariantId } = await params
  const admin = await authenticateAdmin(_request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'products:write')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }

  const existing = await ensureUnitOwnership(unitId, subVariantId)
  if (!existing) return NextResponse.json({ error: await adminApi('unitNotFound') }, { status: 404 })

  if (existing.is_base) {
    const sibling = await queryOne<{ id: string }>(
      `SELECT id FROM product_units WHERE sub_variant_id = $1 AND id <> $2 LIMIT 1`,
      [subVariantId, unitId]
    )
    if (sibling) {
      return NextResponse.json(
        { error: await adminApi('cannotDeleteTheBaseUnitMakeAnother') },
        { status: 400 }
      )
    }
  }

  const guardErr = await assertUnitChangeAllowed(
    { query },
    { productId: existing.product_id, variantId: existing.variant_id, subVariantId, label: existing.unit },
    { remove: true }
  )
  if (guardErr) return NextResponse.json({ error: guardErr }, { status: 409 })

  await queryOne(`DELETE FROM product_units WHERE id = $1`, [unitId])
  return NextResponse.json({ ok: true })
}
