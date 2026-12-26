import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany, queryOne, query, withTransaction } from '@/lib/shared/db'
import { isDigitalProduct } from '@/lib/catalog/digital-guard'
import {
  validateSerializedUnitStep,
  assertUnitChangeAllowed,
  changedUnitFields,
  isPackCalledUnit,
  validateUnitQuantityBounds,
} from '@/lib/catalog/selling-unit'
import { adminApi } from '@/lib/i18n/api-text'
import { inheritedUnits, overrideUnits, resetUnits } from '@/lib/catalog/unit-scope'
import { unitScopeSql } from '@jeffi/api-contracts/src/selling-units'

export const dynamic = 'force-dynamic'

interface Params {
  params: Promise<{ id: string; variantId: string }>
}

async function ensureVariant(productId: string, variantId: string) {
  const row = await queryOne<{ id: string }>(`SELECT id FROM product_variants WHERE id = $1 AND product_id = $2`, [
    variantId,
    productId,
  ])
  return !!row
}

export async function GET(request: NextRequest, { params }: Params) {
  const { id, variantId } = await params
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'products:read')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }

  if (!(await ensureVariant(id, variantId))) {
    return NextResponse.json({ error: await adminApi('variantNotFound') }, { status: 404 })
  }

  const variantUnits = await queryMany(
    `SELECT id, product_id, variant_id, sub_variant_id, unit, factor, dimension, conversion_meta,
            is_base, display_label, notes, min_qty, max_qty, qty_step,
            created_at, updated_at
     FROM product_units
     WHERE variant_id = $1 AND sub_variant_id IS NULL
     ORDER BY is_base DESC, factor ASC, unit ASC`,
    [variantId]
  )

  // No rows of its own: the variant sells in the product's set.
  const inherited = variantUnits.length === 0
  const units = inherited ? (await inheritedUnits({ query }, { productId: id, variantId })).units : variantUnits
  const unitIds = units.map(u => u.id)
  const rules = unitIds.length
    ? await queryMany(
        `SELECT id, product_unit_id, rule_type, config, is_active, priority, created_at
         FROM product_unit_rules
         WHERE product_unit_id = ANY($1::uuid[])
         ORDER BY priority ASC`,
        [unitIds]
      )
    : []

  return NextResponse.json({ units, rules, inherited, inherited_from: inherited && units.length ? 'product' : null })
}

