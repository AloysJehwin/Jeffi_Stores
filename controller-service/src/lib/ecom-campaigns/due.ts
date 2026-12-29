import { atAddress, heldSql } from './pause'
import { contactAddresses } from './people'
import { audienceWhere, SUPPRESSED_SQL } from './segments'
import { pool } from './suppression'
import type { Campaign, Channel, Contact, Segment } from './types'

// Who a campaign's step is for right now, for the sender (engine.ts). Two contacts that share a valid address, or whose
// addresses belong to one owner, are one person: they get a step once per channel.

const DEST: Record<Channel, { col: string; valid: string }> = {
  email: { col: 'c.email', valid: 'c.email_valid' },
  whatsapp: { col: 'c.phone', valid: 'c.phone_valid' },
  sms: { col: 'c.phone', valid: 'c.phone_valid' },
}

export type Person = Pick<Contact, 'id' | 'name' | 'email' | 'phone' | 'company' | 'city' | 'fields' | 'consent'>
/** What names a person: their valid addresses and the owners' accounts behind these. */
export interface Names {
  addresses: string[]
  owners: string[] | null
}
export interface Candidate extends Person, Names {
  destination: string
  suppressed: boolean
  /** They have this step on this channel already, maybe as another contact. */
  taken: boolean
  /** Only their open support conversation keeps it from them. */
  busy: boolean
}
export const names = (x: Names) => [...x.addresses, ...(x.owners ?? [])]

/** What a run reads its people by. */
export interface Reading {
  segment: Segment
  /** Days between two messages to one person. */
  pause: number
  /** Contacts (row_key) of shops that can't be read just now: nobody writes to them on a guess. */
  unread: string[]
}

export const needsYes = (c: Campaign, channel: Channel) => c.require_consent || (!!c.scenario && channel !== 'email')
/** An email and a WhatsApp of one step count as one message, unless a day lies between them ($1 campaign, $2 step, $3 channel). */
const SAME_STEP = `r.campaign_id = $1 AND r.step = $2 AND r.channel <> $3 AND r.sent_at > now() - interval '1 day'`

/**
 * CTE got(address): everybody who has step $2 of campaign $1 on channel $3, by all their addresses. One that failed or came
 * back counts for its own address only: the person may get it at another.
 */
const GOT_SQL = `
  tried AS (
    SELECT DISTINCT a.address, f.fine
      FROM ecom_campaign_recipients r LEFT JOIN ecom_campaign_contacts x ON x.id = r.contact_id
     CROSS JOIN LATERAL (SELECT r.status <> 'failed' AND r.bounced_at IS NULL AS fine) f
     CROSS JOIN LATERAL unnest(ARRAY[r.destination::text] || CASE WHEN f.fine THEN ${contactAddresses('x')} END) a(address)
     WHERE r.campaign_id = $1 AND r.step = $2 AND r.channel = $3 AND NOT r.test AND (r.status IN ('sending', 'sent', 'failed') OR r.reason = 'duplicate')
  ), got AS (
    SELECT address FROM tried
    UNION SELECT o.address FROM tried t JOIN known k ON k.address = t.address JOIN known o ON o.person = k.person WHERE t.fine
  )`

/** CTE named(id, addresses, owners): the Names of the contacts in the CTE `of`. */
const namedSql = (of: string) => `
  named AS (
    SELECT p.id, array_agg(DISTINCT a.address) AS addresses, array_agg(DISTINCT k.person::text) FILTER (WHERE k.person IS NOT NULL) AS owners
      FROM ${of} p CROSS JOIN LATERAL unnest(${contactAddresses('p')}) a(address) LEFT JOIN known k ON k.address = a.address
     WHERE a.address IS NOT NULL GROUP BY p.id
  )`

const readable = (unread: string[], p: unknown[]) => (unread.length ? ` AND NOT (c.row_key = ANY($${p.push(unread)}::text[]))` : '')

