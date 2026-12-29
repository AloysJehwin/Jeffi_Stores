// @vitest-environment node
//
// DB-backed (jeffi_test): Returns > Overview names the declarations of withdrawal still open first under "Needs attention",
// with the store's day the oldest came in and a link to its tab; handled ones don't count, and replacements have none.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

type Handler = (req: any) => Promise<Response>

describe.skipIf(!API_DB_ENABLED)('Returns overview: withdrawals waiting (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let returns: Handler
  let replacements: Handler
  let invalidateRegion: () => void
  let sid = ''
  const tag = uniqueSuffix()
  const ids: string[] = []
  const GERMANY = { store_country: 'DE', store_currency: 'EUR', store_time_zone: 'Europe/Berlin' }
  let settings: { key: string; value: string }[] = []

  const attention = async (get: Handler, path: string) => {
    const res = await get(await apiRequest('GET', `http://localhost/api/admin/${path}/overview?from=2026-12-01&to=2026-12-31`, { sid }))
    expect(res.status).toBe(200)
    return (await res.json()).attention as { key: string; severity: string; title: string; href?: string; i18n?: any }[]
  }
  const declare = async (receivedAt: string, handled = false) => {
    const row = await db.queryOne<{ id: string }>(
      `INSERT INTO withdrawal_requests (full_name, order_reference, email, locale, received_at, handled_at)
       VALUES ('A. Kunde', $1, 'kunde@example.com', 'de', $2, $3) RETURNING id`,
      [`WD-${tag}-${ids.length}`, receivedAt, handled ? receivedAt : null]
    )
    ids.push(row!.id)
    return row!.id
  }
  const openNow = async () => Number((await db.queryOne<{ n: string }>(`SELECT COUNT(*) AS n FROM withdrawal_requests WHERE handled_at IS NULL`))!.n)

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    returns = (await import('@admin/app/api/(admin)/admin/returns/overview/route')).GET as Handler
    replacements = (await import('@admin/app/api/(admin)/admin/replacements/overview/route')).GET as Handler
    invalidateRegion = (await import('@/lib/region/store-region-server')).invalidateStoreRegionCache
    const auth = await import('@/lib/auth/auth-sessions')
    ;({ sid } = await makeAdminSession(auth, FIXTURES.adminId, ['returns:read', 'replacements:read'], 'manager'))
    settings = (await db.query(`SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`, [Object.keys(GERMANY)])).rows
    for (const [key, value] of Object.entries(GERMANY)) {
      await db.query(`INSERT INTO site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [key, value])
    }
    invalidateRegion()
  })
  afterAll(async () => {
    await db.query(`DELETE FROM withdrawal_requests WHERE id = ANY($1::uuid[])`, [ids]).catch(() => {})
    await db.query(`DELETE FROM site_settings WHERE key = ANY($1::text[])`, [Object.keys(GERMANY)]).catch(() => {})
    for (const r of settings) await db.query(`INSERT INTO site_settings (key, value) VALUES ($1, $2)`, [r.key, r.value]).catch(() => {})
    invalidateRegion()
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type = 'admin'`, [FIXTURES.adminId]).catch(() => {})
    await endPool()
  })

  it('puts the open withdrawals first, with the store day the oldest came in, and links to their tab', async () => {
    const before = await openNow()
    // 23:30 UTC is already the next day in Berlin; a handled one doesn't count.
    await declare('2001-03-04T23:30:00Z')
    await declare('2001-03-06T09:00:00Z')
    await declare('2001-03-01T09:00:00Z', true)
    const items = await attention(returns, 'returns')
    expect(items[0]).toMatchObject({
      key: 'withdrawals',
      severity: 'critical',
      title: `${before + 2} withdrawals waiting, oldest 5 Mar`,
      href: '/admin/returns?tab=withdrawals',
      i18n: { title: 'returns.withdrawals.title', params: { count: before + 2, oldest: '5 Mar' } },
    })
    expect((await attention(replacements, 'replacements')).map(i => i.key)).not.toContain('withdrawals')
  })

  it('drops the line once every withdrawal is handled', async () => {
    await db.query(`UPDATE withdrawal_requests SET handled_at = now() WHERE id = ANY($1::uuid[])`, [ids])
    const left = await openNow()
    const line = (await attention(returns, 'returns')).find(i => i.key === 'withdrawals')
    expect(line?.i18n.params.count ?? 0).toBe(left)
  })
})
