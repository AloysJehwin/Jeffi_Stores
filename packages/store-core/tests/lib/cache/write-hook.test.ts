// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ invalidateTags: vi.fn(async (_tags: string[]) => {}), configured: true }))
vi.mock('@/lib/cache/index', () => ({ invalidateTags: h.invalidateTags, cacheConfigured: () => h.configured }))

import { trackWrites, writtenDomains } from '@/lib/cache/write-hook'

describe('writtenDomains', () => {
  it.each([
    ['UPDATE products SET name = $1', ['catalog']],
    ['insert into public.site_settings (key, value) values ($1, $2)', ['settings']],
    ['DELETE FROM "categories" WHERE id = $1', ['catalog']],
    ['WITH x AS (UPDATE product_variants SET price = 1 RETURNING id) SELECT * FROM x', ['catalog']],
    ['INSERT INTO site_pages (a) VALUES (1) ON CONFLICT (a) DO UPDATE SET a = 2', ['site']],
    ['TRUNCATE TABLE ONLY hero_slides', ['site']],
    ['SELECT updated_at FROM products FOR UPDATE', []],
    ['UPDATE orders SET status = $1', []],
    ['SELECT * FROM products', []],
  ])('%s', (sql, domains) => {
    expect(writtenDomains(sql)).toEqual(domains)
  })

  it('ignores job records kept in site_settings', () => {
    const sql = 'INSERT INTO site_settings (key, value) VALUES ($1, $2)'
    expect(writtenDomains(sql, ['cron_last_run_x', 'now'])).toEqual([])
    expect(writtenDomains(sql, ['store_name', 'x'])).toEqual(['settings'])
  })
})

describe('trackWrites', () => {
  beforeEach(() => {
    h.configured = true
    h.invalidateTags.mockClear()
  })
  const fakeClient = () => {
    const query = vi.fn(async (_sql: string) => ({ rows: [] }))
    const release = vi.fn()
    return { client: { query, release } as any, query, release }
  }

  it('invalidates once, after the commit', async () => {
    const { client, query } = fakeClient()
    trackWrites(client, { tenantId: 't1' })
    await client.query('BEGIN')
    await client.query('UPDATE products SET name = $1')
    await client.query('SAVEPOINT s')
    await client.query('ROLLBACK TO SAVEPOINT s')
    expect(h.invalidateTags).not.toHaveBeenCalled()
    await client.query('COMMIT')
    expect(h.invalidateTags).toHaveBeenCalledWith(['store:t1:catalog'])
    expect(h.invalidateTags).toHaveBeenCalledTimes(1)
    expect(query).toHaveBeenCalledTimes(5)
  })

  it('invalidates an autocommit write, and hands the client back as it was', async () => {
    const { client, query, release } = fakeClient()
    trackWrites(client, { tenantId: 't1' })
    await client.query('DELETE FROM brands')
    expect(h.invalidateTags).toHaveBeenCalledWith(['store:t1:catalog'])
    client.release()
    expect(release).toHaveBeenCalledTimes(1)
    expect(client.query).toBe(query)
    expect(client.release).toBe(release)
  })

  it('leaves the client alone with no Redis', () => {
    h.configured = false
    const { client, query } = fakeClient()
    trackWrites(client, null)
    expect(client.query).toBe(query)
  })
})
