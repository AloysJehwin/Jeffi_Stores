import 'server-only'
import { handleOwnerEmail, type OwnerEmailInput } from '@controller/lib/owner-support/inbound'
import { addSystemNote } from '@controller/lib/owner-support/store'
import { readAnswer, readNotice } from './answer'
import { saysNo } from './no-contact'
import { bounced, complained } from './returns'
import { endThreads, noteAnswer, threadByAddress, threadByMessage, threadByToken, type Thread } from './threads'

// Mail to hello@ and hello+<token>@ on the reply domain: answers to our mails to businesses, and what the mailbox they were
// sent from passes on (notices that one could not be delivered or was marked as spam). Every real answer reaches the one
// Support inbox and ends the follow-ups; a no counts on every channel.

export interface BusinessMail extends Omit<OwnerEmailInput, 'token'> {
  /** hello+<token>: the mail they answer. */
  token: string | null
  /** The whole mail as it came: a notice's parts are read from it. */
  raw: string
  /** The message ids it answers. */
  refs: string[]
  /** Out of office and other machines. */
  automatic: boolean
}

export type Received = 'bounce' | 'complaint' | 'no' | 'answer' | 'automatic' | 'unknown'

const bare = (id: string) => id.trim().replace(/^<|>$/g, '')
const idsIn = (raw: string) => [...raw.matchAll(/^Message-ID:\s*<([^<>\s]+)>/gim)].map(m => m[1])
const ANSWER_MAX = 4000

/** Safe to run twice for one mail: SNS delivers again after a failure. */
export async function handleBusinessMail(m: BusinessMail): Promise<Received> {
  const notice = readNotice(m.raw)
  if (notice) {
    const known = (m.token ? await threadByToken(m.token) : null) ?? (await threadByMessage(idsIn(m.raw)))
    // Anybody can write a notice about an address: by that alone it only says that a mail came back.
    const t = known ?? (notice.kind === 'bounce' && notice.address ? await threadByAddress(notice.address) : null)
    if (!t) return 'unknown'
    if (notice.kind === 'bounce') await bounced(t.id, `Came back${notice.status ? ` (${notice.status})` : ''}`)
    else await complained(t.id)
    return notice.kind
  }
  // The mail program's own "unsubscribe" is an empty mail with that subject.
  const kind = readAnswer(m.text.trim() || m.subject)
  if (m.automatic && !/^unsubscribe$/i.test(m.subject.trim())) return 'automatic'

  const answered = (m.token ? await threadByToken(m.token) : null) ?? (await threadByMessage(m.refs.map(bare)))
  const t = answered ?? (await threadByAddress(m.from.trim().toLowerCase()))
  const got = await handleOwnerEmail({ ...m, token: null })
  if (got) await addSystemNote(got.conversationId, 'email', note(t, kind !== 'other'))
  if (t) await noteAnswer(t.id, m.text.trim().slice(0, ANSWER_MAX) || m.subject.trim(), got?.conversationId ?? null)

  if (kind === 'other') {
    if (t) await endThreads({ ids: [t.id] }, 'replied', null)
    return t ? 'answer' : 'unknown'
  }
  if (t?.test) {
    await endThreads({ ids: [t.id] }, 'stopped', 'said_no')
    return 'no'
  }
  // Whoever writes from another address of the business said it for both.
  await saysNo({ emails: [t?.address, m.from] }, { as: kind === 'complaint' ? 'complaint' : 'unsubscribed', why: kind === 'complaint' ? 'complaint' : 'said_no', source: 'outreach_mail', actor: 'business' })
  if (t && kind === 'complaint') await complained(t.id)
  return kind
}

function note(t: Thread | null, no: boolean): string {
  const to = t ? `Answers our email to ${t.name}${t.test ? ' (a test)' : ''}.${t.previewUrl ? ` Their store preview: ${t.previewUrl}` : ''}` : 'Written to the address for answers to our emails to businesses; no email of ours was found for it.'
  return no ? `${to} They said no: no email, call or message reaches them any more.` : to
}
