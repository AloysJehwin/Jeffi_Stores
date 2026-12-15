import { columnKey } from '@controller/lib/outreach/import'
import { normalizePhone as indianMobile } from '@controller/lib/outreach/phone'
import type { Table } from '@controller/lib/outreach/list-sync'
import { CONTACT_FIELDS, type Consent, type ContactField, type Mapping } from './types'

// Source rows -> contacts: the column mapping, email and phone checks, consent and the dedupe key.

export const MAX_DATASET_ROWS = 20000
const MAX_VALUE = 1000

const SYNONYMS: Record<ContactField, string[]> = {
  name: ['name', 'full_name', 'contact_name', 'owner_name', 'first_name', 'customer_name', 'person', 'contact'],
  email: ['email', 'email_address', 'e_mail', 'mail', 'email_id'],
  phone: ['phone', 'mobile', 'phone_number', 'mobile_number', 'whatsapp', 'whatsapp_number', 'contact_number', 'cell'],
  company: ['company', 'business', 'business_name', 'organisation', 'organization', 'store', 'store_name', 'brand', 'firm'],
  city: ['city', 'town', 'location', 'district'],
  tags: ['tags', 'tag', 'labels', 'label', 'segment'],
  consent: ['consent', 'opt_in', 'opted_in', 'subscribed', 'marketing_consent'],
}

/** Each contact field's column: the one given when it still exists, else the first header that reads like it. */
export function autoMapping(headers: string[], given?: Mapping | null): Mapping {
  const keys = new Map(headers.map(h => [columnKey(h), h]))
  const out: Mapping = {}
  const used = new Set<string>()
  for (const f of CONTACT_FIELDS) {
    const g = given?.[f]
    if (g && keys.has(columnKey(g))) {
      out[f] = keys.get(columnKey(g))!
      used.add(columnKey(g))
      continue
    }
    if (given && f in given && !g) continue
    const hit = SYNONYMS[f].find(s => keys.has(s) && !used.has(s))
    if (hit) {
      out[f] = keys.get(hit)!
      used.add(hit)
    }
  }
  return out
}

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/

export function normalizeEmail(raw: unknown): { value: string | null; valid: boolean } {
  const s = String(raw ?? '').trim().toLowerCase().replace(/^mailto:/, '')
  if (!s) return { value: null, valid: false }
  return { value: s.slice(0, 320), valid: EMAIL.test(s) && s.length <= 320 }
}

/** Indian mobiles as +91…; other numbers only when written with their + country code. */
export function normalizePhone(raw: unknown): { value: string | null; valid: boolean } {
  const s = String(raw ?? '').trim()
  if (!s) return { value: null, valid: false }
  const india = indianMobile(s)
  if (india) return { value: india, valid: true }
  const digits = s.replace(/\D/g, '')
  if (s.startsWith('+') && digits.length >= 8 && digits.length <= 15 && !digits.startsWith('0')) return { value: `+${digits}`, valid: true }
  return { value: s.slice(0, 32), valid: false }
}

const YES = new Set(['yes', 'y', 'true', '1', 'opted_in', 'opt_in', 'subscribed', 'consented'])
const NO = new Set(['no', 'n', 'false', '0', 'opted_out', 'opt_out', 'unsubscribed', 'dnd', 'stop'])

export function parseConsent(raw: unknown, fallback: Consent): Consent {
  const s = columnKey(String(raw ?? ''))
  return YES.has(s) ? 'opted_in' : NO.has(s) ? 'opted_out' : fallback
}

export const parseTags = (raw: unknown): string[] =>
  [...new Set(String(raw ?? '').split(/[,;|]/).map(t => t.trim().toLowerCase()).filter(Boolean))].slice(0, 30).map(t => t.slice(0, 60))

export interface ContactRow {
  row_key: string
  name: string | null
  email: string | null
  phone: string | null
  company: string | null
  city: string | null
  tags: string[]
  fields: Record<string, string>
  raw: Record<string, string>
  email_valid: boolean
  phone_valid: boolean
  consent: Consent
  source_row: number | null
}

const text = (v: unknown, max = 200) => {
  const s = String(v ?? '').trim()
  return s ? s.slice(0, max) : null
}

/** One source row as a contact, or why it can't be one. raw is keyed by the column's header text. */
export function toContact(raw: Record<string, string>, mapping: Mapping, defaultConsent: Consent, sourceRow: number | null): { contact: ContactRow } | { error: string } {
  const byKey = new Map(Object.entries(raw).map(([h, v]) => [columnKey(h), v]))
  const get = (f: ContactField) => (mapping[f] ? byKey.get(columnKey(mapping[f]!)) ?? '' : '')
  const email = normalizeEmail(get('email'))
  const phone = normalizePhone(get('phone'))
  if (!email.valid && !phone.valid) {
    return { error: email.value || phone.value ? 'Neither the email nor the phone number is valid' : 'No email or phone number' }
  }
  const mapped = new Set(Object.values(mapping).filter(Boolean).map(h => columnKey(h!)))
  const fields: Record<string, string> = {}
  for (const [h, v] of Object.entries(raw)) {
    const k = columnKey(h).replace(/[^a-z0-9_]/g, '')
    if (!k || mapped.has(columnKey(h)) || k.startsWith('jeffi_')) continue
    const val = String(v ?? '').trim()
    if (val) fields[k] = val.slice(0, MAX_VALUE)
  }
  const key = email.valid ? `e:${email.value}` : `p:${phone.value}`
  return {
    contact: {
      row_key: key,
      name: text(get('name')),
      email: email.value,
      phone: phone.value,
      company: text(get('company')),
      city: text(get('city'), 120),
      tags: parseTags(get('tags')),
      fields,
      raw,
      email_valid: email.valid,
      phone_valid: phone.valid,
      consent: mapping.consent ? parseConsent(get('consent'), defaultConsent) : defaultConsent,
      source_row: sourceRow,
    },
  }
}

export interface Prepared {
  contacts: ContactRow[]
  invalid: number
  duplicates: number
  errors: { row: number; reason: string }[]
}

/** Every row of a table through the mapping; repeats of an earlier row's email or phone are dropped. */
export function prepareTable(t: Table, mapping: Mapping, defaultConsent: Consent): Prepared {
  const out: Prepared = { contacts: [], invalid: 0, duplicates: 0, errors: [] }
  const seen = new Set<string>()
  for (const r of t.rows) {
    const raw: Record<string, string> = {}
    t.headers.forEach((h, i) => {
      if (h) raw[h] = r.cells[i] ?? ''
    })
    const res = toContact(raw, mapping, defaultConsent, r.row)
    if ('error' in res) {
      out.invalid++
      if (out.errors.length < 200) out.errors.push({ row: r.row, reason: res.error })
      continue
    }
    const c = res.contact
    const alt = c.email_valid && c.phone_valid ? `p:${c.phone}` : null
    if (seen.has(c.row_key) || (alt && seen.has(alt))) {
      out.duplicates++
      if (out.errors.length < 200) out.errors.push({ row: r.row, reason: 'Duplicate of an earlier row' })
      continue
    }
    seen.add(c.row_key)
    if (alt) seen.add(alt)
    out.contacts.push(c)
  }
  return out
}
