import { NextRequest, NextResponse } from 'next/server'
import { WhatsAppConnectError, resyncTemplates, whatsappConnection } from '@/lib/messaging/meta-connect'
import { platformOwner } from '../gate'

export const dynamic = 'force-dynamic'

// Resubmit the inbox templates to the store's own WhatsApp account (rejected or missing ones).
export async function POST(request: NextRequest) {
  const g = await platformOwner(request, 'settings:write')
  if (g instanceof NextResponse) return g
  const connection = await whatsappConnection(g.tenantId, g.viewer)
  if (!connection.connected) return NextResponse.json({ error: 'Connect a WhatsApp number first.' }, { status: 409 })
  try {
    await resyncTemplates(g.tenantId)
  } catch (e) {
    const status = e instanceof WhatsAppConnectError ? e.status : 502
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Template sync failed' }, { status })
  }
  return NextResponse.json({ connection: await whatsappConnection(g.tenantId, g.viewer) })
}
