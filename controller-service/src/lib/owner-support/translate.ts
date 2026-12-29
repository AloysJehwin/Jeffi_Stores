import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { translateInbox, translateReply } from '@/lib/support/inbox-translate'
import type { PersonDetail } from './inbox-types'

// A chat in each side's own language: free engines first, then the AI gateway at store pricing (charged to the
// platform, as drafts are). Translations are kept in memory per pod, so reopening a chat costs nothing; none is stored.

const KEEP = 2000
const kept = new Map<string, string>()

function keep(key: string, text: string) {
  kept.delete(key)
  kept.set(key, text)
  if (kept.size > KEEP) kept.delete(kept.keys().next().value as string)
}

type Person = Pick<PersonDetail, 'ownerConversationIds' | 'teamConversationIds'>

/** Their own messages among `ids` (the owner's or the lead's, never ours, never a note), from this person's chats only. */
async function theirTexts(p: Person, ids: string[]): Promise<{ id: string; text: string }[]> {
  const r = await controlPlanePool().query(
    `SELECT id, body FROM owner_support_messages
      WHERE id = ANY($1::uuid[]) AND conversation_id = ANY($2::uuid[]) AND sender = 'owner' AND kind = 'message' AND coalesce(body, '') <> ''
     UNION ALL
     SELECT id, body FROM team_wa_messages
      WHERE id = ANY($1::uuid[]) AND conversation_id = ANY($3::uuid[]) AND direction = 'in' AND kind IN ('text', 'media') AND coalesce(body, '') <> ''`,
    [ids, p.ownerConversationIds, p.teamConversationIds]
  )
  return (r.rows as { id: string; body: string }[]).map(x => ({ id: String(x.id), text: x.body }))
}

/** Their messages in `lang`. `skipped`: already in it (or only a number); an empty AI wallet comes back as walletEmpty. */
export async function translateTheirs(p: Person, ids: string[], lang: string): Promise<{ translations: Record<string, string>; skipped: string[]; walletEmpty: boolean }> {
  const translations: Record<string, string> = {}
  const skipped: string[] = []
  const todo: { id: string; text: string }[] = []
  for (const m of await theirTexts(p, ids)) {
    const hit = kept.get(`${lang}:${m.id}`)
    if (hit === undefined) todo.push(m)
    else if (hit) translations[m.id] = hit
    else skipped.push(m.id)
  }
  if (!todo.length) return { translations, skipped, walletEmpty: false }
  const out = await translateInbox(todo, lang)
  for (const [id, text] of Object.entries(out.translations)) {
    translations[id] = text
    keep(`${lang}:${id}`, text)
  }
  for (const id of out.skipped) {
    skipped.push(id)
    keep(`${lang}:${id}`, '')
  }
  return { translations, skipped, walletEmpty: out.walletEmpty }
}

/** The member's reply in their language (`lang`), for the reply box; `same` when it already is. */
export const translateDraft = (text: string, lang: string) => translateReply(text, lang)
