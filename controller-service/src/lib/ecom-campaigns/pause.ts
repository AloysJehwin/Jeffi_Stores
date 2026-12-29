import { contactAddresses, e164, OWNER_ADDRESSES } from './people'
import { pool } from './suppression'
import { ANSWERED_DAYS, PAUSE } from './types'

// One pause per person before what we send by itself: a campaign message, on any channel, or a setup reminder goes out
// pauseDays() after the last one or after a WhatsApp message from Outreach. Outreach itself doesn't wait: its messages
// belong to a talk (a finished preview, an answer). Nobody gets one while their support conversation is open, nor for
// ANSWERED_DAYS after they wrote to us. Whoever is held waits with nothing recorded and gets the message once they are
// free, as long as the campaign runs.

const KEY = 'message_pause'

export type HoldReason = 'message' | 'answered' | 'support'
export interface Hold {
  reason: HoldReason
  /** Null while a support conversation is open. */
  until: string | null
}

const days = (n: string | number) => `make_interval(days => ${n})`

/**
 * CTEs that end in known(person, address), the owners behind the addresses, and held(address, reason, until): who gets
 * nothing now. `pause` is the SQL for the days between two messages; campaign messages (r) that match `same` are the
 * message itself on its other channel and don't count.
 */
export const heldSql = (pause: string, same = 'false') => `
  said AS (
    SELECT a.address, 'message' AS reason, r.sent_at + ${days(pause)} AS until
      FROM ecom_campaign_recipients r LEFT JOIN ecom_campaign_contacts x ON x.id = r.contact_id
     CROSS JOIN LATERAL unnest(ARRAY[r.destination::text] || ${contactAddresses('x')}) a(address)
     WHERE r.sent_at > now() - ${days(pause)} AND r.status IN ('sending', 'sent') AND NOT r.test AND r.bounced_at IS NULL AND NOT (${same})
    UNION ALL
    SELECT lower(o.email), 'message', m.sent_at + ${days(pause)} FROM onboarding_reminders m JOIN owners o ON o.id = m.owner_id
    UNION ALL
    SELECT c.phone, CASE m.direction WHEN 'in' THEN 'answered' ELSE 'message' END, m.created_at + CASE m.direction WHEN 'in' THEN ${days(ANSWERED_DAYS)} ELSE ${days(pause)} END
      FROM outreach_messages m JOIN outreach_contacts c ON c.id = m.contact_id
     WHERE m.created_at > now() - ${days(`GREATEST(${pause}, ${ANSWERED_DAYS})`)} AND (m.direction = 'in' OR COALESCE(m.status, '') NOT IN ('failed', 'skipped', 'captured'))
    UNION ALL
    -- Open until somebody answers or closes it: no end to count with.
    SELECT a.address, CASE s.status WHEN 'open' THEN 'support' ELSE 'answered' END,
           CASE s.status WHEN 'open' THEN NULL WHEN 'pending' THEN s.last_message_at ELSE s.last_owner_message_at END + ${days(ANSWERED_DAYS)}
      FROM owner_support_conversations s LEFT JOIN owners o ON o.id = s.owner_id
     CROSS JOIN LATERAL (VALUES (lower(s.contact_email)), (${e164('s.contact_phone')}), (lower(o.email))) a(address)
     WHERE s.status = 'open' OR s.last_message_at > now() - ${days(ANSWERED_DAYS)}
    UNION ALL
    -- A WhatsApp chat stays 'open' after our answer, so it ends like any other talk: ANSWERED_DAYS after their last word.
    -- One that only a workflow runs is no conversation with the team.
    SELECT t.phone, CASE WHEN w.talking THEN 'support' ELSE 'answered' END, t.last_inbound_at + ${days(ANSWERED_DAYS)}
      FROM team_wa_conversations t
     CROSS JOIN LATERAL (SELECT t.status = 'open' AND (t.taken_over_at IS NOT NULL OR NOT EXISTS (SELECT 1 FROM team_wa_messages m WHERE m.conversation_id = t.id AND m.sender_kind IN ('workflow', 'ai'))) AS talking) w
     WHERE t.last_inbound_at > now() - ${days(ANSWERED_DAYS)}
  ), known AS (
    SELECT COALESCE(o.merged_into, o.id) AS person, a.address
      FROM owners o LEFT JOIN onboarding_drafts d ON d.owner_id = o.id CROSS JOIN LATERAL unnest(${OWNER_ADDRESSES}) a(address) WHERE a.address <> ''
  ), held AS (
    SELECT s.address, s.reason, s.until
      FROM (SELECT * FROM said UNION ALL
            SELECT o.address, f.reason, f.until FROM said f JOIN known k ON k.address = f.address JOIN known o ON o.person = k.person AND o.address <> k.address) s
     WHERE s.address <> '' AND (s.until > now() OR (s.reason = 'support' AND s.until IS NULL))
  )`

/** One of contact c's valid addresses stands in the CTE `of`, in a row h that also matches `and`. */
export const atAddress = (c: string, of: string, and = '') =>
  `((${c}.email_valid AND EXISTS (SELECT 1 FROM ${of} h WHERE h.address = ${c}.email${and})) OR (${c}.phone_valid AND EXISTS (SELECT 1 FROM ${of} h WHERE h.address = ${c}.phone${and})))`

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

/** Which of these people, by their valid addresses, are held now: an open conversation first, else what lasts longest. */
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

const TURN = 'automatic_messages'

/**
 * fn while no other run sends by itself; null when one still does after waitMs. Campaigns and setup reminders write to the
 * same people and read who is held with their list, so two runs at once could both write to somebody.
 */
export async function inTurn<T>(fn: () => Promise<T>, waitMs = 0): Promise<T | null> {
  // Asked again rather than waited for: statement_timeout counts a wait for a lock too, and the small pool gets its
  // connection back in between.
  for (const end = Date.now() + waitMs; ; await new Promise(r => setTimeout(r, 1000))) {
    const done = await takeTurn()
    if (done) return await fn().finally(done)
    if (Date.now() >= end) return null
  }
}

/** Takes the lock on a connection that stays out of the pool, and returns what gives both back; null while another run has it. */
async function takeTurn(): Promise<(() => Promise<void>) | null> {
  const client = await pool().connect()
  // It idles while the run goes on: a lost connection must not take the process along.
  const lost = () => {}
  client.on('error', lost)
  const back = (broken: boolean) => {
    client.off('error', lost)
    client.release(broken)
  }
  let mine = false
  try {
    mine = !!(await client.query<{ ok: boolean }>(`SELECT pg_try_advisory_lock(hashtext($1)) AS ok`, [TURN])).rows[0]?.ok
  } finally {
    if (!mine) back(false)
  }
  // Closing the connection frees a lock that stayed on it.
  return mine ? async () => back(await client.query(`SELECT pg_advisory_unlock(hashtext($1))`, [TURN]).then(() => false, () => true)) : null
}
