import 'server-only'
import type { PersonDetail } from '../inbox-types'
import { groupSimilar, rankBySimilarity } from './similar'
import { lastWords, recentMedia, recentMessages, type Said } from './said'
import { openIncidentsWithText, reportedConversationIds, type ReportInput } from './store'
import type { Incident, IncidentSuggestion, ReportMedia, SaidItem } from './types'

// Several people writing about the same thing, and the open incidents a message may belong to.

/** Suggestions look at what people wrote over this many hours. */
export const SUGGEST_HOURS = 72
const MAX_SUGGESTIONS = 5
const MAX_TEXT = 280

const toItem = ({ person: _p, ...i }: Said): SaidItem => ({ ...i, text: i.text.slice(0, MAX_TEXT) })

/** Groups of two or more people who lately wrote about the same thing, none of it in an open incident yet. */
export async function suggestions(): Promise<IncidentSuggestion[]> {
  const [recent, reported] = await Promise.all([recentMessages(SUGGEST_HOURS), reportedConversationIds()])
  const fresh = recent.filter(m => !reported.has(m.conversationId) && m.text.trim())
  return groupSimilar(fresh, 2)
    .slice(0, MAX_SUGGESTIONS)
    .map(g => ({
      key: g.items.map(i => i.conversationId).sort()[0],
      words: g.common,
      people: g.people,
      items: g.items.map(toItem),
    }))
}

/** What the person last wrote and sent, and the open incidents closest to it (best first, at most 5). */
export async function matchesFor(person: PersonDetail): Promise<{ said: SaidItem | null; matches: Incident[]; media: ReportMedia[] }> {
  const [said, media, open] = await Promise.all([
    lastWords(person.ownerConversationIds, person.teamConversationIds),
    recentMedia(person.ownerConversationIds, person.teamConversationIds),
    openIncidentsWithText(),
  ])
  const ranked = said ? rankBySimilarity(said.text, open, i => i.text) : []
  // With nothing to match on, the open ones are still offered, newest change first.
  const list = (ranked.length ? ranked : open).slice(0, 5).map(({ text: _t, ...i }) => i)
  return { said: said ? toItem(said) : null, matches: list, media }
}

/**
 * The report a person's conversation adds: what they last wrote (else their latest conversation with the given words),
 * and with `withMedia` the files they sent lately.
 */
export async function reportFor(person: PersonDetail, excerpt?: string | null, withMedia = true): Promise<ReportInput | null> {
  const [said, media] = await Promise.all([
    lastWords(person.ownerConversationIds, person.teamConversationIds),
    withMedia ? recentMedia(person.ownerConversationIds, person.teamConversationIds) : [],
  ])
  const source = said?.source ?? (person.owner ? 'owner' : person.team ? 'team' : null)
  const conversationId = said?.conversationId ?? person.owner?.id ?? person.team?.id ?? null
  if (!source || !conversationId) return null
  return {
    source,
    conversationId,
    ownerId: person.ownerId,
    tenantId: person.tenantId,
    channel: said?.channel ?? person.replyChannel ?? (source === 'team' ? 'whatsapp' : 'chat'),
    excerpt: excerpt?.trim() || said?.text || null,
    media,
    reportedAt: said?.at ?? null,
  }
}
