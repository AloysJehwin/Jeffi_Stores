import { unsubscribeUrl } from '@controller/lib/ecom-campaigns/tracking'
import { answerAddress } from './reply-address'

// One mail to a business: the words of the step, then what every one must carry and nobody can leave out: who writes and
// where they are, that it is an offer, where the address was found, and a way to say no in one click.

export interface MailWords {
  token: string
  subject: string
  body: string
  /** Where the address is public ("the open map openstreetmap.org"). */
  foundOn: string | null
  previewUrl: string | null
  /** The message id of the mail before it, for a follow-up in the same thread. */
  after: string | null
}

export interface Sender {
  fromName: string
  fromAddress: string
  postalAddress: string
}

export interface ComposedMail {
  from: string | undefined
  replyTo: string
  subject: string
  text: string
  html: string
  headers: Record<string, string>
  inReplyTo: string | undefined
}

const PREVIEW_LINK = /\/store-preview\/[A-Za-z0-9_-]{22}$/
const PICTURE_WIDTH = 520

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const link = (url: string, words: string) => `<a href="${esc(url)}" style="color:#1d4ed8">${esc(words)}</a>`
/** A paragraph with its addresses as links; a full stop after one is not part of it. */
const linked = (s: string) =>
  s.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)])/g).map((part, i) => (i % 2 ? link(part, part.replace(/^https?:\/\//, '')) : esc(part))).join('').replace(/\n/g, '<br>')
const oneLine = (s: string) => s.split(/\s*\n\s*/).filter(Boolean).join(', ')

const whyOf = (foundOn: string | null, s: Sender) => `This is an offer from ${s.fromName}.${foundOn ? ` We found this address on ${foundOn}.` : ''}`
const NO = 'Not for you? One click here and you will not hear from us again:'
/** What stands under the words of every mail, as plain text. */
export const footText = (foundOn: string | null, s: Sender, stop: string): string => [s.fromName, s.postalAddress.trim(), '', '--', whyOf(foundOn, s), NO, stop].join('\n')

export function composeMail(m: MailWords, s: Sender): ComposedMail {
  const body = m.body.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  const stop = unsubscribeUrl(m.token)
  const text = `${body}\n\n${footText(m.foundOn, s, stop)}\n`

  const picture = m.previewUrl && PREVIEW_LINK.test(m.previewUrl) ? m.previewUrl : null
  const paragraphs = body.split('\n\n').map(p => {
    const shown = `<p style="margin:0 0 14px">${linked(p)}</p>`
    return picture && p.includes(picture)
      ? `${shown}<p style="margin:0 0 14px"><a href="${esc(picture)}"><img src="${esc(picture)}/picture" width="${PICTURE_WIDTH}" alt="" style="display:block;max-width:100%;height:auto;border:1px solid #e5e7eb;border-radius:8px"></a></p>`
      : shown
  })
  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111827"><div style="max-width:560px">
${paragraphs.join('\n')}
<p style="margin:0 0 20px">${esc(s.fromName)}</p>
<p style="margin:0;padding-top:12px;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280">${esc(oneLine(s.postalAddress))}<br>${esc(whyOf(m.foundOn, s))}<br>${esc(NO)} ${link(stop, 'stop these emails')}</p>
</div></body></html>`

  return {
    from: s.fromAddress ? `"${s.fromName.replace(/["\\\r\n]/g, '')}" <${s.fromAddress}>` : undefined,
    replyTo: answerAddress(m.token),
    subject: m.subject.replace(/\s+/g, ' ').trim(),
    text,
    html,
    headers: { 'List-Unsubscribe': `<${stop}>, <mailto:${answerAddress(m.token)}?subject=unsubscribe>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    inReplyTo: m.after ?? undefined,
  }
}
