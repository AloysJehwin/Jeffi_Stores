// What came back to one of our mails: a no, a complaint, a notice that it could not be delivered, or an answer for a person.

export type AnswerKind = 'no' | 'complaint' | 'other'

const COMPLAINT = /\b(this is spam|stop spamming|spammers?|report(ed|ing)? (you|this|it)( (as|for) (spam|abuse))?|reported as spam|cease and desist|legal action)\b/i
/** A no wherever it stands. */
const CLEAR = /\b(unsubscribe|opt(ing)?[ -]?(me |us )?out|remove (me|us|my|our|this)|take (me|us|my|our) .{0,40}\boff|stop (e-?mailing|writing|contacting|messaging|sending|this)|(do not|don['’]?t|never) (contact|e-?mail|write|message|send)|leave (me|us) alone)\b/i
/** A no only in a short message: a long one with these words may ask something. */
const SOFT = /\b(not interested|no interest|no,? thank(s| you)|no need|not for (me|us)|we['’]?re good|we are good|don['’]?t (need|want)|do not (need|want))\b/i
const BARE = /^(no|nope|nah|stop|remove|delete|never|cancel)$/i
const SHORT_WORDS = 20

/** Reads the new part of an answer (topReply), in English as our mails are. In doubt a person reads it. */
export function readAnswer(text: string): AnswerKind {
  const s = text.replace(/\s+/g, ' ').trim()
  if (COMPLAINT.test(s) && !s.includes('?')) return 'complaint'
  if (CLEAR.test(s)) return 'no'
  if (s.split(' ').length > SHORT_WORDS || s.includes('?')) return 'other'
  return SOFT.test(s) || BARE.test(s.replace(/[^\p{L} ]/gu, '').trim()) ? 'no' : 'other'
}

export interface Notice {
  kind: 'bounce' | 'complaint'
  address: string | null
  /** The mail server's code, "5.1.1". */
  status: string | null
}

const field = (raw: string, name: string) => new RegExp(`^${name}:[ \\t]*(.+)$`, 'im').exec(raw)?.[1].trim() ?? null
const addressIn = (v: string | null) => /[^\s<>;,"]+@[^\s<>;,"]+/.exec(v ?? '')?.[0].toLowerCase() ?? null

/**
 * A mail server's notice in the raw mail: this could not be delivered for good, or somebody marked it as spam. Null for
 * anything else, a mail that is only late among it.
 */
export function readNotice(raw: string): Notice | null {
  const report = /report-type="?(delivery-status|feedback-report)/i.exec(raw)?.[1].toLowerCase()
  const failed = field(raw, 'X-Failed-Recipients')
  if (report === 'feedback-report') {
    if (!/^(abuse|fraud|virus)/i.test(field(raw, 'Feedback-Type') ?? '')) return null
    return { kind: 'complaint', address: addressIn(field(raw, 'Original-Rcpt-To') ?? field(raw, 'Removal-Recipient')), status: null }
  }
  if (report !== 'delivery-status' && !failed) return null
  const action = field(raw, 'Action')
  const status = /\b[245]\.\d{1,3}\.\d{1,3}\b/.exec(field(raw, 'Status') ?? '')?.[0] ?? null
  if (action && !/^failed/i.test(action)) return null
  if (status && !status.startsWith('5')) return null
  return { kind: 'bounce', address: addressIn(field(raw, 'Final-Recipient') ?? field(raw, 'Original-Recipient') ?? failed), status }
}
