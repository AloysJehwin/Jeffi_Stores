import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { gcpCategory, gcpFetcher, parseBqRows, validTable, _setPollDelay } from '@controller/lib/costs/gcp'

const TABLE = 'my-proj.billing.gcp_billing_export_v1_ABC123'
const AUD = '//iam.googleapis.com/projects/123/locations/global/workloadIdentityPools/jeffi-pods/providers/jeffi-oidc'
const SA = 'jeffi-cost-reader@my-proj.iam.gserviceaccount.com'
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const range = { from: '2026-11-01', to: '2026-11-02' }
const ctx = { pool: {} as any }
const SCHEMA = { fields: ['day', 'service', 'currency', 'cost', 'credits'].map(name => ({ name })) }
const row = (...v: (string | number)[]) => ({ f: v.map(x => ({ v: String(x) })) })
const calls: { url: string; init: any }[] = []
let bqReplies: Response[] = []
let stsReply: Response | null = null
let iamReply: Response | null = null
let tokenPath = ''

const configure = () => {
  vi.stubEnv('COSTS_GCP_BILLING_TABLE', TABLE)
  vi.stubEnv('COSTS_GCP_WIF_AUDIENCE', AUD)
  vi.stubEnv('COSTS_GCP_SERVICE_ACCOUNT', SA)
  vi.stubEnv('COSTS_GCP_TOKEN_FILE', tokenPath)
}

beforeEach(() => {
  _setPollDelay(1)
  calls.length = 0
  bqReplies = []
  stsReply = null
  iamReply = null
  tokenPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gcp-')), 'token')
  fs.writeFileSync(tokenPath, 'pod-jwt\n')
  vi.stubEnv('AWS_WEB_IDENTITY_TOKEN_FILE', '')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: any) => {
      calls.push({ url, init })
      if (url.startsWith('https://sts.googleapis.com/')) return stsReply ?? json(200, { access_token: 'sts-tok' })
      if (url.startsWith('https://iamcredentials.googleapis.com/')) return iamReply ?? json(200, { accessToken: 'bq-tok' })
      return bqReplies.shift() ?? json(200, { jobComplete: true, schema: SCHEMA, rows: [] })
    })
  )
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Google Cloud cost status', () => {
  it('lists the missing settings', () => {
    vi.stubEnv('COSTS_GCP_BILLING_TABLE', '')
    vi.stubEnv('COSTS_GCP_WIF_AUDIENCE', '')
    vi.stubEnv('COSTS_GCP_SERVICE_ACCOUNT', '')
    const s = gcpFetcher.status()
    expect(s.configured).toBe(false)
    expect(s.missing).toEqual(['COSTS_GCP_BILLING_TABLE', 'COSTS_GCP_WIF_AUDIENCE', 'COSTS_GCP_SERVICE_ACCOUNT'])
    expect(s.setup.join(' ')).toContain('infra/deploy/gcp/costs.sh')
  })
  it('is configured with a token file', () => {
    configure()
    const s = gcpFetcher.status()
    expect(s.configured).toBe(true)
    expect(s.podOnly).toBe(false)
  })
  it('is pod-only without a token file', () => {
    configure()
    vi.stubEnv('COSTS_GCP_TOKEN_FILE', '')
    expect(gcpFetcher.status().podOnly).toBe(true)
  })
  it('falls back to the pod service-account token', () => {
    configure()
    vi.stubEnv('COSTS_GCP_TOKEN_FILE', '')
    vi.stubEnv('AWS_WEB_IDENTITY_TOKEN_FILE', tokenPath)
    expect(gcpFetcher.status().podOnly).toBe(false)
  })
})

describe('helpers', () => {
  it('validates the table name', () => {
    expect(validTable(TABLE)).toBe(true)
    expect(validTable('a.b')).toBe(false)
    expect(validTable('p.d.t`; DROP TABLE x; --')).toBe(false)
    expect(validTable('P.d.t')).toBe(false)
  })
  it('categorizes AI services', () => {
    for (const s of ['Gemini API', 'Generative Language API', 'Vertex AI', 'AI Platform']) expect(gcpCategory(s)).toBe('ai')
    expect(gcpCategory('Cloud Storage')).toBe('cloud')
  })
  it('turns rows into cost and credits rows and skips zeros', () => {
    const rows = parseBqRows([row('2026-11-01', 'Vertex AI', 'USD', 4.5, -1.5), row('2026-11-01', 'Cloud Storage', 'usd', 0, 0), row('2026-11-02', 'Cloud Storage', 'USD', 0.2, 0), row('bad', 'x', 'USD', 1, 0)], SCHEMA)
    expect(rows).toEqual([
      { provider: 'google', service: 'Vertex AI', category: 'ai', tenantId: null, day: '2026-11-01', amount: 4.5, currency: 'USD' },
      { provider: 'google', service: 'Vertex AI credits', category: 'credits', tenantId: null, day: '2026-11-01', amount: -1.5, currency: 'USD' },
      { provider: 'google', service: 'Cloud Storage', category: 'cloud', tenantId: null, day: '2026-11-02', amount: 0.2, currency: 'USD' },
    ])
  })
  it('handles no rows', () => {
    expect(parseBqRows(undefined, undefined)).toEqual([])
  })
})

