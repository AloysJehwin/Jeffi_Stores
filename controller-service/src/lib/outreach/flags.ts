import type { OutputField } from './workflows/node-manifest/attach'

// Flags: the fixed choices a call settles about a person (interest, mood, ...). Any text field of a Structured Output with
// allowed values is one, except `outcome`. Pure and browser-safe; call-flags.ts saves them.

export type Flags = Record<string, string>
/** outreach_contacts.flags: the latest value of each flag, when it was settled and by which call. */
export type ContactFlags = Record<string, { value: string; at: string; callId: string }>

const MAX_FLAGS = 20
const MAX_NAME = 40
const MAX_VALUE = 100

export interface ReadyFlag {
  name: string
  values: string[]
  /** What the model is told, at most 200 characters (outputFields cuts there). */
  description: string
}

/** The flags the builder adds in one click. Names and values are mirrored in store-core's filters/entities/outreach-contacts-flags.ts. */
export const READY_FLAGS: readonly ReadyFlag[] = [
  {
    name: 'interest',
    values: ['interested', 'partially_interested', 'not_interested', 'unclear'],
    description: 'How interested they are in the offer, only from what they said. interested: said yes or asked for the next step. partially_interested: open to it, but with doubts, a condition or "later".',
  },
  {
    name: 'mood',
    values: ['friendly', 'neutral', 'frustrated', 'angry'],
    description: 'Their tone by the end of the call, from their own words. friendly: warm. neutral: plain or brief. frustrated: impatient or annoyed. angry: hostile or abusive.',
  },
  {
    name: 'decision_maker',
    values: ['yes', 'no', 'unclear'],
    description: 'Whether the person on the phone decides for the business. yes: the owner, or they said so. no: staff or family who must ask someone else. unclear: it never came up.',
  },
  {
    name: 'objection',
    values: ['none', 'price', 'no_time', 'has_website', 'no_need', 'trust'],
    description: 'The main thing holding them back, as they said it. has_website: they already have one. no_need: they see no use for it. trust: they doubt the caller or the offer. none: they raised nothing.',
  },
  {
    name: 'follow_up',
    values: ['none', 'call_again', 'send_whatsapp', 'talk_to_human'],
    description: 'What they asked for next. call_again: a call at another time. send_whatsapp: details or a link on WhatsApp. talk_to_human: a person, not the AI. none: they asked for nothing.',
  },
]

/** The fields of a Structured Output that are flags. */
export const flagFields = <F extends Pick<OutputField, 'name' | 'type' | 'values'>>(fields: readonly F[]): F[] =>
  fields.filter(f => f.type === 'string' && f.values.length > 0 && f.name !== 'outcome').slice(0, MAX_FLAGS)

/** The flags an output settled: only declared ones, with a value from their list. */
export function pickFlags(fields: readonly Pick<OutputField, 'name' | 'type' | 'values'>[], output: Record<string, unknown>): Flags {
  const out: Flags = {}
  for (const f of flagFields(fields)) {
    const v = output[f.name]
    if (typeof v === 'string' && f.values.includes(v)) out[f.name.slice(0, MAX_NAME)] = v.slice(0, MAX_VALUE)
  }
  return out
}

/** The plain values of a call's or a contact's flags; anything unreadable is left out. */
export function flagValues(flags: unknown): Flags {
  const out: Flags = {}
  if (!flags || typeof flags !== 'object' || Array.isArray(flags)) return out
  for (const [name, v] of Object.entries(flags)) {
    const value = v && typeof v === 'object' ? (v as { value?: unknown }).value : v
    if (typeof value === 'string' && value) out[name] = value
  }
  return out
}

/** "call_window" -> "Call window": a flag or value without a translation. */
export const flagWords = (slug: string): string => {
  const s = slug.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase()
  return s ? s[0].toUpperCase() + s.slice(1) : slug
}

/** Flags in the order they are shown: the ready-made ones first, then the rest by name (jsonb keeps no order). */
export function flagList(flags: unknown): { name: string; value: string }[] {
  const at = (name: string) => (READY_FLAGS.findIndex(f => f.name === name) + 1 || READY_FLAGS.length + 1)
  return Object.entries(flagValues(flags))
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => at(a.name) - at(b.name) || a.name.localeCompare(b.name))
}
