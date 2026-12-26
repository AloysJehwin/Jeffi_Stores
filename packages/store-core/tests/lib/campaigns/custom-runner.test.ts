import { vi, describe, it, expect, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  getClient: vi.fn(),
}))

vi.mock('@/lib/shared/automation-emails', () => ({
  APP_URL: 'https://jeffistores.com',
  fetchUserContext: vi.fn(),
  resolveCoupon: vi.fn(),
  sendCampaignEmail: vi.fn(),
  renderItemRows: vi.fn().mockReturnValue('<items/>'),
}))

vi.mock('@/lib/campaigns/sql-safety', () => ({
  validateScenarioSql: vi.fn(),
  SCENARIO_READER_SQL: 'DO $$ scenario reader $$',
}))

vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => ({ country: 'IN', timeZone: 'Asia/Kolkata', isIndia: true }) }))

import { isCustomScenario, runCustomScenario } from '@/lib/campaigns/custom-runner'
import { queryOne, queryMany, getClient } from '@/lib/shared/db'
import { fetchUserContext, resolveCoupon, sendCampaignEmail, renderItemRows } from '@/lib/shared/automation-emails'
import { validateScenarioSql } from '@/lib/campaigns/sql-safety'

const mockQueryOne = queryOne as ReturnType<typeof vi.fn>
const mockGetClient = getClient as ReturnType<typeof vi.fn>
const mockFetchUserContext = fetchUserContext as ReturnType<typeof vi.fn>
const mockResolveCoupon = resolveCoupon as ReturnType<typeof vi.fn>
const mockSendCampaignEmail = sendCampaignEmail as ReturnType<typeof vi.fn>
const mockValidateSql = validateScenarioSql as ReturnType<typeof vi.fn>

function makeCampaign(overrides: Record<string, unknown> = {}) {
  return {
    kind: 'custom_test',
    enabled: true,
    name: 'Custom Test',
    coupon_id: null,
    discount_percent: 0,
    delay_hours: 0,
    parameters: {},
    ...overrides,
  } as any
}

function makeDbClient(queryResults: any[] = []) {
  let callCount = 0
  return {
    query: vi.fn().mockImplementation(() => {
      const result = queryResults[callCount++] ?? { rows: [] }
      return Promise.resolve(result)
    }),
    release: vi.fn(),
  }
}

describe('isCustomScenario', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns true when row exists and enabled', async () => {
    mockQueryOne.mockResolvedValue({ enabled: true })
    const result = await isCustomScenario('my_scenario')
    expect(result).toBe(true)
  })

  it('returns false when row exists but disabled', async () => {
    mockQueryOne.mockResolvedValue({ enabled: false })
    const result = await isCustomScenario('my_scenario')
    expect(result).toBe(false)
  })

  it('returns false when row not found', async () => {
    mockQueryOne.mockResolvedValue(null)
    const result = await isCustomScenario('missing_scenario')
    expect(result).toBe(false)
  })
})