export async function POST(request: NextRequest, { params }: Params) {
  const { id, variantId } = await params
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'products:write')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }

  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: await adminApi('invalidJson') }, { status: 400 })

  if (await isDigitalProduct(id))
    return NextResponse.json({ error: await adminApi('digitalProductsCannotHaveVariants') }, { status: 409 })

  // { action: 'override' }: the variant gets its own set, a copy of the product's.
  if (body.action === 'override') {
    if (!(await ensureVariant(id, variantId))) {
      return NextResponse.json({ error: await adminApi('variantNotFound') }, { status: 404 })
    }
    const units = await withTransaction(client => overrideUnits(client, { productId: id, variantId }))
    return NextResponse.json({ units, inherited: false })
  }

  const unit = String(body.unit || '').trim()
  const factor = Number(body.factor)
  if (!unit) return NextResponse.json({ error: await adminApi('unitIsRequired') }, { status: 400 })
  if (!Number.isFinite(factor) || factor <= 0) {
    return NextResponse.json({ error: await adminApi('factorMustBeAPositiveNumber') }, { status: 400 })
  }
  if (isPackCalledUnit(unit, factor)) return NextResponse.json({ error: await adminApi('packCalledUnit') }, { status: 400 })

  if (!(await ensureVariant(id, variantId))) {
    return NextResponse.json({ error: await adminApi('variantNotFound') }, { status: 404 })
  }

  const isBase = !!body.is_base
  const displayLabel = body.display_label ? String(body.display_label).slice(0, 80) : null
  const notes = body.notes ? String(body.notes).slice(0, 500) : null
  const allowedDimensions = ['count', 'length', 'area', 'volume', 'weight', 'custom']
  const dimension = allowedDimensions.includes(body.dimension) ? body.dimension : 'count'
  const conversionMeta = body.conversion_meta != null ? body.conversion_meta : null
  const minQty =
    body.min_qty != null && Number.isFinite(Number(body.min_qty)) && Number(body.min_qty) > 0 ? Number(body.min_qty) : 1
  const maxQty =
    body.max_qty != null && Number.isFinite(Number(body.max_qty)) && Number(body.max_qty) >= minQty
      ? Number(body.max_qty)
      : null
  const qtyStep =
    body.qty_step != null && Number.isFinite(Number(body.qty_step)) && Number(body.qty_step) > 0
      ? Number(body.qty_step)
      : 1

  // min/max must be reachable multiples of qty_step, or the advertised bounds
  // describe quantities nobody can actually order.
  const boundsErr = validateUnitQuantityBounds({ qty_step: qtyStep, min_qty: minQty, max_qty: maxQty })
  if (boundsErr) return NextResponse.json({ error: boundsErr }, { status: 400 })

  // Serialized products need a whole-number qty_step so each step maps to one serial.
  const serialRow = await queryOne<{ serialized: boolean }>(`SELECT serialized FROM products WHERE id = $1`, [id])
  if (serialRow?.serialized) {
    const stepErr = validateSerializedUnitStep(qtyStep)
    if (stepErr) return NextResponse.json({ error: stepErr }, { status: 400 })
  }

  // An upsert on an existing unit overwrites factor/dimension/qty_step, so it is a
  // change like any other — refuse it when stock was recorded under the old values.
  // Checked against the set in force: an inherited unit of that name is copied in below.
  const existingUnit = await queryOne<{ unit: string; factor: string; dimension: string; qty_step: string }>(
    `SELECT unit, factor::text, dimension, qty_step::text FROM product_units pu
      WHERE ${unitScopeSql('pu', '$1', '$2', 'NULL')} AND pu.unit = $3`,
    [id, variantId, unit]
  )
  if (existingUnit) {
    const guardErr = await assertUnitChangeAllowed(
      { query },
      { productId: id, variantId: variantId, subVariantId: null, label: unit },
      changedUnitFields({ factor, dimension, qty_step: qtyStep }, existingUnit)
    )
    if (guardErr) return NextResponse.json({ error: guardErr }, { status: 409 })
  }

  try {
    const upserted = await withTransaction(async client => {
      // A first own unit starts from a copy of the product's set, so the rest of that set stays on sale.
      await overrideUnits(client, { productId: id, variantId })
      if (isBase) {
        await client.query(`UPDATE product_units SET is_base = FALSE WHERE variant_id = $1 AND sub_variant_id IS NULL`, [variantId])
      }
      const res = await client.query(
        `INSERT INTO product_units (
           product_id, variant_id, unit, factor, dimension, conversion_meta,
           is_base, display_label, notes, min_qty, max_qty, qty_step
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (variant_id, unit) WHERE variant_id IS NOT NULL AND sub_variant_id IS NULL
         DO UPDATE SET
           factor = EXCLUDED.factor,
           dimension = EXCLUDED.dimension,
           conversion_meta = EXCLUDED.conversion_meta,
           is_base = EXCLUDED.is_base,
           display_label = EXCLUDED.display_label,
           notes = EXCLUDED.notes,
           min_qty = EXCLUDED.min_qty,
           max_qty = EXCLUDED.max_qty,
           qty_step = EXCLUDED.qty_step,
           updated_at = NOW()
         RETURNING *`,
        [
          id,
          variantId,
          unit,
          factor,
          dimension,
          conversionMeta ? JSON.stringify(conversionMeta) : null,
          isBase,
          displayLabel,
          notes,
          minQty,
          maxQty,
          qtyStep,
        ]
      )
      const row = res.rows[0]
      if (isBase) {
        await client.query(`UPDATE product_variants SET sell_unit_id = $1 WHERE id = $2`, [row.id, variantId])
      }
      return row
    })
    return NextResponse.json({ unit: upserted })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unknown error'
    if (msg.includes('uniq_product_units_one_base_per_variant')) {
      return NextResponse.json({ error: 'A base unit already exists for this variant' }, { status: 409 })
    }
    return NextResponse.json({ error: await adminApi('failedToCreateUnit') }, { status: 500 })
  }
}

// Drops the variant's own set: it sells in the product's units again.
export async function DELETE(request: NextRequest, { params }: Params) {
  const { id, variantId } = await params
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'products:write')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  if (!(await ensureVariant(id, variantId))) {
    return NextResponse.json({ error: await adminApi('variantNotFound') }, { status: 404 })
  }
  const scope = { productId: id, variantId }
  const err = await withTransaction(client => resetUnits(client, scope))
  if (err) return NextResponse.json({ error: err }, { status: 409 })
  const { units } = await inheritedUnits({ query }, scope)
  return NextResponse.json({ units, inherited: true, inherited_from: units.length ? 'product' : null })
}
