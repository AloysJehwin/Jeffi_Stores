import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { controllerApi } from '@/lib/i18n/api-text'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { refusal, templatesDown } from '@controller/lib/owner-support/refusal'
import { searchStartTargets, startConversation, type StartInput } from '@controller/lib/owner-support/start'
import { TemplatesUnavailable } from '@controller/lib/owner-support/templates'
import { MAX_BODY } from '@controller/lib/owner-support/types'

export const dynamic = 'force-dynamic'

// New conversation: find a known owner or lead (GET ?q), then write first (POST). WhatsApp starts with an approved
// template, email with a subject and text; a typed number needs the member's word that the person agreed to it.

export async function GET(request: NextRequest) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  return NextResponse.json({ targets: await searchStartTargets(request.nextUrl.searchParams.get('q') ?? '') })
}

const uuid = z.string().uuid()
const Template = z.object({ slug: z.string().trim().min(1).max(200), variables: z.record(z.string(), z.string().max(1000)).default({}) })
const Body = z.object({
  to: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('owner'), id: uuid }),
    z.object({ kind: z.literal('lead'), id: uuid, consent: z.literal(true).optional() }),
    z.object({ kind: z.literal('phone'), phone: z.string().trim().min(6).max(32), name: z.string().trim().max(120).nullish(), consent: z.literal(true) }),
  ]),
  channel: z.enum(['whatsapp', 'email']),
  template: Template.optional(),
  subject: z.string().trim().min(1).max(200).optional(),
  body: z.string().trim().min(1).max(MAX_BODY).optional(),
})

function toInput(b: z.infer<typeof Body>): StartInput | null {
  if (b.channel === 'email') {
    return b.to.kind === 'owner' && b.subject && b.body ? { to: b.to, channel: 'email', subject: b.subject, body: b.body } : null
  }
  if (!b.template) return null
  return { to: b.to.kind === 'phone' ? { ...b.to, name: b.to.name ?? null } : b.to, channel: 'whatsapp', template: b.template }
}

export async function POST(request: NextRequest) {
  const p = await supportGate(request, 'reply')
  if (p instanceof NextResponse) return p
  const parsed = parseBody(Body, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const input = toInput(parsed.data)
  if (!input) return NextResponse.json({ error: await controllerApi('invalidBody') }, { status: 400 })
  let r: Awaited<ReturnType<typeof startConversation>>
  try {
    r = await startConversation(input, { id: p.controllerUserId, name: p.name || p.email || 'Member' })
  } catch (e) {
    if (e instanceof TemplatesUnavailable) return templatesDown()
    throw e
  }
  if (!r.ok) {
    if (r.code === 'not_found') return NextResponse.json({ error: await controllerApi('contactNotFound') }, { status: 404 })
    if (r.code === 'bad_phone') return NextResponse.json({ error: await controllerApi('invalidBody'), code: r.code }, { status: 400 })
    return refusal(r.code)
  }
  const status = r.message.owner?.status ?? r.message.team?.status ?? null
  await auditSupport(
    p,
    {
      action: 'start',
      entityType: r.kind === 'team' ? 'team_wa_conversation' : 'owner_support_conversation',
      entityId: r.id,
      summary: `Support conversation started by ${input.channel}: ${status}`,
      metadata: {
        to: input.to.kind,
        channel: input.channel,
        template: input.channel === 'whatsapp' ? input.template.slug : null,
        messageId: r.message.id,
        status,
        // A typed number: who confirmed the person agreed to be written to (also kept on the chat).
        consentConfirmedBy: r.consentRecorded ? p.controllerUserId : null,
      },
    },
    request
  )
  return NextResponse.json({ id: r.id }, { status: 201 })
}