describe('runCustomScenario', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns empty result when custom scenario row not found', async () => {
    mockQueryOne.mockResolvedValue(null)
    const result = await runCustomScenario('my_scenario', makeCampaign())
    expect(result).toMatchObject({ attempted: 0, sent: 0, skipped: 0 })
  })

  it('returns empty result when scenario disabled', async () => {
    mockQueryOne.mockResolvedValue({
      kind: 'my_scenario',
      generated_sql: 'SELECT id FROM users',
      product_sql: null,
      enabled: false,
    })
    const result = await runCustomScenario('my_scenario', makeCampaign())
    expect(result.attempted).toBe(0)
  })

  it('returns empty result when SQL validation fails', async () => {
    mockQueryOne.mockResolvedValue({
      kind: 'my_scenario',
      generated_sql: 'DROP TABLE users',
      product_sql: null,
      enabled: true,
    })
    mockValidateSql.mockReturnValue({ ok: false, reason: 'Dangerous SQL' })
    const result = await runCustomScenario('my_scenario', makeCampaign())
    expect(result.attempted).toBe(0)
    expect(result.error).toBe('Audience SQL rejected: Dangerous SQL')
  })

  it('sends emails to eligible users', async () => {
    mockQueryOne.mockResolvedValue({
      kind: 'my_scenario',
      generated_sql: 'SELECT id FROM users LIMIT $3',
      product_sql: null,
      enabled: true,
    })
    mockValidateSql.mockReturnValue({ ok: true, normalized: 'SELECT id FROM users LIMIT $3' })

    const client = makeDbClient([
      { rows: [] }, // BEGIN
      { rows: [] }, // SET statement_timeout
      { rows: [] }, // SET lock_timeout
      { rows: [] }, // scenario reader role
      { rows: [{ id: 'user-1' }, { id: 'user-2' }] }, // audience query
      { rows: [] }, // ROLLBACK
    ])
    mockGetClient.mockResolvedValue(client)

    mockFetchUserContext.mockResolvedValue({ id: 'user-1', first_name: 'Alice', email: 'a@x.com' })
    mockResolveCoupon.mockResolvedValue({ couponCode: 'SAVE10', discountPercent: 10 })
    mockSendCampaignEmail.mockResolvedValue({ ok: true })

    const result = await runCustomScenario('my_scenario', makeCampaign())
    expect(result.attempted).toBe(2)
    expect(result.sent).toBe(2)
  })

  it('increments skipped when user not found', async () => {
    mockQueryOne.mockResolvedValue({
      kind: 'my_scenario',
      generated_sql: 'SELECT id FROM users',
      product_sql: null,
      enabled: true,
    })
    mockValidateSql.mockReturnValue({ ok: true, normalized: 'SELECT id FROM users' })

    const client = makeDbClient([
      { rows: [] },
      { rows: [] },
      { rows: [] },
      { rows: [] },
      { rows: [{ id: 'ghost-user' }] },
      { rows: [] },
    ])
    mockGetClient.mockResolvedValue(client)
    mockFetchUserContext.mockResolvedValue(null)

    const result = await runCustomScenario('my_scenario', makeCampaign())
    expect(result.skipped).toBe(1)
    expect(result.sent).toBe(0)
  })

  it('increments skipped when sendCampaignEmail returns ok=false', async () => {
    mockQueryOne.mockResolvedValue({
      kind: 'my_scenario',
      generated_sql: 'SELECT id FROM users',
      product_sql: null,
      enabled: true,
    })
    mockValidateSql.mockReturnValue({ ok: true, normalized: 'SELECT id FROM users' })

    const client = makeDbClient([{ rows: [] }, { rows: [] }, { rows: [] }, { rows: [] }, { rows: [{ id: 'u1' }] }, { rows: [] }])
    mockGetClient.mockResolvedValue(client)
    mockFetchUserContext.mockResolvedValue({ id: 'u1', first_name: 'Bob', email: 'b@x.com' })
    mockResolveCoupon.mockResolvedValue({ couponCode: null, discountPercent: 0 })
    mockSendCampaignEmail.mockResolvedValue({ ok: false, reason: 'ses_error' })

    const result = await runCustomScenario('my_scenario', makeCampaign())
    expect(result.skipped).toBe(1)
  })

  it('returns empty result when DB query throws', async () => {
    mockQueryOne.mockResolvedValue({
      kind: 'my_scenario',
      generated_sql: 'SELECT id FROM users',
      product_sql: null,
      enabled: true,
    })
    mockValidateSql.mockReturnValue({ ok: true, normalized: 'SELECT id FROM users' })

    const client = {
      query: vi
        .fn()
        .mockResolvedValueOnce({ rows: [] }) // BEGIN
        .mockResolvedValueOnce({ rows: [] }) // SET statement_timeout
        .mockResolvedValueOnce({ rows: [] }) // SET lock_timeout
        .mockResolvedValueOnce({ rows: [] }) // scenario reader role
        .mockRejectedValueOnce(new Error('query failed')), // audience query throws
      release: vi.fn(),
    }
    mockGetClient.mockResolvedValue(client)

    const result = await runCustomScenario('my_scenario', makeCampaign())
    expect(result.attempted).toBe(0)
    expect(result.error).toBe('Audience query failed: query failed')
    expect(client.release).toHaveBeenCalled()
  })

  it('uses maxRecipientsPerSweep and sendCooldownDays from campaign parameters', async () => {
    mockQueryOne.mockResolvedValue({
      kind: 'my_scenario',
      generated_sql: 'SELECT id FROM users',
      product_sql: null,
      enabled: true,
    })
    mockValidateSql.mockReturnValue({ ok: true, normalized: 'SELECT id FROM users' })

    const client = makeDbClient([{ rows: [] }, { rows: [] }, { rows: [] }, { rows: [] }, { rows: [] }, { rows: [] }])
    mockGetClient.mockResolvedValue(client)

    const campaign = makeCampaign({ parameters: { sendCooldownDays: 14, maxRecipientsPerSweep: 100 } })
    await runCustomScenario('my_scenario', campaign)

    const callArgs = client.query.mock.calls[4]
    expect(callArgs[1]).toContain(14)
    expect(callArgs[1]).toContain(100)
  })

  it('handles valid product_sql alongside audience SQL', async () => {
    mockQueryOne.mockResolvedValue({
      kind: 'my_scenario',
      generated_sql: 'SELECT id FROM users',
      product_sql: 'SELECT product_id, name, slug, image_url, price FROM products',
      enabled: true,
    })
    mockValidateSql
      .mockReturnValueOnce({ ok: true, normalized: 'SELECT id FROM users' })
      .mockReturnValueOnce({ ok: true, normalized: 'SELECT product_id, name, slug, image_url, price FROM products' })

    const client = makeDbClient([
      { rows: [] },
      { rows: [] },
      { rows: [] },
      { rows: [] },
      { rows: [] }, // audience
      { rows: [{ product_id: 'p1', name: 'Bolt', slug: 'bolt', image_url: null, price: 10 }] }, // products
      { rows: [] }, // ROLLBACK
    ])
    mockGetClient.mockResolvedValue(client)

    const result = await runCustomScenario('my_scenario', makeCampaign())
    expect(result.attempted).toBe(0)
  })
})

