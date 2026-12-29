import { getShowcaseById } from '@/lib/showcase/store'
import { refitDesign } from '@controller/lib/showcase-builder/design'
import { outreachPool } from '../db'

// What changes one site's page from the call path waits its turn: the wishes in the order asked, and the design drawn
// again for new pictures or words between them, so neither writes over the other. In this process by a queue, across
// pods by an advisory lock. Never wait for the queue from inside it: start the inner work and let it queue.

/** How long a turn waits for the one before it on another pod before it goes ahead anyway. */
const LOCK_WAIT_MS = 60_000

const errText = (err: unknown) => ((err as Error)?.message || 'unknown error').slice(0, 300)
const queues = new Map<string, Promise<unknown>>()

/** fn after the site's earlier turns. */
export async function inOrder<T>(siteId: string, fn: () => Promise<T>): Promise<T> {
  const run = (queues.get(siteId) ?? Promise.resolve()).catch(() => {}).then(() => locked(`showcase-change:${siteId}`, fn))
  queues.set(siteId, run)
  try {
    return await run
  } finally {
    if (queues.get(siteId) === run) queues.delete(siteId)
  }
}

async function locked<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const client = await Promise.resolve()
    .then(() => outreachPool().connect())
    .catch(() => null)
  if (!client) return fn()
  let got = false
  try {
    for (const until = Date.now() + LOCK_WAIT_MS; ; await new Promise(r => setTimeout(r, 200))) {
      const r = await client.query('SELECT pg_try_advisory_lock(hashtext($1)) AS ok', [key]).catch(() => null)
      // No lock to be had at all: go ahead rather than wait.
      if (!r) break
      got = !!r.rows?.[0]?.ok
      if (got || Date.now() >= until) break
    }
    return await fn()
  } finally {
    if (got) await client.query('SELECT pg_advisory_unlock(hashtext($1))', [key]).catch(() => {})
    try {
      client.release()
    } catch {}
  }
}

/** The worn design drawn again for what the site has when its turn comes (free); false when nothing changed or it failed. */
export async function redraw(siteId: string): Promise<boolean> {
  return inOrder(siteId, async () => {
    const site = await getShowcaseById(siteId)
    return site ? refitDesign(site) : false
  }).catch(err => (console.warn(`[outreach-build] design not drawn again for ${siteId}: ${errText(err)}`), false))
}
