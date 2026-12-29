import { beforeEach, describe, expect, it, vi } from 'vitest'

const reg = vi.hoisted(() => ({ controlPlanePool: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => reg)
vi.mock('@/lib/auth/system-owners', () => ({ outreachSystemEmail: () => 'outreach-system@shop.test' }))

import { businessesOf, customerCards, groupMatches, SAME_LIMIT, sameCustomers } from '@controller/lib/customers/same'

const owner = (id: string, created: string) => ({ id, email: `${id}@example.test`, name: id.toUpperCase(), phone: null, created_at: created })

function fakePool(o: { matches?: { reason: string; owners: string[] }[]; owners?: ReturnType<typeof owner>[]; biz?: Record<string, unknown>[] } = {}) {
  const query = vi.fn(async (sql: string, _args?: unknown[]) => {
    if (/WITH live AS/.test(sql)) return { rows: o.matches ?? [] }
    if (/FROM owner_tenants ot JOIN tenants t/.test(sql)) return { rows: o.biz ?? [] }
    if (/FROM owners WHERE id = ANY/.test(sql)) return { rows: o.owners ?? [] }
    return { rows: [] }
  })
  reg.controlPlanePool.mockReturnValue({ query })
  return query
}

beforeEach(() => vi.clearAllMocks())

describe('groupMatches', () => {
  it('joins customers linked through any key into one group', () => {
    const groups = groupMatches([
      { reason: 'phone', owners: ['b', 'c'] },
      { reason: 'mail', owners: ['a', 'b'] },
      { reason: 'tax', owners: ['x', 'y'] },
    ])
    expect(groups).toEqual([
      { reasons: ['mail', 'phone'], ids: ['a', 'b', 'c'] },
      { reasons: ['tax'], ids: ['x', 'y'] },
    ])
  })

  it('keeps one reason once however often it matched', () => {
    expect(groupMatches([{ reason: 'mail', owners: ['a', 'b'] }, { reason: 'mail', owners: ['b', 'a'] }])).toEqual([{ reasons: ['mail'], ids: ['a', 'b'] }])
  })
})

describe('the match query', () => {
  it('leaves merged customers and the outreach system out and folds mail, phone and tax numbers', async () => {
    const query = fakePool()
    await sameCustomers()
    const [sql, args] = query.mock.calls[0] as [string, unknown[]]
    expect(sql).toMatch(/merged_into IS NULL/)
    expect(args).toEqual(['outreach-system@shop.test'])
    // Gmail ignores dots and +tags; other mail only +tags.
    expect(sql).toMatch(/replace\(split_part\(split_part\(e, '@', 1\), '\+', 1\), '\.', ''\)/)
    // The PAN inside a GSTIN, and a phone's last ten digits.
    expect(sql).toMatch(/substr\(gst, 3, 10\)/)
    expect(sql).toMatch(/right\(regexp_replace\(phone, '\\D', '', 'g'\), 10\)/)
    expect(sql).toMatch(/HAVING count\(DISTINCT owner_id\) > 1/)
  })
})

describe('sameCustomers', () => {
  it('lists groups newest first with each customer and their businesses, oldest customer first', async () => {
    fakePool({
      matches: [
        { reason: 'mail', owners: ['o1', 'o2'] },
        { reason: 'phone', owners: ['o3', 'o4'] },
      ],
      owners: [owner('o1', '2026-01-01'), owner('o2', '2026-03-01'), owner('o3', '2026-02-01'), owner('o4', '2026-06-01')],
      biz: [
        { owner_id: 'o2', id: 't1', slug: 'acme', name: 'Acme Traders', services: ['store'], status: 'active' },
        { owner_id: 'o2', id: 't2', slug: 'acme-site', name: 'Acme Studio', services: ['showcase'], status: 'active' },
      ],
    })
    const out = await sameCustomers()
    expect(out.total).toBe(2)
    expect(out.groups.map(g => g.customers.map(c => c.id))).toEqual([['o3', 'o4'], ['o1', 'o2']])
    expect(out.groups[1].reasons).toEqual(['mail'])
    expect(out.groups[1].customers[1].businesses.map(b => b.name)).toEqual(['Acme Traders', 'Acme Studio'])
    expect(out.groups[1].customers[0].businesses).toEqual([])
  })

  it('drops a group whose customers are gone and caps the list', async () => {
    const matches = Array.from({ length: SAME_LIMIT + 3 }, (_, i) => ({ reason: 'mail', owners: [`a${i}`, `b${i}`] }))
    const owners = matches.flatMap((m, i) => m.owners.map(id => owner(id, `2026-01-${String((i % 28) + 1).padStart(2, '0')}`)))
    fakePool({ matches: [...matches, { reason: 'tax', owners: ['gone1', 'gone2'] }], owners })
    const out = await sameCustomers()
    expect(out.total).toBe(SAME_LIMIT + 3)
    expect(out.groups).toHaveLength(SAME_LIMIT)
  })

  it('reads nothing more when nobody matches', async () => {
    const query = fakePool()
    await expect(sameCustomers()).resolves.toEqual({ groups: [], total: 0 })
    expect(query).toHaveBeenCalledTimes(1)
  })
})

describe('customerCards and businessesOf', () => {
  it('keeps the order asked and skips unknown ids', async () => {
    fakePool({ owners: [owner('o2', '2026-02-01'), owner('o1', '2026-01-01')] })
    const cards = await customerCards(['o1', 'nobody', 'o2'])
    expect(cards.map(c => c.id)).toEqual(['o1', 'o2'])
    expect(cards[0]).toMatchObject({ email: 'o1@example.test', name: 'O1', createdAt: '2026-01-01T00:00:00.000Z', businesses: [] })
  })

  it('asks nothing for no ids', async () => {
    const query = fakePool()
    await expect(customerCards([])).resolves.toEqual([])
    await expect(businessesOf([])).resolves.toEqual(new Map())
    expect(query).not.toHaveBeenCalled()
  })
})
