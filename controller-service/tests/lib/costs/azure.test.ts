import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { azureCategory, azureFetcher, parseQueryRows, _setWait } from '@controller/lib/costs/azure'

const SUB = '00000000-0000-0000-0000-0000000000aa'
const COLUMNS = [{ name: 'Cost' }, { name: 'UsageDate' }, { name: 'ServiceName' }, { name: 'Currency' }]
const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers })
const range = { from: '2026-11-01', to: '2026-11-02' }
const ctx = { pool: {} as any }
const calls: { url: string; body: string; headers: Record<string, string>; at: number }[] = []
let queryReplies: Response[] = []

const configure = () => {
  vi.stubEnv('COSTS_AZURE_TENANT_ID', 'tenant-1')
  vi.stubEnv('COSTS_AZURE_CLIENT_ID', 'client-1')
  vi.stubEnv('COSTS_AZURE_SUBSCRIPTION_ID', SUB)
  vi.stubEnv('COSTS_AZURE_CLIENT_SECRET', 's3cret')
}

beforeEach(() => {
  _setWait({ unasked: 1, extra: 1, budget: 300 })
  calls.length = 0
  queryReplies = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: any) => {
      calls.push({ url, body: String(init?.body ?? ''), headers: init?.headers ?? {}, at: Date.now() })
      if (url.includes('/oauth2/v2.0/token')) return json(200, { access_token: 'tok' })
      return queryReplies.shift() ?? json(200, { properties: { columns: COLUMNS, rows: [] } })
    })
  )
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Azure cost status', () => {
  it('names missing settings, falls back to the team-access ones, then reports configured', () => {
    expect(azureFetcher.status()).toMatchObject({ configured: false, missing: ['COSTS_AZURE_TENANT_ID', 'COSTS_AZURE_CLIENT_ID', 'COSTS_AZURE_SUBSCRIPTION_ID'] })
    vi.stubEnv('TEAM_AZURE_TENANT_ID', 't')
    vi.stubEnv('TEAM_AZURE_CLIENT_ID', 'c')
    expect(azureFetcher.status().missing).toEqual(['COSTS_AZURE_SUBSCRIPTION_ID'])
    vi.stubEnv('TEAM_AZURE_SUBSCRIPTION_ID', SUB)
    expect(azureFetcher.status()).toMatchObject({ configured: true, missing: [] })
    expect(azureFetcher.status().setup.join(' ')).toContain('infra/deploy/azure/costs.sh --apply')
  })

  it('says where the credential comes from', () => {
    configure()
    expect(azureFetcher.status().notes[0]).toContain('client secret')
    vi.stubEnv('COSTS_AZURE_CLIENT_SECRET', '')
    expect(azureFetcher.status().notes[0]).toContain('federated token')
  })
})

describe('Azure helpers', () => {
  it('maps services to categories', () => {
    expect(azureCategory('Azure OpenAI')).toBe('ai')
    expect(azureCategory('Foundry Models')).toBe('ai')
    expect(azureCategory('Virtual Machines')).toBe('cloud')
  })

  it('finds columns by name, converts the date, skips zero amounts', () => {
    const rows = parseQueryRows({ columns: [{ name: 'PreTaxCost' }, { name: 'UsageDate' }, { name: 'ServiceName' }, { name: 'Currency' }], rows: [[2.5, 20261101, 'Storage', 'inr'], [0, 20261101, 'Bandwidth', 'USD']] })
    expect(rows).toEqual([{ provider: 'azure', service: 'Storage', category: 'cloud', tenantId: null, day: '2026-11-01', amount: 2.5, currency: 'INR' }])
    expect(parseQueryRows({ columns: [{ name: 'Other' }], rows: [[1]] })).toEqual([])
    expect(parseQueryRows(undefined)).toEqual([])
  })

  it('attributes the flagship resource groups (case-insensitive, configurable) to Jeffi Stores', () => {
    const NIL = '00000000-0000-0000-0000-000000000000'
    const props = {
      columns: [{ name: 'Cost' }, { name: 'UsageDate' }, { name: 'ServiceName' }, { name: 'ResourceGroup' }, { name: 'Currency' }],
      rows: [[1, 20261101, 'Virtual Machines', 'JEFFI-PROD-CIN', 'USD'], [2, 20261101, 'Virtual Machines', 'other-rg', 'USD'], [3, 20261101, 'Storage', '', 'USD']],
    }
    expect(parseQueryRows(props).map(r => r.tenantId)).toEqual([NIL, null, null])
    vi.stubEnv('COSTS_AZURE_FLAGSHIP_RESOURCE_GROUPS', 'other-rg, extra')
    expect(parseQueryRows(props).map(r => r.tenantId)).toEqual([null, NIL, null])
  })
})

