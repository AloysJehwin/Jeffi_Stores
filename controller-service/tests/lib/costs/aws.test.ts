import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({ inputs: [] as any[], pages: [] as any[], clients: [] as any[], tokenFile: [] as any[] }))

vi.mock('@aws-sdk/client-cost-explorer', () => {
  class GetCostAndUsageCommand {
    constructor(public input: any) {}
  }
  class CostExplorerClient {
    constructor(public config: any) {
      h.clients.push(config)
    }
    async send(c: any) {
      h.inputs.push(c.input)
      const page = h.pages.shift()
      if (page instanceof Error) throw page
      return page ?? { ResultsByTime: [] }
    }
  }
  return { CostExplorerClient, GetCostAndUsageCommand }
})
vi.mock('@aws-sdk/credential-providers', () => ({
  fromTokenFile: (o: any) => {
    h.tokenFile.push(o)
    return async () => ({ accessKeyId: 'a', secretAccessKey: 'b' })
  },
}))

import { awsCategory, awsFetcher, parseCostResults, tagValue } from '@controller/lib/costs/aws'

const group = (service: string, tag: string, amount: string, unit = 'USD') => ({ Keys: [service, `jeffi-tenant$${tag}`], Metrics: { UnblendedCost: { Amount: amount, Unit: unit } } })
const day = (d: string, groups: any[]) => ({ TimePeriod: { Start: d, End: d }, Groups: groups })
const T1 = '11111111-1111-1111-1111-111111111111'
/** Answers the daily call reservation (up to its limit param) and every other query with `rows`. */
const pool = (rows: any[], used = 0) => {
  const query = vi.fn(async (sql: string, params: any[] = []) => {
    if (/platform_cost_api_calls/.test(sql)) {
      if (used >= params[2]) return { rows: [] }
      used += 1
      return { rows: [{ calls: used }] }
    }
    return { rows }
  })
  return { query } as any
}
const tenantQueries = (p: any) => p.query.mock.calls.filter((c: any[]) => !/platform_cost_api_calls/.test(c[0]))
const reservations = (p: any) => p.query.mock.calls.filter((c: any[]) => /platform_cost_api_calls/.test(c[0]))
const range = { from: '2026-11-01', to: '2026-11-02' }

beforeEach(() => {
  h.inputs.length = 0
  h.pages.length = 0
  h.clients.length = 0
  h.tokenFile.length = 0
})
afterEach(() => vi.unstubAllEnvs())

describe('AWS cost status', () => {
  it('asks for the role when neither role nor keys are set, then reports configured', () => {
    expect(awsFetcher.status()).toMatchObject({ configured: false, missing: ['COSTS_AWS_ROLE_ARN'] })
    vi.stubEnv('COSTS_AWS_ROLE_ARN', 'arn:aws:iam::1:role/jeffi-cost-reader')
    expect(awsFetcher.status()).toMatchObject({ configured: true, missing: [] })
  })

  it('accepts static keys, and mentions the request charge', () => {
    vi.stubEnv('COSTS_AWS_ACCESS_KEY_ID', 'k')
    expect(awsFetcher.status().configured).toBe(false)
    vi.stubEnv('COSTS_AWS_SECRET_ACCESS_KEY', 's')
    const s = awsFetcher.status()
    expect(s.configured).toBe(true)
    expect(s.notes.join(' ')).toContain('$0.01')
    expect(s.setup.join(' ')).toContain('infra/deploy/aws/costs/apply.sh --apply')
  })
})

