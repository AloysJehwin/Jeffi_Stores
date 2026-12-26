import { NextRequest, NextResponse } from 'next/server'
import { supportGate } from '@controller/lib/owner-support/access'
import { listPeople } from '@controller/lib/owner-support/inbox'
import { INBOX_CHANNELS, INBOX_VIEWS, type InboxView } from '@controller/lib/owner-support/inbox-types'
import type { SupportChannel } from '@controller/lib/owner-support/types'

export const dynamic = 'force-dynamic'

// The one Support inbox: a page of people (owners and Team WhatsApp chats joined, each person once) for a view
// (?view, ?channel, ?q, ?cursor), unread first, then newest, plus the counted views under the same search and channel.
export async function GET(request: NextRequest) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const sp = request.nextUrl.searchParams
  const view = (INBOX_VIEWS as readonly string[]).includes(sp.get('view') ?? '') ? (sp.get('view') as InboxView) : 'open'
  const channel = (INBOX_CHANNELS as readonly string[]).includes(sp.get('channel') ?? '') ? (sp.get('channel') as SupportChannel) : null
  const q = (sp.get('q') ?? '').trim().slice(0, 120) || null
  return NextResponse.json(await listPeople({ view, channel, q, cursor: sp.get('cursor'), me: { id: p.controllerUserId, role: p.role } }))
}
