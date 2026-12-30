import { defineFields, type FieldKeys } from '@jeffi/list-filters/client'
import type { FieldSql } from '@jeffi/list-filters'

// The flags part of outreach.contacts: outreach_contacts.flags is { name: { value, at, callId } }. Client-safe, so the contacts
// list can take the fields from here. A ready-made flag is a fixed choice; every other one is found under "Other flags".

/** Mirrors READY_FLAGS in controller-service/src/lib/outreach/flags.ts (a test there keeps them equal). */
export const OUTREACH_FLAGS = {
  interest: ['interested', 'partially_interested', 'not_interested', 'unclear'],
  mood: ['friendly', 'neutral', 'frustrated', 'angry'],
  decision_maker: ['yes', 'no', 'unclear'],
  objection: ['none', 'price', 'no_time', 'has_website', 'no_need', 'trust'],
  follow_up: ['none', 'call_again', 'send_whatsapp', 'talk_to_human'],
} as const

type Flag = keyof typeof OUTREACH_FLAGS

const words = (slug: string) => `${slug[0].toUpperCase()}${slug.slice(1).replace(/_/g, ' ')}`
const choice = (flag: Flag) => {
  const values: readonly string[] = OUTREACH_FLAGS[flag]
  return { label: words(flag), type: 'multi-select', section: 'Flags', options: values.map(value => ({ value, label: words(value) })) } as const
}

export const OUTREACH_FLAG_FIELDS = defineFields({
  flag_interest: choice('interest'),
  flag_mood: choice('mood'),
  flag_decision_maker: choice('decision_maker'),
  flag_objection: choice('objection'),
  flag_follow_up: choice('follow_up'),
  flag_other: { label: 'Other flags', type: 'value-help', section: 'Flags', placeholder: 'Any other flag', noun: 'Contacts' },
})

const valueOf = (flag: Flag): FieldSql => ({ kind: 'enum', expr: `c.flags->'${flag}'->>'value'` })

// Same as flagWords in controller-service/src/lib/outreach/flags.ts: "call_window" -> "Call window".
const WORDS = (x: string) => `lower(regexp_replace(regexp_replace(${x}, '([a-z0-9])([A-Z])', '\\1 \\2', 'g'), '[_-]+', ' ', 'g'))`
const LABEL = (x: string) => `(upper(left(${WORDS(x)}, 1)) || substr(${WORDS(x)}, 2))`
const READY = Object.entries<readonly string[]>(OUTREACH_FLAGS)
  .map(([flag, values]) => `(f.key = '${flag}' AND f.value->>'value' IN (${values.map(v => `'${v}'`).join(', ')}))`)
  .join(' OR ')

export const OUTREACH_FLAG_SQL: Record<FieldKeys<typeof OUTREACH_FLAG_FIELDS>, FieldSql> = {
  flag_interest: valueOf('interest'),
  flag_mood: valueOf('mood'),
  flag_decision_maker: valueOf('decision_maker'),
  flag_objection: valueOf('objection'),
  flag_follow_up: valueOf('follow_up'),
  flag_other: { kind: 'values', lateral: { from: 'jsonb_each(c.flags) f', link: `NOT (${READY})`, expr: `${LABEL('f.key')} || ': ' || ${LABEL("f.value->>'value'")}` } },
}
