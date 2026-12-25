import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { CONTROLLER_ROLES } from '@/lib/controller-auth/roles'
import { controllerApi } from '@/lib/i18n/api-text'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { getPerson } from '@controller/lib/owner-support/inbox'
import { updatePerson } from '@controller/lib/owner-support/person-patch'
import { markRead, tenantExists } from '@controller/lib/owner-support/store'
import { SUPPORT_STATUSES } from '@controller/lib/owner-support/types'
import { getMember } from '@controller/lib/team-whatsapp/store'

export const dynamic = 'force-dynamic'

const uuid = z.string().uuid()
type Ctx = { params: Promise<{ id: string }> }

/** One person by any of their conversation ids, either kind. Opening it marks their owner conversations read, as before. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const person = uuid.safeParse(id).success ? await getPerson(id) : null
  if (!person) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  const unreadOwner = person.conversations.filter(c => c.kind === 'owner' && c.unread > 0)
  for (const c of unreadOwner) await markRead(c.id)
  const left = person.conversations.reduce((n, c) => n + (c.kind === 'team' ? c.unread : 0), 0)
  return NextResponse.json({
    person: {
      ...person,
      unread: left,
      owner: person.owner && { ...person.owner, unread: 0 },
      conversations: person.conversations.map(c => (c.kind === 'owner' ? { ...c, unread: 0 } : c)),
    },
  })
}

const Patch = z
  .object({
    status: z.enum(SUPPORT_STATUSES).optional(),
    assigneeId: uuid.nullable().optional(),
    assigneeRole: z.enum(CONTROLLER_ROLES).nullable().optional(),
    tenantId: uuid.nullable().optional(),
    read: z.literal(true).optional(),
    takeover: z.boolean().optional(),
  })
  .refine(b => Object.values(b).some(v => v !== undefined), { message: 'Nothing to update' })

/**
 * Status and assignment go to every open conversation of the person and their latest of each kind (a team only to
 * Team WhatsApp chats); the store to their latest owner conversation; take over / hand back to their latest chat.
 */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'reply')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const parsed = parseBody(Patch, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const b = parsed.data
  if (b.status !== undefined || b.assigneeId !== undefined || b.assigneeRole !== undefined || b.tenantId !== undefined) {
    const m = await supportGate(request, 'manage')
    if (m instanceof NextResponse) return m
  }
  const person = uuid.safeParse(id).success ? await getPerson(id) : null
  if (!person) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  if (b.assigneeId && !(await getMember(b.assigneeId))) return NextResponse.json({ error: await controllerApi('memberNotFound') }, { status: 400 })
  if (b.tenantId && !(await tenantExists(b.tenantId))) return NextResponse.json({ error: await controllerApi('storeNotFound') }, { status: 400 })
  const entries = await updatePerson(person, b, { id: p.controllerUserId, name: p.name || p.email || 'Member' })
  for (const e of entries) await auditSupport(p, e, request)
  return NextResponse.json({ person: await getPerson(id) })
}
