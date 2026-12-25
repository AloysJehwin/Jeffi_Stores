// @vitest-environment node
//
// DB-backed (jeffi_test): what the database fills in on the store's clock (public.store_tz()), India's when the store
// names none: a task's due day, set by the tasks trigger, and the zone of a device the app registers without one.
// And the net amount the sales exports print, by public.store_country(). Each case runs in a transaction that is rolled back.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { netAmount } from '@jeffi/list-filters'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

// registerDevice's query runs in the case's transaction.
const tx = vi.hoisted(() => ({ client: null as PoolClient | null }))
vi.mock('@/lib/shared/db', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/shared/db')>()
  return {
    ...real,
    queryOne: async (sql: string, params?: unknown[]) =>
      tx.client ? ((await tx.client.query(sql, params)).rows[0] ?? null) : real.queryOne(sql, params),
  }
})

describe.skipIf(!API_DB_ENABLED)('the store clock in the database (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let devices: typeof import('@/lib/push/devices')
  let c: PoolClient
  const tag = uniqueSuffix()
  // 22:30 UTC on 24 December: 23:30 in Berlin, 04:00 on 25 December in India.
  const dueDay = async () =>
    (
      await c.query<{ d: string }>(`INSERT INTO tasks (title, due_at) VALUES ($1, $2) RETURNING due_date::text AS d`, [
        `Due ${tag}`,
        '2026-12-24T22:30:00Z',
      ])
    ).rows[0].d
  const deviceZone = async () => {
    const token = `token-${tag}`
    await devices.registerDevice({ token, platform: 'android' }, null)
    return (await c.query<{ timezone: string }>(`SELECT timezone FROM push_devices WHERE token = $1`, [token])).rows[0].timezone
  }
  const setting = async (key: string, value: string | null) => {
    await c.query(`DELETE FROM site_settings WHERE key = $1`, [key])
    if (value) await c.query(`INSERT INTO site_settings (key, value) VALUES ($1, $2)`, [key, value])
  }
  const storeZone = (tz: string | null) => setting('store_time_zone', tz)

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    devices = await import('@/lib/push/devices')
  })
  beforeEach(async () => {
    c = await db.getClient()
    await c.query('BEGIN')
    tx.client = c
  })
  afterEach(async () => {
    tx.client = null
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(endPool)

  it("keeps India's due day and device zone for a store that names no zone", async () => {
    await storeZone(null)
    expect(await dueDay()).toBe('2026-12-25')
    expect(await deviceZone()).toBe('Asia/Kolkata')
  })

  it('gives a store in Germany its own due day and device zone', async () => {
    await storeZone('Europe/Berlin')
    expect(await dueDay()).toBe('2026-12-24')
    expect(await deviceZone()).toBe('Europe/Berlin')
  })

  it("counts an untaxed sale abroad at its total before tax, and leaves India's figure alone", async () => {
    // One sale without a tax, one with VAT of 19 inside its 119.
    const net = async () =>
      (
        await c.query<{ net: string }>(
          `SELECT (${netAmount('s')})::text AS net
             FROM (VALUES (1, NULL::jsonb, 119, 0), (2, '[]'::jsonb, 119, 100)) s(n, tax_lines, total_amount, taxable_amount) ORDER BY n`
        )
      ).rows.map(row => row.net)
    await setting('store_country', null)
    expect(await net()).toEqual(['0', '100'])
    await setting('store_country', 'DE')
    expect(await net()).toEqual(['119', '100'])
  })
})
