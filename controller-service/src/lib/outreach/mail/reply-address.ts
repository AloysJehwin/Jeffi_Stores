import { helpMailDomain } from '@controller/lib/owner-support/address'

// hello+<token>@reply.<domain>: where an answer to one of our mails to a business goes. Plain hello@ takes what the
// mailbox they were sent from passes on. Same receiving domain as the customer replies.

export const TOKEN = /^[0-9a-f]{32}$/

export const answerAddress = (token: string, domain = helpMailDomain()): string => `hello+${token}@${domain}`

/** null when the address isn't one of these; token null for the plain one. */
export function parseAnswerAddress(addr: string, domain = helpMailDomain()): { token: string | null } | null {
  const m = /^hello(?:\+([0-9a-f]{32}))?@(.+)$/i.exec(addr.trim().replace(/^.*<|>.*$/g, ''))
  if (!m || m[2].toLowerCase() !== domain.toLowerCase()) return null
  return { token: m[1]?.toLowerCase() ?? null }
}
