import { NextRequest, NextResponse } from 'next/server'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { touchVisitor } from '@/lib/support/presence'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

// Presence beat from the support page while no open chat is on screen (an open chat beats its own
// heartbeat route).
async function post(request: NextRequest) {
  try {
    const user = await authenticateAnyUser(request)
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const body = await request.json().catch(() => null)
    const at = await touchVisitor(user.userId, { leaving: body?.leaving === true })
    return NextResponse.json({ ok: true, at })
  } catch (err) {
    console.error('[support] presence POST', err)
    return NextResponse.json({ error: 'Failed' }, { status: 500 })
  }
}

export const POST = withApiErrors(post)