/** Contacts due this step on this channel: step 0 is the segment; a later step is who got the one before, delayHours ago. */
function dueWhere(c: Campaign, k: number, channel: Channel, on: Reading, p: unknown[]): string {
  const step = c.steps[k]
  // A scenario's people wait, with no row written, until they allow WhatsApp or SMS.
  const yes = c.scenario && needsYes(c, channel) ? `c.consent = 'opted_in' AND ` : ''
  const base = `${yes}${DEST[channel].valid} AND NOT EXISTS (SELECT 1 FROM ecom_campaign_recipients r WHERE r.campaign_id = $1 AND r.contact_id = c.id AND r.step = $2 AND r.channel = $3 AND NOT r.test)${readable(on.unread, p)}`
  if (k === 0) return `${base} AND ${audienceWhere(on.segment.dataset_ids, on.segment.rules, p)}`
  p.push(step.delayHours)
  const prev = `FROM ecom_campaign_recipients q WHERE q.campaign_id = $1 AND q.contact_id = c.id AND q.step = $2 - 1 AND NOT q.test`
  const cond = step.when === 'not_opened' ? ` AND NOT EXISTS (SELECT 1 ${prev} AND q.opened_at IS NOT NULL)`
    : step.when === 'not_clicked' ? ` AND NOT EXISTS (SELECT 1 ${prev} AND q.clicked_at IS NOT NULL)` : ''
  return `${base} AND EXISTS (SELECT 1 ${prev} AND q.status = 'sent' AND q.sent_at <= now() - make_interval(hours => $${p.length}::int))${cond}`
}

/** Who is due: 'now' those free to get it, or only a row that says why not; 'left' everybody, whoever is busy last. */
export async function candidates(c: Campaign, k: number, channel: Channel, on: Reading, limit: number, who: 'now' | 'left' = 'now'): Promise<Candidate[]> {
  const p: unknown[] = [c.id, k, channel, on.pause]
  const where = dueWhere(c, k, channel, on, p)
  p.push(limit)
  const out = `(taken OR suppressed OR consent = 'opted_out'${needsYes(c, channel) ? ` OR consent <> 'opted_in'` : ''})`
  const r = await pool().query(
    `WITH ${heldSql('$4::int', SAME_STEP)}, ${GOT_SQL}, due AS (
       SELECT c.id, c.name, c.email, c.phone, c.email_valid, c.phone_valid, c.company, c.city, c.fields, c.consent, c.created_at, ${DEST[channel].col} AS destination, ${SUPPRESSED_SQL} AS suppressed,
              ${atAddress('c', 'got')} AS taken, ${atAddress('c', 'held')} AS waits, ${atAddress('c', 'held', ' AND h.until IS NULL')} AS talking
         FROM ecom_campaign_contacts c WHERE ${where}
     ), picked AS (
       SELECT due.*, talking AND NOT ${out} AS busy FROM due${who === 'now' ? ` WHERE NOT waits OR ${out}` : ''} ORDER BY busy, created_at, id LIMIT $${p.length}
     ), ${namedSql('picked')}
     SELECT p.*, n.addresses, n.owners FROM picked p JOIN named n ON n.id = p.id ORDER BY p.busy, p.created_at, p.id`,
    p
  )
  return r.rows
}

export type Fate = 'already' | 'opted_out' | 'no_consent' | 'suppressed' | 'duplicates' | 'held' | 'go'

/** What the first step means for each of its contacts now, in the order they are written to; the ones it goes to with their names. */
export async function everybody(c: Campaign, channel: Channel, on: Reading): Promise<({ fate: Fate } & Names)[]> {
  const p: unknown[] = [c.id, 0, channel, on.pause, needsYes(c, channel)]
  const where = audienceWhere(on.segment.dataset_ids, on.segment.rules, p) + readable(on.unread, p)
  const r = await pool().query(
    `WITH ${heldSql('$4::int', SAME_STEP)}, ${GOT_SQL}, a AS (
       SELECT c.id, c.created_at, c.email, c.phone, c.email_valid, c.phone_valid,
              CASE WHEN EXISTS (SELECT 1 FROM ecom_campaign_recipients r WHERE r.campaign_id = $1 AND r.contact_id = c.id AND r.step = $2 AND r.channel = $3 AND NOT r.test) THEN 'already'
                   WHEN c.consent = 'opted_out' THEN 'opted_out' WHEN $5::boolean AND c.consent <> 'opted_in' THEN 'no_consent'
                   WHEN ${SUPPRESSED_SQL} THEN 'suppressed' WHEN ${atAddress('c', 'got')} THEN 'duplicates' WHEN ${atAddress('c', 'held')} THEN 'held' ELSE 'go' END AS fate
         FROM ecom_campaign_contacts c WHERE ${DEST[channel].valid} AND ${where}
     ), free AS (SELECT * FROM a WHERE fate = 'go'), ${namedSql('free')}
     SELECT a.fate, n.addresses, n.owners FROM a LEFT JOIN named n ON n.id = a.id ORDER BY a.created_at, a.id`,
    p
  )
  return r.rows
}
