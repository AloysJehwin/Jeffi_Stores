import 'server-only'
import { refusedAmong, saysNo } from './no-contact'
import { TOKEN } from './reply-address'
import { endThreads, threadByToken } from './threads'

// The "stop" link of a mail to a business (/api/ecom/m/u/<token>, the same page as for campaigns): one click is a no on
// every channel.

export interface MailTarget {
  destination: string
  channel: 'email'
  test: boolean
  unsubscribed: boolean
  /** Not only marketing mails end: nobody writes or calls. */
  everything: true
}

export async function mailTarget(token: string): Promise<MailTarget | null> {
  const t = TOKEN.test(token) ? await threadByToken(token) : null
  if (!t) return null
  return { destination: t.address, channel: 'email', test: t.test, unsubscribed: !t.test && (await refusedAmong({ emails: [t.address] })).size > 0, everything: true }
}

/** False: the link is not one of these. A test changes no list. */
export async function stopByLink(token: string): Promise<boolean> {
  const t = TOKEN.test(token) ? await threadByToken(token) : null
  if (!t) return false
  if (t.test) await endThreads({ ids: [t.id] }, 'stopped', 'link')
  else await saysNo({ emails: [t.address] }, { as: 'unsubscribed', why: 'link', source: 'outreach_mail', actor: 'business' })
  return true
}