describe('runCustomScenario {itemsHtml} order fallback', () => {
  const mockQueryMany = queryMany as ReturnType<typeof vi.fn>
  const mockRenderItemRows = renderItemRows as ReturnType<typeof vi.fn>

  function setup(productSql: string | null, products: unknown[] = []) {
    mockQueryOne.mockResolvedValue({ kind: 'k', generated_sql: 'SELECT id FROM users LIMIT $3', product_sql: productSql, enabled: true })
    mockValidateSql.mockReturnValue({ ok: true, normalized: 'SELECT 1' })
    mockGetClient.mockResolvedValue(
      makeDbClient([{ rows: [] }, { rows: [] }, { rows: [] }, { rows: [] }, { rows: [{ id: 'user-1' }] }, { rows: products }, { rows: [] }])
    )
    mockFetchUserContext.mockResolvedValue({ id: 'user-1', first_name: 'A', email: 'a@x.com', baseUrl: 'https://s.example' })
    mockResolveCoupon.mockResolvedValue({ couponCode: '', discountPercent: 0 })
    mockSendCampaignEmail.mockResolvedValue({ ok: true })
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockRenderItemRows.mockImplementation((items: any[]) => (items.length ? '<items/>' : ''))
  })

  it("fills {itemsHtml} from the recipient's latest paid order when there is no product SQL", async () => {
    setup(null)
    mockQueryMany.mockResolvedValue([{ name: 'Drill', quantity: 2, product_slug: 'drill bit', image_url: 'https://img/x.png' }])
    await runCustomScenario('k', makeCampaign({ body_template: '<p>You ordered:</p>{itemsHtml}' }))
    expect(mockQueryMany.mock.calls[0][0]).toContain("o.payment_status = 'paid'")
    expect(mockQueryMany.mock.calls[0][1]).toEqual(['user-1'])
    expect(mockRenderItemRows).toHaveBeenCalledWith([
      { name: 'Drill', quantity: 2, imageUrl: 'https://img/x.png', productUrl: 'https://s.example/products/drill%20bit' },
    ])
    expect(mockSendCampaignEmail.mock.calls[0][0].vars.itemsHtml).toBe('<items/>')
  })

  it('also recognises {{itemsHtml}}', async () => {
    setup(null)
    mockQueryMany.mockResolvedValue([{ name: 'Drill', quantity: 1, product_slug: null, image_url: null }])
    await runCustomScenario('k', makeCampaign({ body_template: '{{ itemsHtml }}' }))
    expect(mockQueryMany).toHaveBeenCalledTimes(1)
  })

  it('renders an empty string when the recipient has no paid order', async () => {
    setup(null)
    mockQueryMany.mockResolvedValue([])
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const result = await runCustomScenario('k', makeCampaign({ body_template: '{itemsHtml}' }))
    expect(mockSendCampaignEmail.mock.calls[0][0].vars.itemsHtml).toBe('')
    expect(result.sent).toBe(1)
    expect(warn).toHaveBeenCalled()
  })

  it('does not look up orders when the template has no {itemsHtml}', async () => {
    setup(null)
    await runCustomScenario('k', makeCampaign({ body_template: '<p>Hi</p>' }))
    expect(mockQueryMany).not.toHaveBeenCalled()
  })

  it('says what the shop asks for a product with options or sold by the pack, whatever the saved SQL returns', async () => {
    const [mug, nails, cup] = [1, 2, 3].map(n => `00000000-0000-4000-8000-00000000000${n}`)
    const row = (product_id: string, name: string, price: number | null) => ({ product_id, name, slug: null, image_url: null, price })
    setup('SELECT 1', [row(mug, 'Mug', 0), row(nails, 'Nails', 23.6), row(cup, 'Cup', 25), row('p1', 'Bolt', 10), row(mug, 'No price asked for', null)])
    mockQueryMany.mockResolvedValue([
      { id: mug, price: 100, price_varies: true, pack: null },
      { id: nails, price: 236, price_varies: false, pack: 'box' },
    ])
    await runCustomScenario('k', makeCampaign({ body_template: '{itemsHtml}' }))
    expect(mockQueryMany.mock.calls.map(c => c[1])).toEqual([[[mug, nails, cup, mug]]])
    expect(mockRenderItemRows.mock.calls[0][0].map((i: any) => [i.name, i.price, !!i.from, i.pack ?? null])).toEqual([
      ['Mug', 100, true, null],
      ['Nails', 236, false, 'box'],
      ['Cup', 25, false, null],
      ['Bolt', 10, false, null],
      ['No price asked for', undefined, false, null],
    ])
  })

  it('keeps product SQL items when product SQL is set', async () => {
    setup('SELECT 1')
    await runCustomScenario('k', makeCampaign({ body_template: '{itemsHtml}' }))
    expect(mockQueryMany).not.toHaveBeenCalled()
  })
})
