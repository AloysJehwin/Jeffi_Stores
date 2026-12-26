import 'server-only'
import { markWhatsAppRead } from '@/lib/shared/whatsapp'
import type { ControllerRole } from '@/lib/controller-auth/roles'
import { captureMode } from '@controller/lib/outreach/whatsapp'
import type { Author } from '@controller/lib/team-whatsapp/deliver'
import {
  getConversation as getTeamConversation,
  lastInboundProviderId,
  updateConversation as updateTeamConversation,
} from '@controller/lib/team-whatsapp/store'
import { setTakeover } from '@controller/lib/team-whatsapp/takeover'
import type { SupportAuditEntry } from './audit'
import { getConversation, markRead, updateConversation } from './store'
import type { PersonDetail } from './inbox-types'
import type { SupportStatus } from './types'

// Status and assignment of a person: they go to every open conversation of theirs and to their latest of each kind,
// a team only to Team WhatsApp chats (owner conversations have none). Read and take over / hand back as before.

export interface PersonPatch {
  status?: SupportStatus
  assigneeId?: string | null
  /** Team WhatsApp chats only: owner conversations have no team. */
  assigneeRole?: ControllerRole | null
  /** The store their latest owner conversation is about. */
  tenantId?: string | null
  read?: true
  takeover?: boolean
}

type Diff = Record<string, { from: unknown; to: unknown }>

/** The open conversations and the latest of each kind: where status and assignment go. */
export function patchTargets(p: PersonDetail): { owner: string[]; team: string[] } {
  const pick = (kind: 'owner' | 'team', latest: string | null) =>
    p.conversations.filter(c => c.kind === kind && (c.status !== 'resolved' || c.id === latest)).map(c => c.id)
  return { owner: pick('owner', p.owner?.id ?? null), team: pick('team', p.team?.id ?? null) }
}

/** Applies a patch to the person's conversations; the audit entries to write, one per conversation changed. */
export async function updatePerson(p: PersonDetail, b: PersonPatch, by: Author): Promise<SupportAuditEntry[]> {
  const entries: SupportAuditEntry[] = []
  const t = patchTargets(p)
  const assigning = b.assigneeId !== undefined || b.assigneeRole !== undefined

  if (b.status !== undefined || b.assigneeId !== undefined || b.tenantId !== undefined) {
    for (const id of t.owner) {
      const tenant = id === p.owner?.id ? b.tenantId : undefined
      if (b.status === undefined && b.assigneeId === undefined && tenant === undefined) continue
      const before = await getConversation(id)
      if (!before) continue
      await updateConversation(id, { status: b.status, assigneeId: b.assigneeId, tenantId: tenant })
      const diff: Diff = {}
      if (b.status !== undefined) diff.status = { from: before.status, to: b.status }
      if (b.assigneeId !== undefined) diff.assigneeId = { from: before.assigneeId, to: b.assigneeId }
      if (tenant !== undefined) diff.tenantId = { from: before.tenantId, to: tenant }
      entries.push({ action: 'update', entityType: 'owner_support_conversation', entityId: id, summary: `Support conversation updated (${Object.keys(diff).join(', ')})`, diff })
    }
  }

  if (b.status !== undefined || assigning) {
    for (const id of t.team) {
      const before = await getTeamConversation(id)
      if (!before) continue
      const row = await updateTeamConversation(id, { status: b.status, assigneeRole: b.assigneeRole, assigneeId: b.assigneeId })
      if (!row) continue
      const after = await getTeamConversation(id)
      const diff: Diff = {}
      if (b.status !== undefined) diff.status = { from: before.status, to: b.status }
      if (assigning) {
        diff.assigneeRole = { from: before.assigneeRole, to: after?.assigneeRole ?? null }
        diff.assigneeId = { from: before.assigneeId, to: after?.assigneeId ?? null }
      }
      entries.push({ action: 'update', entityType: 'team_wa_conversation', entityId: id, summary: `Team WhatsApp chat updated (${Object.keys(diff).join(', ')})`, diff })
    }
  }

  if (b.takeover !== undefined && p.team && b.takeover !== !!p.team.takenOverAt) {
    await setTakeover(p.team.id, b.takeover, by)
    entries.push({
      action: 'update',
      entityType: 'team_wa_conversation',
      entityId: p.team.id,
      summary: b.takeover ? 'Team WhatsApp lead taken over' : 'Team WhatsApp lead handed back',
      diff: { takenOver: { from: !!p.team.takenOverAt, to: b.takeover } },
    })
  }

  if (b.read) {
    for (const c of p.conversations) {
      if (c.kind === 'owner') await markRead(c.id)
    }
    for (const id of p.teamConversationIds) {
      const before = await getTeamConversation(id)
      if (!before?.unread) continue
      await updateTeamConversation(id, { read: true })
      // The read receipt reaches the lead; outside production nothing leaves.
      if (!captureMode()) {
        const sid = await lastInboundProviderId(id)
        if (sid) await markWhatsAppRead(sid, 'team')
      }
    }
  }
  return entries
}
