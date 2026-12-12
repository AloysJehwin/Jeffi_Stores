import { googleJson, GoogleApiError } from './oauth'

const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send'
const ADDR = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/

export const isEmail = (v: string) => v.length <= 254 && ADDR.test(v)

export interface OutgoingMail {
  to: string[]
  subject: string
  text: string
  html?: string
  cc?: string[]
  from?: string
}

// Header values must not carry line breaks (header injection).
const clean = (v: string) => v.replace(/[\r\n]+/g, ' ').trim()
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n')

/** RFC 2047 encoded-word for a non-ASCII subject; plain ASCII passes through. */
export function encodeSubject(s: string): string {
  const v = clean(s)
  return /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, 'utf8').toString('base64')}?=`
}

export function buildMime(m: OutgoingMail): string {
  const head = [
    ...(m.from ? [`From: ${clean(m.from)}`] : []),
    `To: ${m.to.map(clean).join(', ')}`,
    ...(m.cc?.length ? [`Cc: ${m.cc.map(clean).join(', ')}`] : []),
    `Subject: ${encodeSubject(m.subject)}`,
    'MIME-Version: 1.0',
  ]
  if (!m.html) return [...head, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', b64(m.text)].join('\r\n')
  const boundary = `=_team_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`
  return [
    ...head,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    b64(m.text),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    b64(m.html),
    `--${boundary}--`,
    '',
  ].join('\r\n')
}

export async function sendGmail(accessToken: string, m: OutgoingMail): Promise<{ id: string }> {
  if (!m.to.length || m.to.some(a => !isEmail(a))) throw new GoogleApiError(400, 'bad_recipient', 'Check the email addresses')
  const raw = Buffer.from(buildMime(m), 'utf8').toString('base64url')
  const d = await googleJson<{ id: string }>(accessToken, 'POST', SEND_URL, { raw })
  return { id: String(d?.id ?? '') }
}
