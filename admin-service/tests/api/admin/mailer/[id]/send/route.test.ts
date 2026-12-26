import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ── Mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/lib/auth/jwt', () => ({
  authenticateAdmin: vi.fn(),
}))

vi.mock('@/lib/auth/scopes', () => ({
  hasScope: vi.fn(),
}))

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
}))

vi.mock('@/lib/shared/email-campaigns', () => ({
  sendCampaign: vi.fn(),
}))

const region = vi.hoisted(() => ({ current: null as null | Record<string, unknown> }))
vi.mock('@/lib/region/store-region-server', async () => {
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreRegion: vi.fn(async () => region.current ?? INDIA_REGION) }
})

// Draft-lock bookkeeping is out of scope here: with no actor the writes run unlocked.
vi.mock('@/lib/admin/draft-locks', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/admin/draft-locks')>()),
  actorOf: () => null,
}))

// ── Imports (after mocks) ─────────────────────────────────────────────────────

import { POST } from '@admin/app/api/(admin)/admin/mailer/[id]/send/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { query, queryOne } from '@/lib/shared/db'
import { sendCampaign } from '@/lib/shared/email-campaigns'
import { defaultsForCountry } from '@/lib/region/store-region'

const mockAuth = vi.mocked(authenticateAdmin)
const mockHasScope = vi.mocked(hasScope)
const mockQuery = vi.mocked(query)
const mockQueryOne = vi.mocked(queryOne)
const mockSendCampaign = vi.mocked(sendCampaign)

const adminPayload = {
  adminId: 'admin-1',
  username: 'testadmin',
  role: 'super_admin',
  scopes: ['mailer'],
}

function makeRequest(id = 'campaign-1', body: Record<string, unknown> = {}) {
  return new NextRequest(`http://localhost/api/admin/mailer/${id}/send`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: 'admin_sid=valid' },
    body: JSON.stringify(body),
  })
}

const draftCampaign = { status: 'draft', scheduled_at: null }
const futureCampaign = {
  status: 'draft',
  scheduled_at: new Date(Date.now() + 86400000).toISOString(), // tomorrow
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('POST /api/admin/mailer/[id]/send', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns 401 when not authenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await POST(makeRequest(), { params: Promise.resolve({ id: 'campaign-1' }) })
    expect(res.status).toBe(401)
  })

  it('returns 403 when scope is insufficient', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(false)
    const res = await POST(makeRequest(), { params: Promise.resolve({ id: 'campaign-1' }) })
    expect(res.status).toBe(403)
  })

  it('returns 404 when campaign not found', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue(null)
    const res = await POST(makeRequest('bad-id'), { params: Promise.resolve({ id: 'bad-id' }) })
    expect(res.status).toBe(404)
  })

  it('returns 400 when campaign already sent', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ status: 'sent', scheduled_at: null })
    const res = await POST(makeRequest(), { params: Promise.resolve({ id: 'campaign-1' }) })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/already sent/i)
  })

  it('returns 400 when campaign is currently sending', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ status: 'sending', scheduled_at: null })
    const res = await POST(makeRequest(), { params: Promise.resolve({ id: 'campaign-1' }) })
    expect(res.status).toBe(400)
  })

  it('schedules the campaign when scheduled_at is in the future and dispatchNow is false', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue(futureCampaign)
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)

    const res = await POST(makeRequest('campaign-1', { dispatchNow: false }), {
      params: Promise.resolve({ id: 'campaign-1' }),
    })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.scheduled).toBe(true)
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("status = 'scheduled'"), ['campaign-1'])
  })

  it('queues immediate dispatch when dispatchNow is true even with future scheduled_at', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue(futureCampaign)
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)
    mockSendCampaign.mockResolvedValue({ sent: 50, failed: 2 })

    const res = await POST(makeRequest('campaign-1', { dispatchNow: true }), {
      params: Promise.resolve({ id: 'campaign-1' }),
    })
    expect(res.status).toBe(200)
    const body = await res.json()
    // The send is now fire-and-forget: the route returns immediately after
    // marking the campaign 'sending' and kicking off a background dispatch.
    expect(body.queued).toBe(true)
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("status = 'sending'"), ['campaign-1'])
  })

  it('queues dispatch of a draft campaign without scheduled_at', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue(draftCampaign)
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)
    mockSendCampaign.mockResolvedValue({ sent: 100, failed: 0 })

    const res = await POST(makeRequest(), { params: Promise.resolve({ id: 'campaign-1' }) })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.queued).toBe(true)
    // Background dispatch fires after the response; allow the microtask to run.
    await new Promise(r => setTimeout(r, 0))
    expect(mockSendCampaign).toHaveBeenCalledWith('campaign-1')
  })
})

describe('POST /api/admin/mailer/[id]/send: what it refuses to send', () => {
  const yesterday = new Date(Date.now() - 86400000).toISOString()
  beforeEach(() => {
    vi.clearAllMocks()
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)
  })
  const post = (body: Record<string, unknown>) => POST(makeRequest('campaign-1', body), { params: Promise.resolve({ id: 'campaign-1' }) })

  it('a planned time that is over, typed now or kept in the draft: it used to go out at once', async () => {
    mockQueryOne.mockResolvedValue({ ...draftCampaign, scheduled_at: yesterday })
    for (const body of [{ dispatchNow: false, scheduled_at: '2020-01-01T10:00' }, { dispatchNow: false }]) {
      const res = await post(body)
      expect(res.status).toBe(400)
      expect((await res.json()).error).toBe('This time is over. Pick a later one.')
    }
    expect(mockQuery).not.toHaveBeenCalled()
    expect(mockSendCampaign).not.toHaveBeenCalled()
    // "Send now" is asked for by name.
    mockSendCampaign.mockResolvedValue({ sent: 1, failed: 0 })
    expect((await post({ dispatchNow: true })).status).toBe(200)
  })

  it('a message without a channel; an older one sends by its template', async () => {
    mockQueryOne.mockResolvedValue({ ...draftCampaign, template_key: 'library', channels: {} })
    const res = await post({ dispatchNow: true })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/nothing to send yet/)
    expect(mockQuery).not.toHaveBeenCalled()
    mockSendCampaign.mockResolvedValue({ sent: 1, failed: 0 })
    mockQueryOne.mockResolvedValue({ ...draftCampaign, template_key: 'promotion', channels: null })
    expect((await post({ dispatchNow: true })).status).toBe(200)
  })
})

describe('POST /api/admin/mailer/[id]/send: the typed time is the store\'s clock', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    region.current = null
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ status: 'draft', scheduled_at: null })
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)
  })

  it('saves it with India\'s offset in an Indian store, as before', async () => {
    const res = await POST(makeRequest('campaign-1', { dispatchNow: false, scheduled_at: '2099-12-28T10:00' }), {
      params: Promise.resolve({ id: 'campaign-1' }),
    })
    expect((await res.json()).scheduled_at).toBe('2099-12-28T10:00:00+05:30')
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("status = 'scheduled'"), ['2099-12-28T10:00:00+05:30', 'campaign-1'])
  })

  it('saves it with Berlin\'s offset in a German store', async () => {
    region.current = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const res = await POST(makeRequest('campaign-1', { dispatchNow: false, scheduled_at: '2099-12-28T10:00' }), {
      params: Promise.resolve({ id: 'campaign-1' }),
    })
    expect((await res.json()).scheduled_at).toBe('2099-12-28T10:00:00+01:00')
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining("status = 'scheduled'"), ['2099-12-28T10:00:00+01:00', 'campaign-1'])
  })
})
