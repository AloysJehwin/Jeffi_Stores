// @vitest-environment node
//
// DB-backed (jeffi_test): the channel columns take any well-formed channel id, so a new sales channel needs no schema
// change, and refuse a malformed one. The migration that drops the old lists of channels runs twice.
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

const root = path.resolve(__dirname, '../../../../..')
const MIGRATION = fs.readFileSync(path.join(root, 'admin-service/database/migrations/2026-12-26_channel_checks_by_format.sql'), 'utf8')
// Every table whose channel column listed the channels by name.
const TABLES = [...MIGRATION.matchAll(/ALTER TABLE public\.(\w+) DROP CONSTRAINT IF EXISTS \1_channel_check;/g)].map(m => m[1])

describe.skipIf(!API_DB_ENABLED)('channel columns by format (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  const tag = uniqueSuffix()
  const event = (channel: string) =>
    db.query(`INSERT INTO marketplace_webhook_events (channel, event_key, event_type) VALUES ($1, $2, 'order.created')`, [channel, `fmt-${channel}-${tag}`])
  const violation = (p: Promise<unknown>) => p.then(() => 'stored', (e: { code?: string }) => e.code)

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
  })

  afterAll(async () => {
    await db.query(`DELETE FROM marketplace_webhook_events WHERE event_key LIKE $1`, [`fmt-%-${tag}`]).catch(() => {})
    await endPool()
  })

  it('runs the migration twice, and the tables keep a format check and no list', async () => {
    expect(TABLES).toHaveLength(18)
    await db.query(MIGRATION)
    await db.query(MIGRATION)
    const rows = await db.queryMany<{ t: string; c: string }>(
      `SELECT conrelid::regclass::text AS t, conname AS c FROM pg_constraint
        WHERE contype = 'c' AND conrelid::regclass::text = ANY($1::text[]) AND conname ~ '_channel_(check|format)$'`,
      [TABLES]
    )
    expect(rows.map(r => r.c).sort()).toEqual(TABLES.map(t => `${t}_channel_format`).sort())
  })

  it('stores a channel no list names, and refuses a malformed one', async () => {
    expect(await violation(event('demo_market'))).toBe('stored')
    expect(await violation(event('flipkart'))).toBe('stored')
    for (const bad of ['Demo', 'demo-1', 'd', '9demo', 'demo market']) expect([bad, await violation(event(bad))]).toEqual([bad, '23514'])
    expect(await violation(event('a_channel_too_long'))).toBe('22001')
  })
})