describe('Azure fetch', () => {
  it('posts the ActualCost query with a bearer token and follows nextLink', async () => {
    configure()
    queryReplies.push(
      json(200, { properties: { columns: COLUMNS, rows: [[1, 20261101, 'Virtual Machines', 'USD']], nextLink: 'https://management.azure.com/next' } }),
      json(200, { properties: { columns: COLUMNS, rows: [[2, 20261102, 'Azure OpenAI', 'USD']] } })
    )
    const rows = await azureFetcher.fetch(range, ctx)
    expect(rows.map(r => [r.service, r.category, r.day, r.amount])).toEqual([['Virtual Machines', 'cloud', '2026-11-01', 1], ['Azure OpenAI', 'ai', '2026-11-02', 2]])
    const q = calls.filter(c => !c.url.includes('/oauth2'))
    expect(q[0].url).toBe(`https://management.azure.com/subscriptions/${SUB}/providers/Microsoft.CostManagement/query?api-version=2023-11-01`)
    expect(q[1].url).toBe('https://management.azure.com/next')
    expect(JSON.parse(q[0].body)).toMatchObject({
      type: 'ActualCost',
      timeframe: 'Custom',
      timePeriod: { from: '2026-11-01T00:00:00Z', to: '2026-11-02T23:59:59Z' },
      dataset: { granularity: 'Daily', grouping: [{ type: 'Dimension', name: 'ServiceName' }, { type: 'Dimension', name: 'ResourceGroup' }] },
    })
    expect(q[1].body).toBe(q[0].body)
  })

  const busy = (headers: Record<string, string> = {}, message = 'slow down') => json(429, { error: { code: 'TooManyRequests', message } }, headers)
  const queries = () => calls.filter(c => !c.url.includes('/oauth2'))

  it('waits as long as the slowest of its limits asks, as often as it takes', async () => {
    configure()
    const limits = { 'Retry-After': '0.01', 'x-ms-ratelimit-microsoft.costmanagement-qpu-retry-after': '0.05', 'x-ms-ratelimit-microsoft.costmanagement-entity-retry-after': '0.02' }
    queryReplies.push(busy(limits), busy(), busy(limits), json(200, { properties: { columns: COLUMNS, rows: [[1, 20261101, 'Storage', 'USD']] } }))
    expect(await azureFetcher.fetch(range, ctx)).toHaveLength(1)
    const at = queries().map(c => c.at)
    expect(at).toHaveLength(4)
    expect(at[1] - at[0]).toBeGreaterThanOrEqual(49)
    expect(at[3] - at[2]).toBeGreaterThanOrEqual(49)
    expect(queries().every(c => c.headers.ClientType === 'cost-sync')).toBe(true)
  })

  it('gives up when the wait would outlast the job, and names the limit', async () => {
    configure()
    queryReplies.push(busy(), busy({ 'x-ms-ratelimit-microsoft.costmanagement-entity-retry-after': '600' }, 'still slow'))
    await expect(azureFetcher.fetch(range, ctx)).rejects.toThrow('Azure cost query failed (429 TooManyRequests): still slow (try 2; entity-retry-after asks for 600 s)')
    expect(queries()).toHaveLength(2)
  })

  it('throws the Azure error message on a non-2xx', async () => {
    configure()
    queryReplies.push(json(403, { error: { code: 'AuthorizationFailed', message: 'no cost access' } }))
    await expect(azureFetcher.fetch(range, ctx)).rejects.toThrow('Azure cost query failed (403 AuthorizationFailed): no cost access')
  })

  it('fails when unconfigured, and when the token request fails', async () => {
    await expect(azureFetcher.fetch(range, ctx)).rejects.toThrow('not configured')
    configure()
    ;(fetch as any).mockImplementationOnce(async () => json(401, { error_description: 'bad secret' }))
    await expect(azureFetcher.fetch(range, ctx)).rejects.toThrow('Azure token request failed (401): bad secret')
  })

  it('signs in with the federated token file when there is no secret', async () => {
    configure()
    vi.stubEnv('COSTS_AZURE_CLIENT_SECRET', '')
    const file = path.join(os.tmpdir(), `costs-fed-${process.pid}.jwt`)
    fs.writeFileSync(file, 'jwt-assertion\n')
    vi.stubEnv('AZURE_FEDERATED_TOKEN_FILE', file)
    try {
      await azureFetcher.fetch(range, ctx)
      const form = new URLSearchParams(calls[0].body)
      expect(form.get('client_assertion')).toBe('jwt-assertion')
      expect(form.get('scope')).toBe('https://management.azure.com/.default')
    } finally {
      fs.unlinkSync(file)
    }
  })
})

describe('Azure production-only', () => {
  const settings = () => {
    vi.stubEnv('COSTS_AZURE_TENANT_ID', 't')
    vi.stubEnv('COSTS_AZURE_CLIENT_ID', 'c')
    vi.stubEnv('COSTS_AZURE_SUBSCRIPTION_ID', 's')
    vi.stubEnv('COSTS_AZURE_CLIENT_SECRET', '')
    vi.stubEnv('COSTS_AZURE_FEDERATED_TOKEN_FILE', '')
    vi.stubEnv('AZURE_FEDERATED_TOKEN_FILE', '')
  }
  afterEach(() => vi.unstubAllEnvs())

  it('is production only without a client secret or federated token file', () => {
    settings()
    expect(azureFetcher.status()).toMatchObject({ configured: true, podOnly: true })
  })

  it('runs with the pod token file or a client secret', () => {
    settings()
    vi.stubEnv('AZURE_FEDERATED_TOKEN_FILE', '/var/run/secrets/azure/tokens/azure-identity-token')
    expect(azureFetcher.status().podOnly).toBe(false)
    vi.stubEnv('AZURE_FEDERATED_TOKEN_FILE', '')
    vi.stubEnv('COSTS_AZURE_CLIENT_SECRET', 'secret')
    expect(azureFetcher.status().podOnly).toBe(false)
  })
})

