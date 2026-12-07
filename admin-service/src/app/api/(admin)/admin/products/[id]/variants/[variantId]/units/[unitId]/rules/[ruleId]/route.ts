import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, query } from '@/lib/shared/db'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

interface Params {
  params: Promise<{ id: string; variantId: string; unitId: string; ruleId: string }>
}

async function ensureRule(productId: string, variantId: string, unitId: string, ruleId: string) {
  const row = await queryOne<{ id: string }>(
    `SELECT r.id FROM product_unit_rules r
     JOIN product_units pu ON pu.id = r.product_unit_id
     JOIN product_variants pv ON pv.id = pu.variant_id
     WHERE r.id = $1 AND pu.id = $2 AND pu.variant_id = $3 AND pv.product_id = $4`,
    [ruleId, unitId, variantId, productId]
  )
  return !!row
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const { id, variantId, unitId, ruleId } = await params
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'products:write')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  if (!(await ensureRule(id, variantId, unitId, ruleId))) {
    return NextResponse.json({ error: await adminApi('ruleNotFound') }, { status: 404 })
  }

  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: await adminApi('invalidJson') }, { status: 400 })

  const updates: string[] = []
  const vals: unknown[] = []
  let i = 1
  if (body.config !== undefined) {
    updates.push(`config = $${i++}`)
    vals.push(JSON.stringify(body.config))
  }
  if (body.is_active !== undefined) {
    updates.push(`is_active = $${i++}`)
    vals.push(!!body.is_active)
  }
  if (body.priority !== undefined) {
    updates.push(`priority = $${i++}`)
    vals.push(Number(body.priority))
  }
  if (updates.length === 0) {
    return NextResponse.json({ error: await adminApi('noFieldsToUpdate') }, { status: 400 })
  }
  vals.push(ruleId)
  const updated = await queryOne(
    `UPDATE product_unit_rules SET ${updates.join(', ')} WHERE id = $${i} RETURNING *`,
    vals
  )
  return NextResponse.json({ rule: updated })
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const { id, variantId, unitId, ruleId } = await params
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'products:write')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  if (!(await ensureRule(id, variantId, unitId, ruleId))) {
    return NextResponse.json({ error: await adminApi('ruleNotFound') }, { status: 404 })
  }
  await query(`DELETE FROM product_unit_rules WHERE id = $1`, [ruleId])
  return NextResponse.json({ ok: true })
}
