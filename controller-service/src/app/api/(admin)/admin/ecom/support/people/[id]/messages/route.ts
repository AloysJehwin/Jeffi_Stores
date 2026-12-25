import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { controllerApi } from '@/lib/i18n/api-text'
import { HISTORY_PAGE, readHistoryQuery } from '@/lib/shared/chat-history'
import { supportGate } from '@controller/lib/owner-support/access'
import { getPerson, personTimeline } from '@controller/lib/owner-support/inbox'
import { INBOX_CHANNELS } from '@controller/lib/owner-support/inbox-types'
import type { SupportChannel } from '@controller/lib/owner-support/types'

export const dynamic = 'force-dynamic'

const uuid = z.string().uuid()
type Ctx = { params: Promise<{ id: string }> }

/** A page of the person's messages from both tables (?limit, ?before=<oldest held id>, ?channel). Reading marks nothing. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const sp = request.nextUrl.searchParams
  const q = readHistoryQuery(sp)
  if (q === 'bad') return NextResponse.json({ error: 'Invalid query' }, { status: 400 })
  const ch = sp.get('channel')
  if (ch && !(INBOX_CHANNELS as readonly string[]).includes(ch)) return NextResponse.json({ error: await controllerApi('unknownChannel') }, { status: 400 })
  const person = uuid.safeParse(id).success ? await getPerson(id) : null
  if (!person) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  return NextResponse.json(await personTimeline(person, q ?? { before: null, limit: HISTORY_PAGE }, (ch as SupportChannel | null) || null))
}
