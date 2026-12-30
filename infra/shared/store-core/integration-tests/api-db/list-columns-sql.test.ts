// @vitest-environment node
//
// DB-backed (jeffi_test): every extra column a list offers reads, and sorts, as Postgres accepts on the current schema.
// Lists on another database are left to their own tests; a request's context only feeds filters. Runs in a rolled-back transaction.
import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { columnSorts, columnValuesQuery, listColumnsOf } from '@jeffi/list-filters'
import { API_DB_ENABLED, requireTestDb } from '../db/harness'
import { endPool } from '../db/helpers'

describe.skipIf(!API_DB_ENABLED)("the lists' extra columns (real DB)", () => {
  let c: PoolClient

  beforeAll(() => requireTestDb())
  beforeEach(async () => {
    const db = await import('@/lib/shared/db')
    c = await db.getClient()
    await c.query('BEGIN')
  })
  afterEach(async () => {
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(endPool)

  it('read and sort on every list of the registry', async () => {
    const { FILTER_ENTITIES } = await import('@/lib/filters/registry')
    const failed: string[] = []
    const run = async (what: string, sql: string, params: unknown[] = []) => {
      await c.query('SAVEPOINT col')
      try {
        await c.query(sql, params)
      } catch (err) {
        failed.push(`${what}: ${(err as Error).message}`)
      }
      await c.query('ROLLBACK TO SAVEPOINT col')
    }
    let lists = 0
    // Every column, also those that take a scope of their own.
    const everyScope = () => true
    for (const [key, e] of Object.entries(FILTER_ENTITIES)) {
      const cols = listColumnsOf(e, everyScope)
      if (!cols.length || e.db) continue
      lists++
      const q = columnValuesQuery(e, cols.map(col => col.key), ['00000000-0000-0000-0000-000000000000'], {}, everyScope)!
      await run(key, q.sql, q.params)
      for (const [sort, sql] of Object.entries(columnSorts(e))) await run(`${key} sorted by ${sort}`, `SELECT 1 FROM ${e.root} ${e.alias} ORDER BY ${sql} LIMIT 0`)
    }
    expect(failed).toEqual([])
    expect(lists).toBeGreaterThan(10)
  })
})
