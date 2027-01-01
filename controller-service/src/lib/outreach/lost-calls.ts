import { RECORDING_KEY } from './call-events'
import { outreachPool } from './db'

/** Calls whose contact is gone: the recording first, then the row, which is the only place that names the file. How many went. */
export async function eraseLostCalls(): Promise<number> {
  const db = outreachPool()
  const lost = await db.query(
    `SELECT c.id, c.recording_key FROM outreach_calls c
      WHERE c.contact_id IS NOT NULL AND c.recording_key IS NOT NULL AND NOT EXISTS (SELECT 1 FROM outreach_contacts o WHERE o.id = c.contact_id) LIMIT 50`
  )
  const calls = (lost.rows as { id: string; recording_key: string }[]).filter(c => RECORDING_KEY.test(c.recording_key))
  if (!calls.length) return 0
  const { deletePlatformObject } = await import('@/lib/shared/s3')
  let gone = 0
  for (const c of calls) {
    try {
      await deletePlatformObject(c.recording_key)
    } catch (e) {
      console.warn(`[outreach] recording of call ${c.id} was not removed yet:`, (e as Error)?.message)
      continue
    }
    gone += (await db.query(`DELETE FROM outreach_calls WHERE id = $1`, [c.id])).rowCount ?? 0
  }
  console.info(`[outreach] ${gone} call(s) of erased contacts removed with their recordings`)
  return gone
}
