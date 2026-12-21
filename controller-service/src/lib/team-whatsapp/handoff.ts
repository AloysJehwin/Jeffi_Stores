import 'server-only'
import { getTranslator } from '@jeffi/i18n/load'
import { ROLE_LABELS, type ControllerRole } from '@/lib/controller-auth/roles'
import { assignHandoff, getMember, hasTeamNumber, insertMessage, phoneOf, upsertConversation } from './store'

// A workflow's hand-off opening the lead's Team WhatsApp chat for the team. Nothing is sent to the lead from here:
// the chat waits for a member (or for the lead to write).

export const BIND_HREF = '/providers/numbers#team'
export const chatUrl = (id: string) => `/support?tab=team&c=${id}`

export interface HandoffChatInput {
  contact: { id: string; phone: string; owner_name?: string | null; business_name?: string | null }
  reason: string
  runId?: string | null
  role?: ControllerRole | null
  memberId?: string | null
}

export type HandoffChatResult = { ok: true; id: string; url: string } | { ok: false; error: 'no_team_number' | 'no_phone' }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function openHandoffChat(i: HandoffChatInput): Promise<HandoffChatResult> {
  if (!(await hasTeamNumber())) return { ok: false, error: 'no_team_number' }
  const phone = phoneOf(i.contact.phone ?? '')
  if (!phone) return { ok: false, error: 'no_phone' }
  const member = i.memberId && UUID.test(i.memberId) ? await getMember(i.memberId) : null
  const role = i.role ?? member?.role ?? null
  const conv = await upsertConversation({ phone, contact: { id: i.contact.id, name: i.contact.owner_name || i.contact.business_name || null } })
  await assignHandoff(conv.id, { reason: i.reason, runId: i.runId && UUID.test(i.runId) ? i.runId : null, role, memberId: member?.id ?? null })
  const t = await getTranslator('en', 'controller.api')
  const to = member?.name ?? (role ? ROLE_LABELS[role] : null)
  const body = to ? t('teamWaSystemHandoffTo', { reason: i.reason, to }) : t('teamWaSystemHandoff', { reason: i.reason })
  await insertMessage({ conversationId: conv.id, direction: 'out', kind: 'system', body })
  return { ok: true, id: conv.id, url: chatUrl(conv.id) }
}
