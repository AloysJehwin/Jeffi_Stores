import { escapeLike, type FieldKeys, type FieldSql, type FilterEntity } from '@jeffi/list-filters'
import { assertOutreachAccess } from '../outreach-access'
import { OUTREACH_CONTACT_LANGUAGES, OUTREACH_CONTACT_STATUS_LABEL, OUTREACH_CONTACTS_FIELDS, OUTREACH_CONTACTS_KEY } from '../fields/outreach-contacts'
import { OUTREACH_FLAG_FIELDS, OUTREACH_FLAG_SQL } from './outreach-contacts-flags'
import { HAS_OPEN_QUESTION_SQL } from './outreach-contacts-sql'

// controller.<root> › Outreach › Contacts: outreach_contacts with its list's name. Platform-only tables in the
// flagship DB (db 'control'). The root is a subquery so the list join sits inside the `c` alias.

type Key = FieldKeys<typeof OUTREACH_CONTACTS_FIELDS> | FieldKeys<typeof OUTREACH_FLAG_FIELDS>

export const OUTREACH_CONTACTS_ROOT = `(SELECT c.*, l.name AS list_name FROM outreach_contacts c LEFT JOIN outreach_lists l ON l.id = c.list_id)`

// Same as normalizePhone in controller-service/src/lib/outreach/phone.ts (Indian mobiles as +91XXXXXXXXXX).
function phoneOf(raw: string): string | null {
  let s = raw.trim()
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '')
  const d = s.replace(/\D/g, '')
  const national = d.length === 10 ? d : d.length === 11 && d.startsWith('0') ? d.slice(1) : d.length === 12 && d.startsWith('91') ? d.slice(2) : d.length === 14 && d.startsWith('0091') ? d.slice(4) : ''
  return /^[6-9]\d{9}$/.test(national) ? `+91${national}` : null
}

const IST = (col: string) => `to_char(${col} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS')`
const LABEL = (col: string, m: Record<string, string>) =>
  `CASE ${col} ${Object.entries(m)
    .map(([k, v]) => `WHEN '${k}' THEN '${v}'`)
    .join(' ')} ELSE ${col} END`
const YES_NO = (cond: string) => `CASE WHEN ${cond} THEN 'Yes' ELSE 'No' END`

/** Last four digits only, like maskPhone in the outreach UI. */
export const MASKED_PHONE_SQL = (col = 'c.phone') => `CASE WHEN ${col} IS NULL THEN NULL ELSE '••••' || right(regexp_replace(${col}, '\\D', '', 'g'), 4) END`

const SQL: Record<Key, FieldSql> = {
  status: { kind: 'enum', expr: 'c.status' },
  language: { kind: 'enum', expr: 'c.language' },
  list: { kind: 'values', expr: 'c.list_name' },
  city: { kind: 'values', expr: 'c.city' },
  category: { kind: 'values', expr: 'c.category' },
  source: { kind: 'values', expr: 'c.source' },
  created: { kind: 'date', expr: 'c.created_at' },
  next_attempt: { kind: 'date', expr: 'c.next_attempt_at' },
  consent: { kind: 'bool', expr: 'c.consent_whatsapp_at IS NOT NULL' },
  has_site: { kind: 'bool', expr: 'c.showcase_site_id IS NOT NULL' },
  handed_off: { kind: 'bool', expr: 'c.handoff_at IS NOT NULL' },
  open_question: { kind: 'bool', expr: HAS_OPEN_QUESTION_SQL },
  dnd: { kind: 'enum', expr: 'c.dnd_status' },
  attempts: { kind: 'range', expr: 'c.attempts' },
  ...OUTREACH_FLAG_SQL,
}

export const OUTREACH_CONTACTS_ENTITY: FilterEntity<Key> = {
  key: OUTREACH_CONTACTS_KEY,
  scope: 'ecom_outreach:read',
  noun: 'Contacts',
  db: 'control',
  root: OUTREACH_CONTACTS_ROOT,
  alias: 'c',
  pk: 'id',
  fields: [...OUTREACH_CONTACTS_FIELDS, ...OUTREACH_FLAG_FIELDS],
  sql: SQL,
  search: {
    param: 'q',
    build: (s, idx) => {
      const phone = phoneOf(s)
      const like = `$${idx}`
      const exact = phone ? ` OR c.phone = $${idx + 1}` : ''
      return {
        clause: `(c.business_name ILIKE ${like} OR c.owner_name ILIKE ${like} OR c.city ILIKE ${like} OR c.phone LIKE ${like}${exact})`,
        params: phone ? [`%${escapeLike(s)}%`, phone] : [`%${escapeLike(s)}%`],
        nextIdx: idx + (phone ? 2 : 1),
      }
    },
  },
  // Every runner (value help, counts, export) loads this first: the shared /api/admin routes serve it on any host.
  context: async () => {
    await assertOutreachAccess()
    return {}
  },
  export: {
    columns: [
      // Google's terms: Places listings are not exported.
      { key: 'business', label: 'Business', sql: `CASE WHEN c.source = 'google_places' THEN NULL ELSE c.business_name END` },
      { key: 'owner', label: 'Owner', sql: 'c.owner_name' },
      { key: 'phone_masked', label: 'Phone (masked)', sql: MASKED_PHONE_SQL() },
      { key: 'city', label: 'City', sql: 'c.city' },
      { key: 'category', label: 'Category', sql: 'c.category' },
      { key: 'language', label: 'Language', sql: LABEL('c.language', OUTREACH_CONTACT_LANGUAGES) },
      { key: 'status', label: 'Status', sql: LABEL('c.status', OUTREACH_CONTACT_STATUS_LABEL) },
      { key: 'attempts', label: 'Attempts', sql: 'c.attempts' },
      { key: 'next_attempt', label: 'Next attempt (IST)', sql: IST('c.next_attempt_at') },
      { key: 'consent', label: 'WhatsApp consent', sql: YES_NO('c.consent_whatsapp_at IS NOT NULL') },
      { key: 'has_site', label: 'Has site', sql: YES_NO('c.showcase_site_id IS NOT NULL') },
      { key: 'list', label: 'List', sql: 'c.list_name' },
      { key: 'added', label: 'Added (IST)', sql: IST('c.created_at') },
    ],
    keyset: ['c.updated_at', 'c.id'],
    cap: 100_000,
  },
}