describe('Google Cloud fetch', () => {
  it('signs in through STS and the service account, then queries BigQuery', async () => {
    configure()
    bqReplies = [json(200, { jobComplete: true, schema: SCHEMA, rows: [row('2026-11-01', 'Gemini API', 'USD', 2, 0)] })]
    const rows = await gcpFetcher.fetch(range, ctx)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ provider: 'google', service: 'Gemini API', category: 'ai', amount: 2 })
    const [sts, iam, bq] = calls
    expect(sts.url).toBe('https://sts.googleapis.com/v1/token')
    const form = new URLSearchParams(sts.init.body)
    expect(form.get('audience')).toBe(AUD)
    expect(form.get('subject_token')).toBe('pod-jwt')
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:token-exchange')
    expect(iam.url).toContain(`serviceAccounts/${encodeURIComponent(SA)}:generateAccessToken`)
    expect(iam.init.headers.Authorization).toBe('Bearer sts-tok')
    expect(JSON.parse(iam.init.body)).toEqual({ scope: ['https://www.googleapis.com/auth/bigquery'], lifetime: '600s' })
    expect(bq.url).toBe('https://bigquery.googleapis.com/bigquery/v2/projects/my-proj/queries')
    expect(bq.init.headers.Authorization).toBe('Bearer bq-tok')
    const body = JSON.parse(bq.init.body)
    expect(body.query).toContain(`\`${TABLE}\``)
    expect(body.parameterMode).toBe('NAMED')
    expect(body.queryParameters).toEqual([
      { name: 'from', parameterType: { type: 'DATE' }, parameterValue: { value: '2026-11-01' } },
      { name: 'to', parameterType: { type: 'DATE' }, parameterValue: { value: '2026-11-02' } },
    ])
  })
  it('runs the job in COSTS_GCP_JOB_PROJECT when set', async () => {
    configure()
    vi.stubEnv('COSTS_GCP_JOB_PROJECT', 'jobs-proj')
    await gcpFetcher.fetch(range, ctx)
    expect(calls[2].url).toContain('/projects/jobs-proj/queries')
  })
  it('polls until the job completes', async () => {
    configure()
    bqReplies = [
      json(200, { jobComplete: false, jobReference: { jobId: 'job1', location: 'US' } }),
      json(200, { jobComplete: false, jobReference: { jobId: 'job1', location: 'US' } }),
      json(200, { jobComplete: true, schema: SCHEMA, rows: [row('2026-11-01', 'Vertex AI', 'USD', 3, 0)] }),
    ]
    const rows = await gcpFetcher.fetch(range, ctx)
    expect(rows).toHaveLength(1)
    expect(calls[3].url).toContain('/queries/job1?')
    expect(calls[3].url).toContain('location=US')
    expect(calls[3].init.headers.Authorization).toBe('Bearer bq-tok')
  })
  it('follows page tokens', async () => {
    configure()
    bqReplies = [
      json(200, { jobComplete: true, jobReference: { jobId: 'job2', location: 'US' }, schema: SCHEMA, rows: [row('2026-11-01', 'Vertex AI', 'USD', 3, 0)], pageToken: 'p2' }),
      json(200, { jobComplete: true, schema: SCHEMA, rows: [row('2026-11-02', 'Cloud Storage', 'USD', 1, 0)] }),
    ]
    const rows = await gcpFetcher.fetch(range, ctx)
    expect(rows.map(r => r.service)).toEqual(['Vertex AI', 'Cloud Storage'])
    expect(calls[3].url).toContain('/queries/job2?')
    expect(calls[3].url).toContain('pageToken=p2')
  })
  it('rejects an unsafe table name before any request', async () => {
    configure()
    vi.stubEnv('COSTS_GCP_BILLING_TABLE', 'p.d.t`; DROP')
    await expect(gcpFetcher.fetch(range, ctx)).rejects.toThrow(/project\.dataset\.table/)
    expect(calls).toHaveLength(0)
  })
  it('throws when not configured', async () => {
    await expect(gcpFetcher.fetch(range, ctx)).rejects.toThrow(/not configured/)
  })
  it('throws without a token file', async () => {
    configure()
    vi.stubEnv('COSTS_GCP_TOKEN_FILE', '')
    await expect(gcpFetcher.fetch(range, ctx)).rejects.toThrow(/controller pod/)
  })
  it('surfaces the Google error message at each step', async () => {
    configure()
    stsReply = json(400, { error: 'invalid_grant', error_description: 'audience mismatch' })
    await expect(gcpFetcher.fetch(range, ctx)).rejects.toThrow(/audience mismatch/)
    stsReply = null
    iamReply = json(403, { error: { message: 'Permission iam.serviceAccounts.getAccessToken denied' } })
    await expect(gcpFetcher.fetch(range, ctx)).rejects.toThrow(/getAccessToken denied/)
    iamReply = null
    bqReplies = [json(403, { error: { message: 'Access Denied: Table my-proj:billing' } })]
    await expect(gcpFetcher.fetch(range, ctx)).rejects.toThrow(/Access Denied: Table/)
  })
})
