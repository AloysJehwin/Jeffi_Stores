import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({
  cursors: new Map<string, string>(),
  members: {} as Record<string, { k: string; user_id: string }[]>,
  gh: { calls: [] as string[], pages: {} as Record<string, any[]> },
  az: { urls: [] as string[], pages: [] as any[] },
}))

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryMany: vi.fn(async (sql: string, p: any[] = []) => {
    if (sql.includes('FROM team_activity_cursors')) return h.cursors.has(`${p[0]}|${p[1]}`) ? [{ last_event_at: h.cursors.get(`${p[0]}|${p[1]}`) }] : []
    if (sql.includes("connector = 'github'")) return h.members.github ?? []
    if (sql.includes('connector = $1')) return h.members[p[0]] ?? []
    return []
  }),
}))
vi.mock('@controller/lib/team-access/connectors/github', () => ({
  githubReader: vi.fn(async () => {
    const get = async (path: string) => (h.gh.calls.push(path), { status: 200, data: h.gh.pages[path] ?? [] })
    return { org: 'Jeffi-ERP', orgGet: get, root: 'Jeffi/root', rootGet: get }
  }),
}))
vi.mock('@controller/lib/team-access/connectors/azure', () => ({
  azureArmGet: vi.fn(async (url: string) => (h.az.urls.push(url), h.az.pages.shift() ?? { value: [] })),
  azureResourceGroups: () => ['rg-a'],
  azureSubscriptionId: () => 'sub1',
}))
vi.mock('@controller/lib/team-access/connectors/aws', () => ({ teamAwsCredentials: () => async () => ({ accessKeyId: 'AKID', secretAccessKey: 'secret', sessionToken: 'tok' }) }))

import { fetchGithubActivity, describeGithubEvent } from '@controller/lib/team-access/activity/github'
import { fetchAzureActivity } from '@controller/lib/team-access/activity/azure'
import { fetchAwsActivity, _setAwsGap } from '@controller/lib/team-access/activity/aws'
import { azureArmGet } from '@controller/lib/team-access/connectors/azure'

const ago = (min: number) => new Date(Date.now() - min * 60000).toISOString()

beforeEach(() => {
  h.cursors.clear()
  h.members = {}
  h.gh = { calls: [], pages: {} }
  h.az = { urls: [], pages: [] }
  _setAwsGap(0)
})
afterEach(() => vi.unstubAllGlobals())

describe('github activity', () => {
  const ev = (id: number, login: string, min: number, extra: any = {}) => ({ id: String(id), type: 'PushEvent', actor: { login }, repo: { name: 'Jeffi-ERP/app' }, created_at: ago(min), payload: { ref: 'refs/heads/main', size: 2 }, ...extra })
  const events = (n: number) => `/repos/Jeffi-ERP/app/events?per_page=100&page=${n}`

  it('keeps events by members (case-insensitive), drops others, and maps the summary', async () => {
    h.members.github = [{ k: 'octo-cat', user_id: 'u1' }]
    h.gh.pages['/orgs/Jeffi-ERP/repos?type=public&per_page=100&page=1'] = [{ full_name: 'Jeffi-ERP/app' }]
    h.gh.pages[events(1)] = [ev(1, 'Octo-Cat', 5), ev(2, 'stranger', 6)]
    const r = await fetchGithubActivity()
    expect(r.events).toHaveLength(1)
    expect(r.events[0]).toMatchObject({ userId: 'u1', externalId: 'gh:1', system: 'github', target: 'Jeffi-ERP/app', summary: 'Pushed 2 commits to main', sourceIp: null })
    expect(r.sources.map(s => s.source)).toEqual(['Jeffi-ERP/app', 'Jeffi/root'])
    expect(h.gh.calls.some(c => c.startsWith('/users/'))).toBe(false)
  })

  it('stops paging once older than the cursor minus the overlap, and caps pages at 3', async () => {
    h.members.github = [{ k: 'octo-cat', user_id: 'u1' }]
    h.cursors.set('github|Jeffi-ERP/app', ago(60))
    const full = (min: number) => Array.from({ length: 100 }, (_, i) => ev(min * 1000 + i, 'octo-cat', min))
    h.gh.pages['/orgs/Jeffi-ERP/repos?type=public&per_page=100&page=1'] = [{ full_name: 'Jeffi-ERP/app' }]
    h.gh.pages[events(1)] = full(10)
    h.gh.pages[events(2)] = [...full(30).slice(0, 50), ...full(120).slice(0, 50)]
    h.gh.pages[events(3)] = full(200)
    const r = await fetchGithubActivity()
    expect(h.gh.calls.filter(c => c.startsWith('/repos/Jeffi-ERP/app/events'))).toHaveLength(2)
    expect(r.events).toHaveLength(150)

    h.cursors.clear()
    h.gh.calls = []
    h.gh.pages[events(2)] = full(15)
    h.gh.pages[events(3)] = full(20)
    h.gh.pages[events(4)] = full(1)
    await fetchGithubActivity()
    expect(h.gh.calls.filter(c => c.startsWith('/repos/Jeffi-ERP/app/events'))).toHaveLength(3)
  })

  it('describes common events', () => {
    expect(describeGithubEvent({ type: 'PullRequestEvent', repo: { name: 'a/b' }, payload: { action: 'closed', pull_request: { number: 4, merged: true } } })).toMatchObject({ action: 'PullRequestEvent.merged', summary: 'Merged pull request #4' })
    expect(describeGithubEvent({ type: 'CreateEvent', payload: { ref_type: 'branch', ref: 'x' } }).summary).toBe('Created branch x')
    expect(describeGithubEvent({ type: 'WatchEvent', repo: { name: 'a/b' }, payload: {} }).summary).toBe('Watch in a/b')
  })
})

