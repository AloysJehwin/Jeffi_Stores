import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { adminApi } from '@/lib/i18n/api-text'
import { onDemandQuery, onDemandSource, translateOnDemand } from '@/lib/i18n/content/on-demand'

export const dynamic = 'force-dynamic'

// GET ?kind=&id=&locale= : a buyer's note or message in the staff member's language, when they ask for it.
export async function GET(request: NextRequest) {
  const q = onDemandQuery(new URL(request.url).searchParams)
  const admin = await requireAdminScope(request, q?.kind === 'quotation_note' ? 'quotations:read' : 'business_rfqs:read')
  if (admin instanceof NextResponse) return admin
  if (!q) return NextResponse.json({ error: await adminApi('invalidRequest') }, { status: 400 })

  const source = await onDemandSource(q.kind, q.id)
  if (!source) return NextResponse.json({ error: await adminApi('notFound'), code: 'NOT_FOUND' }, { status: 404 })
  const text = await translateOnDemand(source.text, q.locale)
  if (!text) return NextResponse.json({ error: await adminApi('translateFailed') }, { status: 502 })
  return NextResponse.json({ text })
}
