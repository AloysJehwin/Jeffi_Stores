import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { adminFor } from '@/lib/support/http'
import { findOrCreateWhatsAppChat, sendTemplateToChat } from '@/lib/support/inbox/chat'
import { inboxErrorResponse } from '@/lib/support/inbox/errors'

export const dynamic = 'force-dynamic'

const schema = z.object({
  phone: z.string().trim().min(5).max(24),
  name: z.string().trim().max(120).nullish(),
  slug: z.string().min(1).max(120),
  variables: z.record(z.string(), z.string().max(1000)).default({}),
})

// Start a WhatsApp conversation with a number: its open chat (or a new one) gets an approved template.
export async function POST(request: NextRequest) {
  try {
    const admin = await adminFor(request, 'customers:write')
    if (admin instanceof NextResponse) return admin
    const parsed = parseBody(schema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const { session } = await findOrCreateWhatsAppChat({ phone: parsed.data.phone, name: parsed.data.name })
    await sendTemplateToChat(session, { adminId: admin.adminId }, { slug: parsed.data.slug, variables: parsed.data.variables })
    return NextResponse.json({ sessionId: session.id })
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[support] new-chat POST', err)
    return NextResponse.json({ error: 'Could not start the chat' }, { status: 500 })
  }
}
