import { NextRequest, NextResponse } from 'next/server'
import { proxyAdminDocs } from '@/lib/documents/proxy'
import { requireAdminScope } from '@/lib/auth/jwt'
import { queryOne } from '@/lib/shared/db'
import { isRecordId } from '@/lib/admin/record-id'

export const dynamic = 'force-dynamic'

// An issued invoice's open amendment draft, if any: its page links to that draft instead of offering a new one.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'invoices:read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!isRecordId(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  try {
    const draft = await queryOne<{ id: string; order_number: string }>(
      `SELECT id::text AS id, order_number FROM orders WHERE draft_of_id = $1 LIMIT 1`,
      [id]
    )
    return NextResponse.json({ draft: draft ?? null })
  } catch (err) {
    console.error('[invoices/amendment-draft]', err)
    return NextResponse.json({ error: 'Failed to load the amendment draft' }, { status: 500 })
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return proxyAdminDocs(request, `/admin/invoices/${id}/amendment-draft`, 'invoices:write')
}
