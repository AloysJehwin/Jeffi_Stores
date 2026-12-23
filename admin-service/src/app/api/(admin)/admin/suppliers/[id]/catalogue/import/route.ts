import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { queryMany, queryOne, withTransaction } from '@/lib/shared/db'
import { adminApi } from '@/lib/i18n/api-text'
import { parseCatalogueCsv } from '@/lib/purchasing/catalogue-csv'
import { applyImport, planImport } from '@/lib/purchasing/catalogue-import'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_BYTES = 2_000_000

/** A supplier price list as CSV: { csv } previews what it would change, { csv, apply: true } makes the changes. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'inventory:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const body = await request.json().catch(() => null)
  if (!body || typeof body.csv !== 'string') return NextResponse.json({ error: await adminApi('invalidJson') }, { status: 400 })
  if (body.csv.length > MAX_BYTES)
    return NextResponse.json({ error: await adminApi('catalogueImportFatal', { reason: 'tooMany' }), fatal: 'tooMany' }, { status: 400 })
  const { lines, fatal } = parseCatalogueCsv(body.csv)
  if (fatal) return NextResponse.json({ error: await adminApi('catalogueImportFatal', { reason: fatal }), fatal }, { status: 400 })

  try {
    if (!UUID.test(id) || !(await queryOne(`SELECT id FROM suppliers WHERE id = $1`, [id])))
      return NextResponse.json({ error: await adminApi('supplierNotFound') }, { status: 404 })
    if (body.apply !== true) {
      const { planned, counts } = await planImport((sql, p) => queryMany(sql, p), id, lines)
      return NextResponse.json({ planned, counts })
    }
    // Planned again inside the transaction, so the changes match the rows as they are now.
    const result = await withTransaction(async client => {
      const plan = await planImport(async (sql, p) => (await client.query(sql, p)).rows, id, lines)
      return { planned: plan.planned, counts: plan.counts, ...(await applyImport(client, id, plan.actions)) }
    })
    return NextResponse.json({ success: true, ...result })
  } catch (err) {
    console.error('[supplier catalogue import]', err)
    return NextResponse.json({ error: await adminApi('internalServerError') }, { status: 500 })
  }
}
