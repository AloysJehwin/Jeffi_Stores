import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { askAboutUnavailableItem } from '@/lib/orders/ask-unavailable'
import { marketplaceRefusalFor } from '@/lib/marketplace/order-guard'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; itemId: string }> }) {
  const { id, itemId } = await params
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'orders:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const mpRefusal = await marketplaceRefusalFor(id, 'ask_unavailable')
  if (mpRefusal) return NextResponse.json({ error: mpRefusal }, { status: 409 })
  const r = await askAboutUnavailableItem(id, itemId)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ success: true, channels: r.channels })
}
