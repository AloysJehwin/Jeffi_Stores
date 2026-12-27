import 'server-only'
import { addNote, sendText, type Author } from '@controller/lib/team-whatsapp/deliver'
import { recordConsent } from '@controller/lib/team-whatsapp/store'
import type { TeamWaMessage } from '@controller/lib/team-whatsapp/types'
import { postTeamMessage } from './service'
import { linkOwner, openConversation } from './store'
import { asksConsent, type PersonDetail, type PersonMessage, type ReplyRefusal } from './inbox-types'
import type { OwnerMessage, SupportChannel } from './types'

// Writing to a person: a reply goes out on the channel Support picked, after the server checks they can be reached
// there; WhatsApp leaves from the number they last wrote to. Notes stay with the conversation that channel's replies
// go to.

export type ReplyCode = ReplyRefusal | 'not_found' | 'window_closed'

export const ownerMessage = (m: OwnerMessage): PersonMessage => ({
  id: m.id,
  at: m.createdAt,
  channel: m.channel,
  number: m.channel === 'whatsapp' ? 'ecom' : null,
  owner: m,
})
export const teamMessage = (m: TeamWaMessage): PersonMessage => ({ id: m.id, at: m.createdAt, channel: 'whatsapp', number: 'team', team: m })

const REFUSAL: Record<SupportChannel, ReplyRefusal> = { chat: 'no_owner', email: 'no_email', whatsapp: 'no_phone' }

export interface ReplyInput {
  person: PersonDetail
  channel: SupportChannel
  kind: 'message' | 'note'
  body: string
  aiDrafted?: boolean
  /** A member confirms they agreed to be written to (a lead with no agreement on file). */
  consent?: boolean
  author: Author
}

export type ReplyResult =
  | { ok: true; message: PersonMessage; target: { kind: 'owner' | 'team'; id: string } }
  | { ok: false; code: ReplyCode }

/** The owner conversation a reply on `channel` goes into: their latest, or a new one for an owner known only by number. */
async function ownerConversationFor(p: PersonDetail, channel: SupportChannel): Promise<string | null> {
  if (p.owner) {
    if (channel === 'chat' && !p.owner.ownerId && p.ownerId) await linkOwner(p.owner.id, p.ownerId)
    return p.owner.id
  }
  if (!p.ownerId) return null
  const row = await openConversation({
    ownerId: p.ownerId,
    tenantId: p.tenantId,
    channel,
    contactName: p.name,
    contactEmail: channel === 'email' ? p.email : null,
  })
  return String(row.id)
}

export async function replyToPerson(i: ReplyInput): Promise<ReplyResult> {
  const p = i.person
  const state = p.channels.find(c => c.channel === i.channel) ?? null
  const viaTeam = i.channel === 'whatsapp' && state?.number === 'team' && !!p.team

  if (i.kind === 'note') {
    if (p.team && (viaTeam || !p.owner)) {
      const m = await addNote(p.team.id, i.author, i.body)
      return m ? { ok: true, message: teamMessage(m), target: { kind: 'team', id: p.team.id } } : { ok: false, code: 'not_found' }
    }
    if (!p.owner) return { ok: false, code: 'not_found' }
    const r = await postTeamMessage({ conversationId: p.owner.id, channel: i.channel, kind: 'note', body: i.body, authorId: i.author.id, authorName: i.author.name })
    return r ? { ok: true, message: ownerMessage(r.message), target: { kind: 'owner', id: p.owner.id } } : { ok: false, code: 'not_found' }
  }

  const agreed = !!i.consent && viaTeam && !!asksConsent(p)
  if (!state?.reachable && !agreed) return { ok: false, code: state?.refusal ?? REFUSAL[i.channel] }
  if (viaTeam) {
    if (agreed) await recordConsent(p.team!.id, i.author.id)
    const r = await sendText(p.team!.id, i.author, i.body)
    return r.ok ? { ok: true, message: teamMessage(r.message), target: { kind: 'team', id: p.team!.id } } : { ok: false, code: r.code }
  }
  const id = await ownerConversationFor(p, i.channel)
  if (!id) return { ok: false, code: REFUSAL[i.channel] }
  const r = await postTeamMessage({
    conversationId: id,
    channel: i.channel,
    kind: 'message',
    body: i.body,
    authorId: i.author.id,
    authorName: i.author.name,
    aiDrafted: i.aiDrafted,
  })
  return r ? { ok: true, message: ownerMessage(r.message), target: { kind: 'owner', id } } : { ok: false, code: 'not_found' }
}
