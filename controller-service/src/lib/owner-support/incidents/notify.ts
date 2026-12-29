import 'server-only'
import { getPerson } from '../inbox'
import type { PersonDetail, PersonMessage } from '../inbox-types'
import { replyToPerson } from '../reply'
import type { SupportChannel } from '../types'
import { addEvent, claimReports, dbNow, listReports, markIncidentNotified, markNotified, type Actor } from './store'
import type { IncidentReport, NotifyTarget } from './types'

// Telling reporters an incident is fixed: one message per person, however many of their conversations reported it, on
// the channel they reported on while it still reaches them, else where their replies go. Only a member's click sends
// it. WhatsApp after the 24-hour window leaves in the approved support/reply template (replyToPerson, both numbers).

export const MAX_NOTICE = 1000

export interface Planned extends NotifyTarget {
  person: PersonDetail | null
  reportIds: string[]
}

/** The channel a notice goes out on, and how: free text, or the template once WhatsApp's 24 hours are over. */
export function pickChannel(p: PersonDetail | null, reported: SupportChannel): Pick<NotifyTarget, 'channel' | 'via' | 'refusal'> {
  if (!p) return { channel: null, via: null, refusal: 'not_found' }
  const reachable = (c: SupportChannel | null) => (c ? p.channels.find(s => s.channel === c && s.reachable) : undefined)
  const state = reachable(reported) ?? reachable(p.replyChannel) ?? p.channels.find(s => s.reachable)
  if (!state) return { channel: null, via: null, refusal: p.channels.find(s => s.channel === reported)?.refusal ?? 'no_channel' }
  return { channel: state.channel, via: state.channel === 'whatsapp' && !state.windowOpen ? 'template' : 'text', refusal: null }
}

// Each person narrowed to the conversations they reported in, with the owner their reports name: never someone the
// inbox only matched by number.
async function people(groups: IncidentReport[][]): Promise<(PersonDetail | null)[]> {
  const out: (PersonDetail | null)[] = []
  for (let i = 0; i < groups.length; i += 8) {
    const chunk = groups.slice(i, i + 8)
    const scope = (rs: IncidentReport[]) => ({ ids: [...new Set(rs.map(r => r.conversationId))], ownerId: rs[0].ownerId })
    out.push(...(await Promise.all(chunk.map(rs => getPerson(rs[0].conversationId, scope(rs)).catch(() => null)))))
  }
  return out
}

/** Who the notice would reach and how, one row per person (the report's reporter key). */
export async function planNotice(incidentId: string): Promise<Planned[]> {
  const groups = new Map<string, IncidentReport[]>()
  for (const r of await listReports(incidentId)) groups.set(r.reporter, [...(groups.get(r.reporter) ?? []), r])
  const list = [...groups.values()]
  const found = await people(list)
  return list.map((rs, i) => {
    const person = found[i]
    const r = rs[0]
    return {
      conversationId: r.conversationId,
      name: person?.name ?? r.name,
      ...pickChannel(person, r.channel),
      reports: rs.length,
      // Told of this fix once is told: a reopen clears it.
      told: rs.some(x => x.notify?.state === 'sent'),
      person,
      reportIds: rs.map(x => x.id),
    }
  })
}

export const publicTarget = ({ person: _p, reportIds: _r, ...t }: Planned): NotifyTarget => t

const failedSend = (m: PersonMessage) => (m.owner?.status ?? m.team?.status) === 'failed'

/**
 * Sends `body` to every reporter not yet told (all of them with `again`) and records each outcome on their reports and
 * one timeline entry. A person who can't be reached is recorded as refused, never skipped silently. Each person's
 * reports are taken right before their message, so two runs at once tell nobody twice.
 */
export async function sendNotice(incidentId: string, body: string, author: { id: string; name: string }, again = false): Promise<{ sent: number; failed: number; refused: number }> {
  const since = again ? await dbNow() : null
  const plan = await planNotice(incidentId)
  let sent = 0
  let failed = 0
  let refused = 0
  for (const t of plan) {
    if (t.told && !again) continue
    const ids = await claimReports(t.reportIds, since)
    // Another run has them, or told them meanwhile.
    if (!ids.length) continue
    if (!t.person || !t.channel) {
      refused++
      await markNotified(ids, 'refused', t.refusal)
      continue
    }
    const r = await replyToPerson({ person: t.person, channel: t.channel, kind: 'message', body, author }).catch(() => null)
    if (!r) {
      failed++
      await markNotified(ids, 'failed', 'send_failed')
    } else if (!r.ok) {
      refused++
      await markNotified(ids, 'refused', r.code)
    } else if (failedSend(r.message)) {
      failed++
      await markNotified(ids, 'failed', r.message.owner?.error ?? r.message.team?.error ?? 'send_failed')
    } else {
      sent++
      await markNotified(ids, 'sent', null)
    }
  }
  // Nobody left to tell: no timeline entry. "Told" is stamped once a message went out.
  if (!sent && !failed && !refused) return { sent, failed, refused }
  const actor: Actor = { id: author.id, name: author.name }
  await addEvent(incidentId, { kind: 'notify', body, to: `${sent}/${failed}/${refused}`, actor })
  if (sent) await markIncidentNotified(incidentId)
  return { sent, failed, refused }
}
