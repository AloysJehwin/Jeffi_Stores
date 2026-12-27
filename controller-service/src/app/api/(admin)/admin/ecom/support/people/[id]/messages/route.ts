import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { controllerApi } from '@/lib/i18n/api-text'
import { HISTORY_PAGE, readHistoryQuery } from '@/lib/shared/chat-history'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { getPerson, personTimeline } from '@controller/lib/owner-support/inbox'
import { asksConsent, INBOX_CHANNELS } from '@controller/lib/owner-support/inbox-types'
import { refusal } from '@controller/lib/owner-support/refusal'
import { replyToPerson } from '@controller/lib/owner-support/reply'
import { MAX_BODY, type SupportChannel } from '@controller/lib/owner-support/types'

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

const Body = z.object({
  channel: z.enum(INBOX_CHANNELS),
  body: z.string().trim().min(1, 'Write a message').max(MAX_BODY),
  kind: z.enum(['message', 'note']).default('message'),
  aiDrafted: z.boolean().optional(),
  consent: z.literal(true).optional(),
})

/**
 * A reply on the channel Support picked (refused with 409 and a code when the person can't be reached there; a failed
 * send comes back as status failed), or an internal note. `consent`: a member confirms a lead with no agreement on file
 * agreed to be written to; saved with their name before the message goes out.
 */
export async function POST(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'reply')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const parsed = parseBody(Body, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const b = parsed.data
  const person = uuid.safeParse(id).success ? await getPerson(id) : null
  if (!person) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  const r = await replyToPerson({ person, channel: b.channel, kind: b.kind, body: b.body, aiDrafted: b.aiDrafted, consent: b.consent, author: { id: p.controllerUserId, name: p.name || p.email || 'Member' } })
  if (!r.ok) return refusal(r.code)
  if (b.kind === 'message') {
    const status = r.message.owner?.status ?? r.message.team?.status ?? null
    const error = r.message.owner?.error ?? r.message.team?.error ?? null
    const consentRecorded = !!b.consent && !!asksConsent(person)
    await auditSupport(
      p,
      r.target.kind === 'team'
        ? { action: 'send', entityType: 'team_wa_conversation', entityId: r.target.id, summary: `Team WhatsApp message: ${status}`, metadata: { messageId: r.message.id, status, error, ...(consentRecorded ? { consentRecorded } : {}) } }
        : {
            action: 'send',
            entityType: 'owner_support_conversation',
            entityId: r.target.id,
            summary: `Support reply by ${b.channel}: ${status}`,
            metadata: { messageId: r.message.id, channel: b.channel, status, error, aiDrafted: !!b.aiDrafted },
          },
      request
    )
  }
  return NextResponse.json({ message: r.message, person: await getPerson(id) }, { status: 201 })
}
