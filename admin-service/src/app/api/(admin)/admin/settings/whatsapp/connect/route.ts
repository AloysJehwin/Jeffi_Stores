import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { WhatsAppConnectError, connectWhatsApp, disconnectWhatsApp, whatsappConnection } from '@/lib/messaging/meta-connect'
import { platformOwner } from '../gate'

export const dynamic = 'force-dynamic'

// Connect the store's own number (Embedded Signup result) / disconnect it. Credentials are stored encrypted, never returned.

const ConnectSchema = z.object({
  code: z.string().trim().min(8).max(2000),
  wabaId: z.string().regex(/^\d{5,30}$/),
  phoneNumberId: z.string().regex(/^\d{5,30}$/),
  mode: z.enum(['coexistence', 'cloud']),
  pin: z.string().regex(/^\d{6}$/).optional(),
})

const fail = (e: unknown) => {
  if (e instanceof WhatsAppConnectError) return NextResponse.json({ error: e.message }, { status: e.status })
  return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not update WhatsApp' }, { status: 500 })
}

export async function POST(request: NextRequest) {
  const g = await platformOwner(request, 'settings:write')
  if (g instanceof NextResponse) return g
  const parsed = parseBody(ConnectSchema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    const connection = await connectWhatsApp({ ...parsed.data, tenantId: g.tenantId, adminId: g.admin.adminId, viewer: g.viewer })
    return NextResponse.json({ connection })
  } catch (e) {
    return fail(e)
  }
}

export async function DELETE(request: NextRequest) {
  const g = await platformOwner(request, 'settings:write')
  if (g instanceof NextResponse) return g
  try {
    await disconnectWhatsApp(g.tenantId)
    return NextResponse.json({ connection: await whatsappConnection(g.tenantId, g.viewer) })
  } catch (e) {
    return fail(e)
  }
}
