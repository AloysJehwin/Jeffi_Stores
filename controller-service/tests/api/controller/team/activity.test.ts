import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({ scope: undefined as unknown, cron: true }))
vi.mock('@/lib/controller-auth/gate', () => ({
  requireController: vi.fn(async (_req: unknown, scope: unknown) => {
    h.scope = scope
    return { userId: 'u1', email: 'a@x.test', role: 'administrator', sessionId: 's1' }
  }),
}))
vi.mock('@/lib/shared/cron-auth', () => ({ verifyCronRequest: () => h.cron }))
vi.mock('@controller/lib/team-access/activity/store', async orig => ({
  ...(await orig<typeof import('@controller/lib/team-access/activity/store')>()),
  listActivity: vi.fn(async () => ({ events: [{ id: 'e1' }], nextCursor: null })),
  readCursors: vi.fn(async () => [{ system: 'aws', source: 'r' }]),
}))
vi.mock('@controller/lib/team-access/activity/refresh', () => ({ refreshActivity: vi.fn(async () => ({ systems: {}, purged: 0 })) }))

import * as activity from '@controller/app/api/(controller)/controller/team/activity/route'
import * as cron from '@controller/app/api/(internal)/cron/team-activity/route'
import { listActivity } from '@controller/lib/team-access/activity/store'

const U = '123e4567-e89b-12d3-a456-426614174000'
const get = (qs = '') => activity.GET(new NextRequest(`http://localhost/api/controller/team/activity${qs}`))

beforeEach(() => {
  h.cron = true
  vi.mocked(listActivity).mockClear()
})

describe('GET /team/activity', () => {
  it('needs team:read and returns events with source freshness', async () => {
    const r = await get(`?system=aws&userId=${U}&from=2026-11-01&limit=20`)
    expect(h.scope).toBe('team:read')
    expect(await r.json()).toEqual({ events: [{ id: 'e1' }], nextCursor: null, sources: [{ system: 'aws', source: 'r' }] })
    expect(listActivity).toHaveBeenCalledWith(expect.objectContaining({ system: 'aws', userId: U, limit: 20, from: expect.stringContaining('2026-11-01') }))
  })

  it.each([['?system=gcp'], ['?userId=nope'], ['?from=yesterday'], ['?to=zzz'], ['?cursor=@@@'], ['?limit=abc']])('400 on bad params %s', async qs => {
    const r = await get(qs)
    expect(r.status).toBe(400)
    expect(listActivity).not.toHaveBeenCalled()
  })
})

describe('POST /cron/team-activity', () => {
  it('401 without the cron secret', async () => {
    h.cron = false
    const r = await cron.POST(new NextRequest('http://localhost/api/cron/team-activity', { method: 'POST' }))
    expect(r.status).toBe(401)
  })
  it('runs the refresh', async () => {
    const r = await cron.POST(new NextRequest('http://localhost/api/cron/team-activity', { method: 'POST' }))
    expect(await r.json()).toEqual({ ok: true, systems: {}, purged: 0 })
  })
})
