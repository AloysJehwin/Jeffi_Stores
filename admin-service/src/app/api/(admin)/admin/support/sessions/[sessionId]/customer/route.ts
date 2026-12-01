import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { adminChat } from '@/lib/support/http'
import { getSessionRow } from '@/lib/support/sessions'
import { buildOpsContext } from '@/lib/support/inbox/context'
import { linkOrCreateCustomer } from '@/lib/support/inbox/customer'
import { inboxErrorResponse } from '@/lib/support/inbox/errors'

export const dynamic = 'force-dynamic'

const schema = z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(255).nullish() })

// Create (or link) the customer account for the chat's phone number.
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  try {
    const ctx = await adminChat(request, sessionId, 'customers:write')
    if (ctx instanceof NextResponse) return ctx
    const parsed = parseBody(schema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    await linkOrCreateCustomer(ctx.session, parsed.data)
    const session = (await getSessionRow(sessionId)) ?? ctx.session
    return NextResponse.json({ context: await buildOpsContext(session) })
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[support] customer POST', err)
    return NextResponse.json({ error: 'Could not save the customer' }, { status: 500 })
  }
}