describe('azure activity', () => {
  const OID = 'http://schemas.microsoft.com/identity/claims/objectidentifier'
  const az = (id: string, oid: string) => ({ eventDataId: id, eventTimestamp: ago(5), caller: 'x@y', claims: { [OID]: oid }, operationName: { value: 'Microsoft.Compute/virtualMachines/start/action', localizedValue: 'Start Virtual Machine' }, status: { value: 'Succeeded', localizedValue: 'Succeeded' }, resourceId: '/subscriptions/sub1/resourceGroups/rg-a/vm1', httpRequest: { clientIpAddress: '1.2.3.4' } })

  it('matches by object id, follows nextLink, and reads 30 days on the first run', async () => {
    h.members.azure = [{ k: 'aaaa-1111', user_id: 'u1' }]
    h.az.pages = [{ value: [az('e1', 'AAAA-1111'), az('e2', 'other')], nextLink: 'https://management.azure.com/next?x=1' }, { value: [az('e3', 'aaaa-1111')] }]
    const r = await fetchAzureActivity()
    expect(r.events.map(e => e.externalId)).toEqual(['az:e1', 'az:e3'])
    expect(r.events[0]).toMatchObject({ system: 'azure', userId: 'u1', summary: 'Start Virtual Machine (Succeeded)', sourceIp: '1.2.3.4', target: '/subscriptions/sub1/resourceGroups/rg-a/vm1' })
    expect(h.az.urls[1]).toBe('https://management.azure.com/next?x=1')
    const filter = decodeURIComponent(h.az.urls[0])
    expect(filter).toContain("resourceGroupName eq 'rg-a'")
    const since = Date.parse(/ge '([^']+)'/.exec(filter)![1])
    expect(Date.now() - since).toBeGreaterThan(29.9 * 86400000)
  })

  it('uses the cursor minus the overlap and caps pages at 10', async () => {
    h.members.azure = [{ k: 'aaaa-1111', user_id: 'u1' }]
    h.cursors.set('azure|rg:rg-a', ago(60))
    h.az.pages = Array.from({ length: 15 }, () => ({ value: [], nextLink: 'https://management.azure.com/next' }))
    await fetchAzureActivity()
    expect(h.az.urls).toHaveLength(10)
    const since = Date.parse(/ge '([^']+)'/.exec(decodeURIComponent(h.az.urls[0]))![1])
    expect(Math.round((Date.now() - since) / 60000)).toBe(70)
  })

  it('records a source error instead of throwing', async () => {
    h.members.azure = [{ k: 'a', user_id: 'u1' }]
    vi.mocked(azureArmGet).mockRejectedValueOnce(new Error('boom'))
    const r = await fetchAzureActivity()
    expect(r.sources[0]).toMatchObject({ source: 'rg:rg-a', error: 'boom' })
  })
})

describe('aws activity', () => {
  it('signs a LookupEvents call per user and maps events, with pagination capped at 5', async () => {
    h.members.aws = [{ k: 'dev@x.test', user_id: 'u1' }]
    const calls: { url: string; init: any }[] = []
    const ct = JSON.stringify({ sourceIPAddress: '9.9.9.9', errorCode: 'AccessDenied', readOnly: true })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: any) => {
        calls.push({ url, init })
        return { ok: true, status: 200, json: async () => ({ Events: [{ EventId: `id${calls.length}`, EventTime: Math.floor(Date.now() / 1000) - 60, EventName: 'DescribeInstances', EventSource: 'ec2.amazonaws.com', Username: 'dev@x.test', CloudTrailEvent: ct, Resources: [{ ResourceName: 'i-1' }] }], NextToken: 'more' }) }
      })
    )
    const r = await fetchAwsActivity()
    expect(calls).toHaveLength(5)
    expect(calls[0].url).toBe('https://cloudtrail.us-east-1.amazonaws.com/')
    expect(calls[0].init.headers['x-amz-target']).toBe('com.amazonaws.cloudtrail.v20131101.CloudTrail_20131101.LookupEvents')
    expect(calls[0].init.headers['content-type']).toBe('application/x-amz-json-1.1')
    expect(calls[0].init.headers['x-amz-security-token']).toBe('tok')
    expect(calls[0].init.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKID\/\d{8}\/us-east-1\/cloudtrail\/aws4_request, SignedHeaders=content-type;host;x-amz-date;x-amz-security-token;x-amz-target, Signature=[0-9a-f]{64}$/)
    expect(JSON.parse(calls[0].init.body)).toMatchObject({ LookupAttributes: [{ AttributeKey: 'Username', AttributeValue: 'dev@x.test' }], MaxResults: 50 })
    expect(JSON.parse(calls[1].init.body).NextToken).toBe('more')
    expect(r.events[0]).toMatchObject({ userId: 'u1', externalId: 'aws:id1', summary: 'DescribeInstances (ec2) failed: AccessDenied', sourceIp: '9.9.9.9', target: 'i-1' })
    expect(r.sources[0]).toMatchObject({ source: 'us-east-1:dev@x.test', error: null })
  })

  it('records a failed call as a source error', async () => {
    h.members.aws = [{ k: 'dev@x.test', user_id: 'u1' }]
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 403, json: async () => ({ message: 'not allowed' }) })))
    const r = await fetchAwsActivity()
    expect(r.events).toHaveLength(0)
    expect(r.sources[0].error).toContain('403')
  })
})
