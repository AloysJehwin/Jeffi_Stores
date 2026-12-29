import { outreachPool } from './db'

// A contact's WhatsApp messages are handled in the order they came. Each is stored before its files are fetched, and is
// 'receiving' until it was given to the workflows when it has files to fetch or came behind such a message; the ones
// after it wait for that. No connection is held meanwhile, and a message left behind by a crash stops counting.

const LEFT_BEHIND_S = 25
const WAIT_MS = 20_000
const POLL_MS = 250

export interface StoredInbound {
  id: string
  /** The row is 'receiving' until handedOver. */
  receiving: boolean
  /** The contact's earlier messages that were still 'receiving' when this one was stored. */
  behind: string[]
}

/** The message's row, stored one at a time per contact; null when this provider message was already stored. */
export async function storeInbound(contactId: string, m: { body: string; providerMessageId: string | null; hasFiles: boolean }): Promise<StoredInbound | null> {
  const client = await outreachPool().connect()
  try {
    await client.query('BEGIN')
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`wa-in:${contactId}`])
    if (m.providerMessageId) {
      const dup = await client.query(`SELECT id FROM outreach_messages WHERE contact_id = $1 AND direction = 'in' AND provider_message_id = $2 LIMIT 1`, [contactId, m.providerMessageId])
      if (dup.rows.length) {
        await client.query('ROLLBACK')
        return null
      }
    }
    const earlier = await client.query(
      `SELECT id FROM outreach_messages WHERE contact_id = $1 AND direction = 'in' AND status = 'receiving' AND created_at > clock_timestamp() - make_interval(secs => $2)`,
      [contactId, LEFT_BEHIND_S]
    )
    const behind = earlier.rows.map(r => r.id as string)
    const receiving = m.hasFiles || behind.length > 0
    // clock_timestamp(), not now(): the chat sorts by it, and a transaction that waited for the lock began before the other's row.
    const r = await client.query(
      `INSERT INTO outreach_messages (contact_id, direction, body, provider_message_id, status, created_at) VALUES ($1,'in',$2,$3,$4,clock_timestamp()) RETURNING id`,
      [contactId, m.body, m.providerMessageId, receiving ? 'receiving' : 'received']
    )
    await client.query('COMMIT')
    return { id: r.rows[0].id, receiving, behind }
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

/** Waits until none of these messages is 'receiving' any more; some seconds at most. */
export async function waitForEarlier(ids: string[]): Promise<void> {
  for (const until = Date.now() + WAIT_MS; ids.length && Date.now() < until; await new Promise(done => setTimeout(done, POLL_MS))) {
    const r = await outreachPool()
      .query(`SELECT 1 FROM outreach_messages WHERE id = ANY($1::uuid[]) AND status = 'receiving' AND created_at > clock_timestamp() - make_interval(secs => $2) LIMIT 1`, [ids, LEFT_BEHIND_S])
      .catch(() => null)
    if (!r?.rows.length) return
  }
}

/** The message was given to the workflows, or that failed: the ones after it go on. Never throws. */
export async function handedOver(id: string): Promise<void> {
  await outreachPool()
    .query(`UPDATE outreach_messages SET status = 'received' WHERE id = $1 AND status = 'receiving'`, [id])
    .catch(e => console.error('[outreach] inbound message left receiving', (e as Error)?.message))
}
