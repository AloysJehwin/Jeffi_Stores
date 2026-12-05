import type pg from 'pg'
import { mainPool } from '@jeffi/tenancy'

// The pollers run in one pod: the holder of a Postgres advisory lock. The lock lasts as long as the connection that
// took it, so when that pod stops, or loses the database, another takes over at its next tick.

// A holder that vanishes without closing (a lost server) is dropped by Postgres in about 90 s, not its 2 h default.
const KEEPALIVE = 'SET tcp_keepalives_idle = 60; SET tcp_keepalives_interval = 10; SET tcp_keepalives_count = 3'
const TRY_LOCK = `SELECT pg_try_advisory_lock(hashtext('jeffi.messaging.pollers'), hashtext($1)) AS locked`

/** Whether this process holds the lock named by `key`, taking it if nobody does. */
export function advisoryLeader(pool: Pick<pg.Pool, 'connect'>, key: string, log: (m: string) => void = console.warn) {
  let held: pg.PoolClient | null = null
  let pending: Promise<boolean> | null = null

  const drop = () => {
    const c = held
    held = null
    c?.release(true)
  }

  async function check() {
    if (held) {
      try {
        // A dead network never answers: give up rather than stall every tick behind it.
        await held.query({ text: 'SELECT 1', query_timeout: 5000 } as pg.QueryConfig)
        return true
      } catch {
        drop()
      }
    }
    const client = await pool.connect()
    const lost = () => { if (held === client) drop() }
    client.on('error', lost)
    try {
      await client.query(KEEPALIVE)
      if ((await client.query(TRY_LOCK, [key])).rows[0]?.locked) {
        held = client
        return true
      }
    } catch (e) {
      client.release(true)
      throw e
    }
    client.off('error', lost)
    client.release()
    return false
  }

  // Ticks that coincide share one answer: a second connect would wait behind the held client.
  return () =>
    (pending ??= check()
      .catch(e => {
        log(`poller lock: ${e?.message}`)
        return false
      })
      .finally(() => { pending = null }))
}

let leads: (() => Promise<boolean>) | undefined

/** `run` on the pod that leads; on the others the tick does nothing. */
export const onlyLeader = (run: () => unknown) => async () => {
  // A pool of its own: the held client must not keep the main pool from closing at shutdown.
  leads ??= advisoryLeader(mainPool(process.env.MESSAGING_DATABASE_URL!, 1), process.env.SERVICE_TENANT_SLUG || 'platform')
  if (await leads()) await run()
}
