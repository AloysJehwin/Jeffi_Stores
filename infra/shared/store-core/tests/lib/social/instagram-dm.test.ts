import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/social/accounts', () => ({ authFor: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ getTenantSocialAccounts: vi.fn() }))
vi.mock('@/lib/import/jobs', () => ({ PLATFORM_TENANT_ID: '00000000-0000-0000-0000-000000000000' }))
vi.mock('@/lib/catalog/meta', () => ({ META_GRAPH: 'https://graph.test/v27.0' }))

import { authFor } from '@/lib/social/accounts'
import { getTenantSocialAccounts } from '@/lib/tenant-registry'
import { DmError, IG_DM_SCOPES, RECONNECT_MESSAGE, clearDmCache, loadDmThread, loadDmThreads, sendDm, windowOf } from '@/lib/social/instagram-dm'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const calls: { url: string; init: RequestInit }[] = []
let routes: [RegExp, (url: string, init: RequestInit) => Response][] = []
const on = (m: RegExp, r: (url: string, init: RequestInit) => Response) => routes.push([m, r])

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()
const conv = (customerHoursAgo: number) => ({
  id: 't_1',
  updated_time: hoursAgo(1),
  participants: { data: [{ id: 'ig1', username: 'shop' }, { id: 'cust1', username: 'buyer' }] },
  messages: {
    data: [
      { id: 'm2', message: 'Sure!', from: { id: 'ig1', username: 'shop' }, created_time: hoursAgo(1) },
      { id: 'm1', message: 'Is it in stock?', from: { id: 'cust1', username: 'buyer' }, created_time: hoursAgo(customerHoursAgo) },
    ],
  },
})

function connect(granted: string[] | null = IG_DM_SCOPES) {
  vi.mocked(authFor).mockImplementation(async (_t, n) => (n === 'instagram' ? { accessToken: 'tok', targetId: 'ig1' } : { accessToken: 'tok', targetId: 'pg1' }) as any)
  vi.mocked(getTenantSocialAccounts).mockResolvedValue([{ provider: 'facebook', granted_scopes: granted }] as any)
}

beforeEach(() => {
  vi.resetAllMocks()
  clearDmCache()
  calls.length = 0
  routes = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init })
      for (const [m, r] of routes) if (m.test(url)) return r(url, init)
      throw new Error(`unrouted ${init.method ?? 'GET'} ${url}`)
    })
  )
})
afterEach(() => vi.unstubAllGlobals())

describe('windowOf', () => {
  it('opens for 24 hours after the last customer message and ignores the shop`s own', () => {
    const mine = { id: 'a', text: 'x', fromId: 'ig1', fromName: null, mine: true, createdAt: hoursAgo(0), hasAttachment: false }
    const theirs = { ...mine, id: 'b', mine: false, createdAt: hoursAgo(23) }
    expect(windowOf([mine, theirs]).open).toBe(true)
    expect(windowOf([mine, { ...theirs, createdAt: hoursAgo(25) }]).open).toBe(false)
    expect(windowOf([mine])).toEqual({ open: false, closesAt: null })
  })
})

describe('loadDmThreads', () => {
  it('is not_connected without an Instagram account', async () => {
    vi.mocked(authFor).mockResolvedValue(null)
    expect((await loadDmThreads('t1')).state).toBe('not_connected')
    expect(calls).toHaveLength(0)
  })

  it('asks to reconnect when a messaging scope is missing, without calling Meta', async () => {
    connect(['instagram_manage_messages'])
    const o = await loadDmThreads('t1')
    expect(o).toMatchObject({ state: 'reconnect', missingScopes: ['pages_manage_metadata'], threads: [] })
    expect(calls).toHaveLength(0)
  })

  it('reads conversations from the Page, maps them and caches briefly', async () => {
    connect()
    on(/\/pg1\/conversations/, () => json({ data: [conv(2)] }))
    const o = await loadDmThreads('t1')
    expect(o.state).toBe('ready')
    expect(o.threads[0]).toMatchObject({ id: 't_1', withId: 'cust1', withName: 'buyer', lastText: 'Sure!', windowOpen: true })
    expect(calls[0].url).toContain('platform=instagram')
    await loadDmThreads('t1')
    expect(calls).toHaveLength(1)
  })

  it('reads the flagship (null tenant) through the platform scopes row', async () => {
    connect()
    on(/\/pg1\/conversations/, () => json({ data: [] }))
    await loadDmThreads(null)
    expect(getTenantSocialAccounts).toHaveBeenCalledWith('00000000-0000-0000-0000-000000000000')
  })

  it('turns a Meta permission error into a reconnect and other errors into a message', async () => {
    connect()
    on(/conversations/, () => json({ error: { message: 'perm', code: 10 } }, 400))
    expect((await loadDmThreads('t1')).state).toBe('reconnect')
    routes = []
    on(/conversations/, () => json({ error: { message: 'boom', code: 1 } }, 500))
    const o = await loadDmThreads('t2')
    expect(o).toMatchObject({ state: 'ready', threads: [] })
    expect(o.error).toContain('boom')
  })
})

describe('loadDmThread', () => {
  it('returns the messages oldest first', async () => {
    connect()
    on(/\/t_1\?/, () => json(conv(2)))
    const t = await loadDmThread('t1', 't_1')
    expect(t.messages!.map(m => m.id)).toEqual(['m1', 'm2'])
    expect(t.messages![1].mine).toBe(true)
  })
})

describe('sendDm', () => {
  it('sends to the customer of the conversation inside the window', async () => {
    connect()
    on(/\/t_1\?/, () => json(conv(2)))
    on(/\/pg1\/messages/, () => json({ recipient_id: 'cust1', message_id: 'mid1' }))
    expect(await sendDm('t1', 't_1', '  Hello  ')).toEqual({ messageId: 'mid1' })
    const send = calls.find(c => c.url.endsWith('/pg1/messages'))!
    expect(JSON.parse(String(send.init.body))).toEqual({ recipient: { id: 'cust1' }, message: { text: 'Hello' }, messaging_type: 'RESPONSE' })
    expect((send.init.headers as Record<string, string>).Authorization).toBe('Bearer tok')
  })

  it('refuses outside the 24-hour window without sending', async () => {
    connect()
    on(/\/t_1\?/, () => json(conv(30)))
    await expect(sendDm('t1', 't_1', 'hi')).rejects.toMatchObject({ status: 409, message: expect.stringContaining('24-hour') })
    expect(calls.some(c => c.url.endsWith('/messages'))).toBe(false)
  })

  it('validates the text and the connection', async () => {
    connect()
    await expect(sendDm('t1', 't_1', '  ')).rejects.toBeInstanceOf(DmError)
    await expect(sendDm('t1', 't_1', 'é'.repeat(501))).rejects.toMatchObject({ status: 400 })
    connect(['pages_manage_metadata'])
    await expect(sendDm('t1', 't_1', 'hi')).rejects.toMatchObject({ status: 409, message: RECONNECT_MESSAGE })
    vi.mocked(authFor).mockResolvedValue(null)
    await expect(sendDm('t1', 't_1', 'hi')).rejects.toMatchObject({ status: 409 })
    expect(calls).toHaveLength(0)
  })
})
