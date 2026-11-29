import { NextRequest, NextResponse } from 'next/server'
import { supportGate } from '@controller/lib/owner-support/access'
import { listConversations } from '@controller/lib/owner-support/store'
import { SUPPORT_CHANNELS, SUPPORT_VIEWS, type SupportChannel, type SupportView } from '@controller/lib/owner-support/types'

export const dynamic = 'force-dynamic'

// The controller's owner inbox: one page of conversations for a view, plus the view counts.
export async function GET(request: NextRequest) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const sp = request.nextUrl.searchParams
  const view = (SUPPORT_VIEWS as readonly string[]).includes(sp.get('view') ?? '') ? (sp.get('view') as SupportView) : 'open'
  const channel = (SUPPORT_CHANNELS as readonly string[]).includes(sp.get('channel') ?? '') ? (sp.get('channel') as SupportChannel) : null
  const tenantId = /^[0-9a-f-]{36}$/i.test(sp.get('tenantId') ?? '') ? sp.get('tenantId') : null
  const q = (sp.get('q') ?? '').trim().slice(0, 120) || null
  return NextResponse.json(await listConversations({ view, me: p.controllerUserId, q, channel, tenantId, cursor: sp.get('cursor') }))
}
