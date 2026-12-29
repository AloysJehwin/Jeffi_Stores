import { e164, OWNER_ADDRESSES } from './people'
import { pool } from './suppression'
import { ANSWERED_DAYS, PAUSE } from './types'

// One pause per person over everything we send by itself: campaigns and scenarios on every channel, the setup reminders
// and Outreach's WhatsApp messages. After one of them the next waits pauseDays(). Nobody gets one while their support
// conversation is open, nor for ANSWERED_DAYS after they wrote to us. Whoever is held waits with nothing recorded and
// gets the message once they are free.

const KEY = 'message_pause'

export type HoldReason = 'message' | 'answered' | 'support'
export interface Hold {
  reason: HoldReason
  /** Null while the conversation is open. */
  until: string | null
}

const days = (n: string | number) => `make_interval(days => ${n})`

/**
 * CTEs that end in held(address, reason, until): who gets nothing now. `pause` is the SQL for the days between two
 * messages; campaign messages (r) that match `same` are the message itself on its other channel and don't count.
 */
export const heldSql = (pause: string, same = 'false') => `
  said AS (
    SELECT a.address, 'message' AS reason, r.sent_at + ${days(pause)} AS until
      FROM ecom_campaign_recipients r LEFT JOIN ecom_campaign_contacts x ON x.id = r.contact_id
     CROSS JOIN LATERAL (VALUES (r.destination::text), (x.email::text), (x.phone::text)) a(address)
     WHERE r.sent_at > now() - ${days(pause)} AND r.status IN ('sending', 'sent') AND NOT r.test AND r.bounced_at IS NULL AND NOT (${same})
    UNION ALL
    SELECT lower(o.email), 'message', m.sent_at + ${days(pause)} FROM onboarding_reminders m JOIN owners o ON o.id = m.owner_id
    UNION ALL
    SELECT c.phone, CASE m.direction WHEN 'in' THEN 'answered' ELSE 'message' END, m.created_at + CASE m.direction WHEN 'in' THEN ${days(ANSWERED_DAYS)} ELSE ${days(pause)} END
      FROM outreach_messages m JOIN outreach_contacts c ON c.id = m.contact_id
     WHERE m.created_at > now() - ${days(`GREATEST(${pause}, ${ANSWERED_DAYS})`)} AND (m.direction = 'in' OR COALESCE(m.status, '') NOT IN ('failed', 'skipped', 'captured'))
    UNION ALL
    SELECT a.address, CASE s.status WHEN 'open' THEN 'support' ELSE 'answered' END, CASE s.status WHEN 'pending' THEN s.last_message_at ELSE s.last_owner_message_at END + ${days(ANSWERED_DAYS)}
      FROM owner_support_conversations s LEFT JOIN owners o ON o.id = s.owner_id
     CROSS JOIN LATERAL (VALUES (lower(s.contact_email)), (${e164('s.contact_phone')}), (lower(o.email))) a(address)
     WHERE s.status = 'open' OR s.last_message_at > now() - ${days(ANSWERED_DAYS)}
    UNION ALL
    -- A chat only a workflow runs is no conversation with the team.
    SELECT t.phone, CASE WHEN w.talking THEN 'support' ELSE 'answered' END, t.last_inbound_at + ${days(ANSWERED_DAYS)}
      FROM team_wa_conversations t
     CROSS JOIN LATERAL (SELECT t.status = 'open' AND (t.taken_over_at IS NOT NULL OR NOT EXISTS (SELECT 1 FROM team_wa_messages m WHERE m.conversation_id = t.id AND m.sender_kind IN ('workflow', 'ai'))) AS talking) w
     WHERE t.last_inbound_at IS NOT NULL
  ), known AS (
    SELECT COALESCE(o.merged_into, o.id) AS person, a.address
      FROM owners o LEFT JOIN onboarding_drafts d ON d.owner_id = o.id CROSS JOIN LATERAL unnest(${OWNER_ADDRESSES}) a(address) WHERE a.address IS NOT NULL
  ), held AS (
    SELECT s.address, s.reason, CASE WHEN s.reason <> 'support' THEN s.until END AS until
      FROM (SELECT * FROM said UNION ALL
            SELECT o.address, f.reason, f.until FROM said f JOIN known k ON k.address = f.address JOIN known o ON o.person = k.person AND o.address <> k.address) s
     WHERE s.address IS NOT NULL AND (s.reason = 'support' OR s.until > now())
  )`

/** Contact c is held, by a hold h that also matches `and`. */
export const heldBy = (c: string, and = '') => `(EXISTS (SELECT 1 FROM held h WHERE h.address = ${c}.email${and}) OR EXISTS (SELECT 1 FROM held h WHERE h.address = ${c}.phone${and}))`

export async function pauseDays(): Promise<number> {
  const r = await pool().query<{ days: number | null }>(`SELECT days FROM platform_automations WHERE key = $1`, [KEY])
  return r.rows[0]?.days ?? PAUSE.default
}

export async function setPauseDays(n: number, by: string): Promise<void> {
  await pool().query(
    `INSERT INTO platform_automations (key, days, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE SET days = EXCLUDED.days, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [KEY, n, by.slice(0, 255)]
  )
}

/** Which of these people are held now: an open conversation first, else what lasts longest. */
export async function holds(people: { email: string | null; phone: string | null }[], pause: number): Promise<(Hold | null)[]> {
  const addresses = [...new Set(people.flatMap(p => [p.email, p.phone]).filter((a): a is string => !!a))]
  if (!addresses.length) return people.map(() => null)
  const r = await pool().query<Hold & { address: string }>(
    `WITH ${heldSql('$1::int')} SELECT DISTINCT ON (address) address, reason, until FROM held WHERE address = ANY($2::text[]) ORDER BY address, until DESC NULLS FIRST`,
    [pause, addresses]
  )
  const by = new Map(r.rows.map(x => [x.address, { reason: x.reason, until: x.until && new Date(x.until).toISOString() }]))
  return people.map(p => {
    const [a, b] = [p.email, p.phone].map(x => (x ? by.get(x) : undefined)).filter((h): h is Hold => !!h)
    return !b ? a ?? null : !a.until || (b.until && a.until >= b.until) ? a : b
  })
}
