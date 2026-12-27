import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { controllerApi } from '@/lib/i18n/api-text'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { getPerson } from '@controller/lib/owner-support/inbox'
import { asksConsent } from '@controller/lib/owner-support/inbox-types'
import { refusal, templatesDown } from '@controller/lib/owner-support/refusal'
import { sendPersonTemplate, TemplatesUnavailable } from '@controller/lib/owner-support/templates'

export const dynamic = 'force-dynamic'

const uuid = z.string().uuid()

const Body = z.object({
  slug: z.string().trim().min(1).max(200),
  variables: z.record(z.string(), z.string().max(1000)).default({}),
  consent: z.literal(true).optional(),
})

/**
 * An approved WhatsApp template to the person, from the number their WhatsApp replies leave from: inside the 24-hour
 * window or after it. Marketing templates only with their agreement to marketing. `consent`: a member confirms a lead
 * with no agreement on file agreed to be written to; saved with their name before the template goes out.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const p = await supportGate(request, 'reply')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const parsed = parseBody(Body, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const person = uuid.safeParse(id).success ? await getPerson(id) : null
  if (!person) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  let r: Awaited<ReturnType<typeof sendPersonTemplate>>
  try {
    r = await sendPersonTemplate(person, parsed.data, { id: p.controllerUserId, name: p.name || p.email || 'Member' })
  } catch (e) {
    if (e instanceof TemplatesUnavailable) return templatesDown()
    throw e
  }
  if (!r.ok) return refusal(r.code)
  const status = r.message.owner?.status ?? r.message.team?.status ?? null
  await auditSupport(
    p,
    {
      action: 'send',
      entityType: r.target.kind === 'team' ? 'team_wa_conversation' : 'owner_support_conversation',
      entityId: r.target.id,
      summary: `Support WhatsApp template ${parsed.data.slug}: ${status}`,
      metadata: { messageId: r.message.id, template: parsed.data.slug, number: r.message.number, status, error: r.message.owner?.error ?? r.message.team?.error ?? null, ...(parsed.data.consent && asksConsent(person) ? { consentRecorded: true } : {}) },
    },
    request
  )
  return NextResponse.json({ message: r.message, person: await getPerson(id) }, { status: 201 })
}
