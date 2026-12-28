// What a WhatsApp reply carries so an "Ask on WhatsApp and wait" step can tell it is the answer to its own question: the
// tapped option's id names the question (q<key>.<n>), and the typed text is compared in one plain form. Pure; inbound.ts
// puts both on the whatsapp.reply event, the ask step puts them on its wait (WaitSpec.prefer).

const ID = /^q([a-z0-9]{6,16})\.([1-9]|10)$/

/** The reply id of option n (1-based) of the question with this key. */
export const askOptionId = (key: string, n: number): string => `q${key}.${n}`

/** The question key and option number a tapped reply id carries, or null for any other id (b1.., a template's payload). */
export function askOf(id: unknown): { key: string; n: number } | null {
  const m = ID.exec(String(id ?? ''))
  return m ? { key: m[1], n: Number(m[2]) } : null
}

/** A reply or option label in one form: trimmed, lower case, single spaces, without quotes or end punctuation ("1." is "1"). */
export const plainAnswer = (text: unknown): string =>
  String(text ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[\s"'“”‘’.,!?:;()-]+|[\s"'“”‘’.,!?:;()-]+$/g, '')
    .slice(0, 60)

/** The reply event's routing data: the plain text and, for a tapped option, its question's key. */
export function replyKeys(text: unknown, buttonId: unknown): { answer: string; ask?: string } {
  const a = askOf(buttonId)
  return { answer: plainAnswer(text), ...(a ? { ask: a.key } : {}) }
}

export type AskKind = 'free' | 'buttons' | 'list'
const LIMITS = { buttons: { n: 3, len: 20 }, list: { n: 10, len: 24 } } as const

export const askKind = (v: unknown): AskKind => (v === 'buttons' || v === 'list' ? v : 'free')

/** The options as WhatsApp takes them: up to 3 buttons of 20 characters, or 10 list rows of 24; no two alike. */
export function askOptions(kind: AskKind, v: unknown): string[] {
  if (kind === 'free') return []
  const { n, len } = LIMITS[kind]
  const seen = new Set<string>()
  const out: string[] = []
  for (const x of Array.isArray(v) ? v : typeof v === 'string' ? v.split('\n') : []) {
    const t = typeof x === 'string' ? x.trim().slice(0, len) : ''
    const k = plainAnswer(t)
    if (t && k && !seen.has(k)) {
      seen.add(k)
      out.push(t)
    }
  }
  return out.slice(0, n)
}
