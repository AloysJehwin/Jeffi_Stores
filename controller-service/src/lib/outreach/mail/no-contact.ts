import 'server-only'
import { addSuppression as blockMail, suppressedAmong, suppressionKey, type SuppressionReason } from '@controller/lib/ecom-campaigns/suppression'
import { outreachPool } from '../db'
import { recordEvent } from '../events'
import { normalizePhone } from '../phone'
import { addSuppression as blockCalls } from '../suppress'
import { endThreads } from './threads'
import { OPEN_STATES, type EndReason } from './model'

// One no counts on every way we reach a business. Two lists hold it: outreach_suppressions (Indian mobiles, asked before
// each call and WhatsApp) and ecom_marketing_suppressions (mail addresses and foreign numbers, asked before each mail and
// campaign). Everything here reads and writes both.

export interface Handles {
  phones?: (string | null | undefined)[]
  emails?: (string | null | undefined)[]
}
interface Known {
  phones: string[]
  emails: string[]
  shops: string[]
}

const only = (values: (string | null | undefined)[] | undefined, channel: 'phone' | 'email') => [
  ...new Set((values ?? []).flatMap(v => (v ? suppressionKey(v) ?? [] : [])).filter(k => k.channel === channel).map(k => k.value)),
]

/** Which of these numbers and addresses must not be contacted, on either list. */
export const refusedAmong = (who: Handles): Promise<Set<string>> => suppressedAmong(only(who.emails, 'email'), only(who.phones, 'phone'))

/** The listed shops behind these, with every number and address they share: whoever answers at one of them is the same business. */
async function sameBusiness(who: Handles): Promise<Known> {
  const known: Known = { phones: only(who.phones, 'phone'), emails: only(who.emails, 'email'), shops: [] }
  // A shop's other address may be on a second shop's entry: a few rounds find them all.
  for (let round = 0; round < 4; round++) {
    const r = await outreachPool().query(
      `SELECT s.id::text AS shop, s.phone, s.email FROM outreach_shops s WHERE s.phone = ANY($1::text[]) OR s.email = ANY($2::text[])
          OR s.id IN (SELECT t.shop_id FROM outreach_mail_threads t WHERE t.address = ANY($2::text[]) AND NOT t.is_test)
       UNION
       SELECT NULL, c.phone, lower(c.extra->>'email') FROM outreach_contacts c WHERE c.phone = ANY($1::text[]) OR lower(c.extra->>'email') = ANY($2::text[])`,
      [known.phones, known.emails]
    )
    const rows = r.rows as { shop: string | null; phone: string | null; email: string | null }[]
    const next: Known = {
      phones: [...new Set([...known.phones, ...only(rows.map(x => x.phone), 'phone')])],
      emails: [...new Set([...known.emails, ...only(rows.map(x => x.email), 'email')])],
      shops: [...new Set(rows.flatMap(x => x.shop ?? []))],
    }
    const same = next.phones.length === known.phones.length && next.emails.length === known.emails.length
    Object.assign(known, next)
    if (same) break
  }
  return known
}

/** What staff read on the list of numbers. */
const WORDS: Record<No['why'], string> = {
  said_no: 'Answered an email with a no',
  link: 'Clicked "stop" in an email',
  preview: 'Removed its store preview',
  other_way: 'Said no on another channel',
  complaint: 'Called an email of ours spam',
}

export interface No {
  /** How it came, as the lists keep it. */
  as: Exclude<SuppressionReason, 'bounced'>
  why: Extract<EndReason, 'said_no' | 'link' | 'preview' | 'other_way' | 'complaint'>
  source: string
  actor: string
}

/** They want nothing more from us: numbers and addresses onto the lists, their shops off ours, waiting mails cancelled. */
export async function saysNo(who: Handles, no: No): Promise<void> {
  const b = await sameBusiness(who)
  const listed = await suppressedAmong(b.emails, b.phones)
  for (const phone of b.phones.filter(p => !listed.has(p))) {
    if (normalizePhone(phone)) await blockCalls(phone, { reason: WORDS[no.why], source: no.source, actor: no.actor })
    else await blockMail(phone, no.as, no.source)
  }
  for (const email of b.emails.filter(e => !listed.has(e))) await blockMail(email, no.as, no.source)
  await drop(b.shops, no.actor)
  if (b.emails.length) await endThreads({ addresses: b.emails }, 'stopped', no.why)
}

async function drop(shops: string[], actor: string): Promise<void> {
  if (!shops.length) return
  const r = await outreachPool().query(`UPDATE outreach_shops SET status = 'dropped', updated_at = now() WHERE id = ANY($1::uuid[]) AND status = 'found'`, [shops])
  if (r.rowCount) await recordEvent(null, 'shops_dropped', { actor, data: { ids: shops, count: r.rowCount, saidNo: true } })
}

/**
 * A no that came another way (a call, WhatsApp, a campaign's link, a person who typed it in) reaches the shop list and the
 * waiting mails within minutes, and one a campaign took by phone reaches the callers. How many it was.
 */
export async function spreadNoes(limit = 50): Promise<number> {
  const db = outreachPool()
  const byPhone = await db.query(
    `SELECT m.value FROM ecom_marketing_suppressions m WHERE m.channel = 'phone' AND m.reason <> 'bounced' AND m.value ~ '^\\+91[6-9]\\d{9}$'
        AND NOT EXISTS (SELECT 1 FROM outreach_suppressions o WHERE o.phone = m.value) LIMIT $1`,
    [limit]
  )
  for (const { value } of byPhone.rows as { value: string }[]) await blockCalls(value, { reason: WORDS.other_way, source: 'marketing', actor: 'system' })
  const r = await db.query(
    `WITH no AS (SELECT phone AS v FROM outreach_suppressions UNION SELECT value FROM ecom_marketing_suppressions WHERE reason <> 'bounced')
     SELECT s.phone, s.email FROM outreach_shops s WHERE s.status = 'found' AND (s.phone IN (SELECT v FROM no) OR s.email IN (SELECT v FROM no))
     UNION
     SELECT NULL, t.address FROM outreach_mail_threads t WHERE NOT t.is_test AND t.state = ANY($2::text[]) AND t.address IN (SELECT v FROM no)
     LIMIT $1`,
    [limit, OPEN_STATES]
  )
  for (const { phone, email } of r.rows as { phone: string | null; email: string | null }[]) {
    await saysNo({ phones: [phone], emails: [email] }, { as: 'manual', why: 'other_way', source: 'no_contact', actor: 'system' })
  }
  return byPhone.rows.length + r.rows.length
}
