import type { Pool, PoolClient } from 'pg'
import { noteLiveWrites } from './feed'
import { BEGINS, ENDS, ROLLBACK, writtenTables } from './tables'

/** Frames of the control plane (controlPlanePool): only the controller listens to them. */
export const CONTROL_PLANE_LIVE = 'control-plane'

// A pool that isn't the store's (db.ts tracks those) announces its committed writes too. Every pooled
// client is watched for its whole life: pool.query runs on one as well.
export function announcePoolWrites(pool: Pool, tenantId: string) {
  const tenant = { tenantId }
  pool.on('connect', (client: PoolClient) => {
    const query = client.query as (...args: any[]) => any
    const tables = new Set<string>()
    let inTransaction = false
    const settle = (text: string, ok: boolean) => {
      if (BEGINS.test(text) && ok) inTransaction = true
      else if (ENDS.test(text)) {
        inTransaction = false
        if (ROLLBACK.test(text)) tables.clear()
      }
      if (inTransaction) return
      if (ok) noteLiveWrites(tenant, tables)
      tables.clear()
    }
    ;(client as { query: unknown }).query = (...args: any[]) => {
      const first = args[0]
      const text: string = typeof first === 'string' ? first : (first?.text ?? '')
      for (const t of writtenTables(text, Array.isArray(args[1]) ? args[1] : first?.values)) tables.add(t)
      const cb = args[args.length - 1]
      if (typeof cb === 'function') {
        args[args.length - 1] = (err: unknown, res: unknown) => {
          settle(text, !err)
          cb(err, res)
        }
        return query.apply(client, args)
      }
      const result = query.apply(client, args)
      if (typeof result?.then !== 'function') return result
      return result.then(
        (value: unknown) => {
          settle(text, true)
          return value
        },
        (err: unknown) => {
          settle(text, false)
          throw err
        }
      )
    }
  })
}
