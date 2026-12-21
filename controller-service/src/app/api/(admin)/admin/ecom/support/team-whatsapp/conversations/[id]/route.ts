import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { markWhatsAppRead } from '@/lib/shared/whatsapp'
import { CONTROLLER_ROLES } from '@/lib/controller-auth/roles'
import { controllerApi } from '@/lib/i18n/api-text'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { captureMode } from '@controller/lib/outreach/whatsapp'
import { contactPane } from '@controller/lib/team-whatsapp/contact-pane'
import { getConversation, getMember, hasTeamNumber, lastInboundProviderId, toConversation, updateConversation } from '@controller/lib/team-whatsapp/store'
import { setTakeover } from '@controller/lib/team-whatsapp/takeover'
import { TEAM_WA_STATUSES } from '@controller/lib/team-whatsapp/types'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }
const uuid = z.string().uuid()

/** One chat and its contact pane (the outreach contact, last call, Showcase site). Reading marks nothing. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const conversation = uuid.safeParse(id).success ? await getConversation(id) : null
  if (!conversation) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  const contact = conversation.contactId ? await contactPane(conversation.contactId) : null
  return NextResponse.json({ conversation, contact })
}

const Patch = z
  .object({
    status: z.enum(TEAM_WA_STATUSES).optional(),
    assigneeRole: z.enum(CONTROLLER_ROLES).nullable().optional(),
    assigneeId: uuid.nullable().optional(),
    read: z.literal(true).optional(),
    takeover: z.boolean().optional(),
  })
  .refine(
    b => b.status !== undefined || b.assigneeRole !== undefined || b.assigneeId !== undefined || b.read !== undefined || b.takeover !== undefined,
    'Nothing to change'
  )

/**
 * Status and assignment (manage); takeover (reply): true takes the lead over from the workflow, false hands it back;
 * read: the member opened it (unread clears, WhatsApp gets the read receipt).
 */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const parsed = parseBody(Patch, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const b = parsed.data
  const changes = b.status !== undefined || b.assigneeRole !== undefined || b.assigneeId !== undefined
  if (changes) {
    const m = await supportGate(request, 'manage')
    if (m instanceof NextResponse) return m
  }
  if (b.takeover !== undefined) {
    const r = await supportGate(request, 'reply')
    if (r instanceof NextResponse) return r
  }
  const before = uuid.safeParse(id).success ? await getConversation(id) : null
  if (!before) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  if (b.assigneeId && !(await getMember(b.assigneeId))) return NextResponse.json({ error: await controllerApi('memberNotFound') }, { status: 400 })

  const { takeover, ...patch } = b
  let row = await updateConversation(id, patch)
  if (row && takeover !== undefined && takeover !== !!before.takenOverAt) {
    row = await setTakeover(id, takeover, { id: p.controllerUserId, name: p.name || p.email || 'Member' })
  }
  if (!row) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  if (b.read && before.unread && !captureMode()) {
    const sid = await lastInboundProviderId(id)
    if (sid) await markWhatsAppRead(sid, 'team')
  }
  const conversation = toConversation(row, await hasTeamNumber())
  if (changes) {
    const diff: Record<string, { from: unknown; to: unknown }> = {}
    if (b.status !== undefined) diff.status = { from: before.status, to: conversation.status }
    if (b.assigneeRole !== undefined || b.assigneeId !== undefined) {
      diff.assigneeRole = { from: before.assigneeRole, to: conversation.assigneeRole }
      diff.assigneeId = { from: before.assigneeId, to: conversation.assigneeId }
    }
    await auditSupport(p, { action: 'update', entityType: 'team_wa_conversation', entityId: id, summary: `Team WhatsApp chat updated (${Object.keys(diff).join(', ')})`, diff }, request)
  }
  if (takeover !== undefined && takeover !== !!before.takenOverAt) {
    const diff = { takenOver: { from: !!before.takenOverAt, to: takeover } }
    await auditSupport(p, { action: 'update', entityType: 'team_wa_conversation', entityId: id, summary: takeover ? 'Team WhatsApp lead taken over' : 'Team WhatsApp lead handed back', diff }, request)
  }
  return NextResponse.json({ conversation })
}