describe('AWS helpers', () => {
  it('maps services to categories', () => {
    expect(awsCategory('Amazon Bedrock')).toBe('ai')
    expect(awsCategory('AWS End User Messaging')).toBe('messaging')
    expect(awsCategory('Amazon Simple Email Service')).toBe('messaging')
    expect(awsCategory('Amazon Registrar')).toBe('domains')
    expect(awsCategory('Tax')).toBe('other')
    expect(awsCategory('Amazon Relational Database Service')).toBe('cloud')
  })

  it('reads the tag value from a group key', () => {
    expect(tagValue(['EC2', 'jeffi-tenant$acme'], 'jeffi-tenant')).toBe('acme')
    expect(tagValue(['EC2', 'jeffi-tenant$'], 'jeffi-tenant')).toBe('')
    expect(tagValue(undefined, 'jeffi-tenant')).toBe('')
  })

  it('skips zero amounts and upper-cases the currency', () => {
    const rows = parseCostResults([day('2026-11-01', [group('EC2', '', '0'), group('EC2', '', '1.5', 'usd')])], 'jeffi-tenant')
    expect(rows).toEqual([{ provider: 'aws', service: 'EC2', category: 'cloud', tenantId: null, day: '2026-11-01', amount: 1.5, currency: 'USD' }])
  })
})

describe('AWS fetch', () => {
  it('queries daily cost by service and tenant tag with an exclusive end, following pages', async () => {
    vi.stubEnv('COSTS_AWS_ROLE_ARN', 'arn:role')
    vi.stubEnv('AWS_WEB_IDENTITY_TOKEN_FILE', '/tok')
    h.pages.push({ ResultsByTime: [day('2026-11-01', [group('EC2', '', '2')])], NextPageToken: 'p2' }, { ResultsByTime: [day('2026-11-02', [group('S3', '', '3')])] })
    const p = pool([])
    const rows = await awsFetcher.fetch(range, { pool: p })
    expect(rows.map(r => [r.service, r.day, r.amount])).toEqual([['EC2', '2026-11-01', 2], ['S3', '2026-11-02', 3]])
    expect(h.inputs).toHaveLength(2)
    // One reservation per request, pages included, against the cap of 10.
    expect(reservations(p).map((c: any[]) => [c[1][0], c[1][2]])).toEqual([['aws', 10], ['aws', 10]])
    expect(h.inputs[0]).toMatchObject({
      TimePeriod: { Start: '2026-11-01', End: '2026-11-03' },
      Granularity: 'DAILY',
      Metrics: ['UnblendedCost'],
      GroupBy: [{ Type: 'DIMENSION', Key: 'SERVICE' }, { Type: 'TAG', Key: 'jeffi-tenant' }],
    })
    expect(h.inputs[1].NextPageToken).toBe('p2')
    expect(h.clients[0].region).toBe('us-east-1')
    expect(h.tokenFile[0]).toMatchObject({ roleArn: 'arn:role', webIdentityTokenFile: '/tok' })
  })

  it('maps tag values (uuid or slug) to stores; unknown values stay unattributed', async () => {
    vi.stubEnv('COSTS_AWS_ROLE_ARN', 'arn:role')
    vi.stubEnv('AWS_WEB_IDENTITY_TOKEN_FILE', '/tok')
    h.pages.push({ ResultsByTime: [day('2026-11-01', [group('RDS', T1, '4'), group('RDS', 'acme', '5'), group('RDS', 'ghost', '6'), group('RDS', '', '7')])] })
    const p = pool([{ id: T1, slug: 'acme' }])
    const rows = await awsFetcher.fetch(range, { pool: p })
    expect(rows.map(r => r.tenantId)).toEqual([T1, T1, null, null])
    expect(tenantQueries(p)).toHaveLength(1)
    expect((tenantQueries(p)[0] as any[])[1][0].sort()).toEqual([T1, 'acme', 'ghost'].sort())
  })

  it('does not query tenants when nothing is tagged', async () => {
    vi.stubEnv('COSTS_AWS_ACCESS_KEY_ID', 'k')
    vi.stubEnv('COSTS_AWS_SECRET_ACCESS_KEY', 's')
    h.pages.push({ ResultsByTime: [day('2026-11-01', [group('EC2', '', '1')])] })
    const p = pool([])
    await awsFetcher.fetch(range, { pool: p })
    expect(tenantQueries(p)).toHaveLength(0)
    expect(h.clients[0].credentials).toEqual({ accessKeyId: 'k', secretAccessKey: 's' })
  })

  it('fails clearly when unconfigured, without a token file, and on an SDK error', async () => {
    await expect(awsFetcher.fetch(range, { pool: pool([]) })).rejects.toThrow('COSTS_AWS_ROLE_ARN')
    vi.stubEnv('COSTS_AWS_ROLE_ARN', 'arn:role')
    vi.stubEnv('AWS_WEB_IDENTITY_TOKEN_FILE', '')
    await expect(awsFetcher.fetch(range, { pool: pool([]) })).rejects.toThrow('web identity token')
    vi.stubEnv('AWS_WEB_IDENTITY_TOKEN_FILE', '/tok')
    h.pages.push(new Error('AccessDeniedException'))
    await expect(awsFetcher.fetch(range, { pool: pool([]) })).rejects.toThrow('AccessDeniedException')
  })
})

