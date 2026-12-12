import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { syncWarehouseToProviders } from '@/lib/warehouses/provider-sync'
import { PROVIDERS } from '@/lib/warehouses/types'

export const dynamic = 'force-dynamic'

/** Re-pushes the warehouse to every connected provider, or to the one named in the body. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'warehouses:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const body = (await request.json().catch(() => ({}))) as { provider?: string }
  const provider = PROVIDERS.find(p => p === body.provider)
  if (body.provider && !provider) return NextResponse.json({ error: 'Unknown provider' }, { status: 400 })
  try {
    return NextResponse.json({ providers: await syncWarehouseToProviders(id, provider ? { providers: [provider] } : {}) })
  } catch (err) {
    console.error('[warehouses sync]', err)
    return NextResponse.json({ error: 'Sync failed' }, { status: 500 })
  }
}
