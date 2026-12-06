import { NextRequest, NextResponse } from 'next/server'
import { supportGate } from '@controller/lib/owner-support/access'
import { loadTenant360 } from '@controller/lib/owner-support/tenant360'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

/** Tenant 360 for the inbox's info pane (the same data the full page renders). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const data = await loadTenant360(id)
  if (!data) return NextResponse.json({ error: await controllerApi('storeNotFound') }, { status: 404 })
  return NextResponse.json(data)
}