describe('AWS daily call cap', () => {
  beforeEach(() => {
    vi.stubEnv('COSTS_AWS_ROLE_ARN', 'arn:role')
    vi.stubEnv('AWS_WEB_IDENTITY_TOKEN_FILE', '/tok')
  })

  it('sends nothing once the day\'s 10 calls are used', async () => {
    h.pages.push({ ResultsByTime: [day('2026-11-01', [group('EC2', '', '2')])] })
    await expect(awsFetcher.fetch(range, { pool: pool([], 10) })).rejects.toThrow('daily limit of 10 Cost Explorer calls')
    expect(h.inputs).toHaveLength(0)
  })

  it('stops between pages when the cap is reached mid-sync', async () => {
    h.pages.push({ ResultsByTime: [day('2026-11-01', [group('EC2', '', '2')])], NextPageToken: 'p2' }, { ResultsByTime: [] })
    await expect(awsFetcher.fetch(range, { pool: pool([], 9) })).rejects.toThrow('Cost Explorer calls')
    expect(h.inputs).toHaveLength(1)
  })

  it('COSTS_AWS_DAILY_CALL_LIMIT lowers the cap but never raises it above 10', async () => {
    vi.stubEnv('COSTS_AWS_DAILY_CALL_LIMIT', '3')
    h.pages.push({ ResultsByTime: [] })
    let p = pool([])
    await awsFetcher.fetch(range, { pool: p })
    expect(reservations(p)[0][1][2]).toBe(3)
    vi.stubEnv('COSTS_AWS_DAILY_CALL_LIMIT', '500')
    h.pages.push({ ResultsByTime: [] })
    p = pool([])
    await awsFetcher.fetch(range, { pool: p })
    expect(reservations(p)[0][1][2]).toBe(10)
  })

  it('says the cap in its status notes', () => {
    expect(awsFetcher.status().notes.join(' ')).toContain('stops at 10 a day')
  })
})

describe('AWS production-only', () => {
  it('is production only with the role but no web identity token, and syncs with one', () => {
    vi.stubEnv('COSTS_AWS_ROLE_ARN', 'arn:role')
    vi.stubEnv('AWS_WEB_IDENTITY_TOKEN_FILE', '')
    expect(awsFetcher.status()).toMatchObject({ configured: true, podOnly: true })
    vi.stubEnv('AWS_WEB_IDENTITY_TOKEN_FILE', '/tok')
    expect(awsFetcher.status().podOnly).toBe(false)
  })

  it('static keys run anywhere; nothing set is not production only', () => {
    vi.stubEnv('COSTS_AWS_ACCESS_KEY_ID', 'k')
    vi.stubEnv('COSTS_AWS_SECRET_ACCESS_KEY', 's')
    expect(awsFetcher.status().podOnly).toBe(false)
    vi.unstubAllEnvs()
    expect(awsFetcher.status()).toMatchObject({ configured: false, podOnly: false })
  })
})

