import { NextRequest, NextResponse } from 'next/server'
import { whatsappConnection } from '@/lib/messaging/meta-connect'
import { getInboxSettings } from '@/lib/support/inbox-settings'
import { platformOwner } from './gate'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const g = await platformOwner(request, 'settings:read')
  if (g instanceof NextResponse) return g
  const [connection, settings] = await Promise.all([whatsappConnection(g.tenantId, g.viewer), getInboxSettings()])
  return NextResponse.json({ connection, settings })
}
