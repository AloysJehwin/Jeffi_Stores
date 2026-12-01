import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { adminFor, agentRef } from '@/lib/support/http'
import { recordScopes } from '@/lib/support/inbox/send'
import { sendDocumentToRecord } from '@/lib/support/inbox/record'
import { inboxErrorResponse, needScope } from '@/lib/support/inbox/errors'

export const dynamic = 'force-dynamic'

const schema = z.object({ doc: z.enum(['invoice', 'quotation', 'order']), id: z.string().uuid() })

// "Send on WhatsApp" from an order, invoice or quotation page: opens the customer's chat when there is none.
export async function POST(request: NextRequest) {
  try {
    const admin = await adminFor(request, 'customers:write')
    if (admin instanceof NextResponse) return admin
    const parsed = parseBody(schema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    for (const scope of recordScopes({ kind: 'document', ...parsed.data })) {
      const denied = needScope(admin, scope)
      if (denied) return denied
    }
    return NextResponse.json(await sendDocumentToRecord({ admin, agent: await agentRef(admin) }, parsed.data))
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[support] send-document POST', err)
    return NextResponse.json({ error: 'Could not send the document' }, { status: 500 })
  }
}
