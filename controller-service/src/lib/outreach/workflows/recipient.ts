import { contactProgram, SHOWCASE_PROGRAM } from '../agent/jobs'
import { outreachPool } from '../db'
import { unlessSaid } from '../lead-facts'
import { normalizePhone } from '../phone'
import { getProgramState } from '../program-state'
import { isSuppressed } from '../suppress'
import { LANGUAGES, type OutreachContact } from '../types'
import { WorkflowError } from './store'

// The phone ledger: a number a workflow reaches becomes a row in outreach_contacts, because calls, messages, jobs and
// consent are keyed on contact_id. The row is never read as input data; its display columns are a cache for in-call tools.

/** What a run without a recipient (subject 'none') hands to nodes that do not read one. */
export const NO_CONTACT: OutreachContact = Object.freeze({ id: '', phone: '', business_name: null, owner_name: null, extra: {}, status: 'new', kind: 'lead' }) as unknown as OutreachContact

export interface RecipientDisplay {
  name?: string | null
  business_name?: string | null
  category?: string | null
  city?: string | null
  language?: string | null
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim())

/**
 * The ledger row for a phone. A new number is inserted (source 'workflow', status 'new'). On an existing row the display
 * columns are overwritten from the non-empty given values when `overwrite`, else only blanks are filled; what a person
 * said (lead-facts.ts) stays either way; extra, status, consent, opt-out, list and DND are never written.
 */
export async function upsertRecipient(phone: string, opts: { display?: RecipientDisplay; overwrite?: boolean; kind?: 'lead' | 'shopper' } = {}): Promise<OutreachContact> {
  const e164 = normalizePhone(phone)
  if (!e164) throw new WorkflowError(`Not a valid Indian mobile number: ${text(phone) || '(blank)'}`)
  const kind = opts.kind ?? 'lead'
  const d = opts.display ?? {}
  const business = text(d.business_name) || null
  const owner = text(d.name) || null
  const category = text(d.category) || null
  const city = text(d.city) || null
  const language = (LANGUAGES as readonly string[]).includes(text(d.language)) ? text(d.language) : null
  const insertBusiness = kind === 'shopper' ? business : business ?? e164
  const r = await outreachPool().query(
    `INSERT INTO outreach_contacts AS c (program, phone, business_name, kind, owner_name, category, city, language, source, status)
     VALUES ($1, $2, $10, $8, $4, $5, $6, $7, 'workflow', 'new')
     ON CONFLICT (program, phone) DO UPDATE SET
       business_name = ${unlessSaid('c', 'business_name', 'businessName', `CASE WHEN $9::boolean OR NULLIF(c.business_name, '') IS NULL OR c.business_name = c.phone THEN COALESCE(NULLIF($3, ''), c.business_name) ELSE c.business_name END`)},
       owner_name = ${unlessSaid('c', 'owner_name', 'ownerName', `CASE WHEN $9::boolean OR NULLIF(c.owner_name, '') IS NULL THEN COALESCE(NULLIF($4, ''), c.owner_name) ELSE c.owner_name END`)},
       category = ${unlessSaid('c', 'category', 'whatTheyDo', `CASE WHEN $9::boolean OR NULLIF(c.category, '') IS NULL THEN COALESCE(NULLIF($5, ''), c.category) ELSE c.category END`)},
       city = ${unlessSaid('c', 'city', 'city', `CASE WHEN $9::boolean OR NULLIF(c.city, '') IS NULL THEN COALESCE(NULLIF($6, ''), c.city) ELSE c.city END`)},
       language = ${unlessSaid('c', 'language', 'language', `CASE WHEN $9::boolean OR NULLIF(c.language, '') IS NULL THEN COALESCE(NULLIF($7, ''), c.language) ELSE c.language END`)},
       updated_at = now()
     RETURNING c.*`,
    [kind === 'shopper' ? contactProgram('shopper') : SHOWCASE_PROGRAM, e164, business, owner, category, city, language, kind, !!opts.overwrite, insertBusiness]
  )
  return r.rows[0]
}

/** Why this number may not be reached: on the suppression list, or opted out or suppressed on any program's row. */
export async function recipientRefusal(phone: string): Promise<'opted_out' | 'suppressed' | null> {
  const e164 = normalizePhone(phone) ?? phone
  if (await isSuppressed(e164)) return 'suppressed'
  const r = await outreachPool().query(`SELECT status, opted_out_at FROM outreach_contacts WHERE phone = $1`, [e164])
  const rows = (r.rows ?? []) as { status: string | null; opted_out_at: unknown }[]
  if (rows.some(x => x.opted_out_at || x.status === 'opted_out')) return 'opted_out'
  if (rows.some(x => x.status === 'suppressed')) return 'suppressed'
  return null
}

/** True when the number is one of the program's test numbers. */
export async function isTestNumber(phone: string): Promise<boolean> {
  const e164 = normalizePhone(phone)
  if (!e164) return false
  const state = await getProgramState(SHOWCASE_PROGRAM)
  return (state?.test_numbers ?? []).includes(e164)
}

/** What {{recipient.*}} sees: the number this node reaches. */
export const recipientScope = (c: OutreachContact): Record<string, unknown> => (c === NO_CONTACT || !c.id ? {} : { phone: c.phone, language: c.language })
