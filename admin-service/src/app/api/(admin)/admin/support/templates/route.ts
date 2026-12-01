import { NextRequest, NextResponse } from 'next/server'
import { adminFor } from '@/lib/support/http'
import { listInboxTemplates } from '@/lib/support/inbox/templates'
import { inboxErrorResponse } from '@/lib/support/inbox/errors'

export const dynamic = 'force-dynamic'

// WhatsApp templates this store can send from the inbox, with their approval state.
export async function GET(request: NextRequest) {
  try {
    const admin = await adminFor(request, 'customers:read')
    if (admin instanceof NextResponse) return admin
    return NextResponse.json(await listInboxTemplates())
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[support] templates GET', err)
    return NextResponse.json({ error: 'Could not load the templates' }, { status: 500 })
  }
}
