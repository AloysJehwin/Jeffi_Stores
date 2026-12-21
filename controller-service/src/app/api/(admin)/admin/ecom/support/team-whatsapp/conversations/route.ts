import { NextRequest, NextResponse } from 'next/server'
import { supportGate } from '@controller/lib/owner-support/access'
import { listConversations } from '@controller/lib/team-whatsapp/store'
import { TEAM_WA_VIEWS, type TeamWaView } from '@controller/lib/team-whatsapp/types'

export const dynamic = 'force-dynamic'

// The Team WhatsApp inbox: one page of chats for a view (?view, ?q, ?cursor), plus every view's count.
export async function GET(request: NextRequest) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const sp = request.nextUrl.searchParams
  const view = (TEAM_WA_VIEWS as readonly string[]).includes(sp.get('view') ?? '') ? (sp.get('view') as TeamWaView) : 'open'
  const q = (sp.get('q') ?? '').trim().slice(0, 120) || null
  return NextResponse.json(await listConversations({ view, me: { id: p.controllerUserId, role: p.role }, q, cursor: sp.get('cursor') }))
}
