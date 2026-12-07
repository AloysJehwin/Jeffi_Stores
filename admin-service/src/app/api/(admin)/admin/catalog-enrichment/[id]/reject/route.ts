import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { query, queryOne } from '@/lib/shared/db'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'catalog_enrichment:write')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }

  const row = await queryOne<{ id: string; status: string }>(
    `SELECT id::text, status FROM product_ai_enrichment_log WHERE id = $1::uuid`,
    [id]
  )
  if (!row) return NextResponse.json({ error: await adminApi('enrichmentNotFound') }, { status: 404 })
  if (row.status !== 'proposed') {
    return NextResponse.json({ error: await adminApi('already', { status: String(row.status) }) }, { status: 400 })
  }

  await query(
    `UPDATE product_ai_enrichment_log
        SET status = 'rejected', decided_at = NOW(), decided_by_admin_id = $1::uuid
      WHERE id = $2::uuid`,
    [admin.adminId, id]
  )
  return NextResponse.json({ ok: true, status: 'rejected' })
}
