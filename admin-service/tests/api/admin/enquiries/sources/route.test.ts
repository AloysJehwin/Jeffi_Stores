import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ requireAdminScope: vi.fn(), planGate: vi.fn(), statuses: vi.fn(), switches: vi.fn(), write: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/enquiries/connection', () => ({ sourceStatuses: m.statuses }))
vi.mock('@/lib/enquiries/notify', () => ({ ENQUIRY_SETTING: { bell: 'enquiries_bell', mail: 'enquiries_mail' }, enquirySwitches: m.switches }))
vi.mock('@/lib/google-ads/notify', () => ({ writeSettings: m.write }))
vi.mock('@/lib/i18n/api-text', () => ({ adminApi: async (key: string) => key }))

import { GET, PATCH } from '@admin/app/api/(admin)/admin/enquiries/sources/route'

const url = 'https://admin.jeffistores.in/api/admin/enquiries/sources'
const patch = (body: unknown) => PATCH(new NextRequest(url, { method: 'PATCH', body: JSON.stringify(body) }))

beforeEach(() => {
  vi.clearAllMocks()
  m.requireAdminScope.mockResolvedValue({ adminId: 'a1', role: 'moderator', scopes: ['enquiries:read'] })
  m.planGate.mockResolvedValue({ allowed: true })
  m.statuses.mockResolvedValue([{ id: 'indiamart' }])
  m.switches.mockResolvedValue({ bell: true, mail: false })
})

describe('/api/admin/enquiries/sources', () => {
  it('asks for the reading scope to look and the writing scope to change', async () => {
    m.requireAdminScope.mockResolvedValue(NextResponse.json({}, { status: 403 }))
    expect((await GET(new NextRequest(url))).status).toBe(403)
    expect(m.requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'enquiries:read')
    expect((await patch({ bell: false })).status).toBe(403)
    expect(m.requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'enquiries:write')
    expect(m.write).not.toHaveBeenCalled()
  })

  it('leaves the addresses out for somebody who may only read', async () => {
    expect(await (await GET(new NextRequest(url))).json()).toEqual({ sources: [{ id: 'indiamart' }], notify: { bell: true, mail: false } })
    expect(m.statuses).toHaveBeenLastCalledWith(false)
    m.requireAdminScope.mockResolvedValue({ adminId: 'a1', role: 'moderator', scopes: ['enquiries:write'] })
    await GET(new NextRequest(url))
    expect(m.statuses).toHaveBeenLastCalledWith(true)
  })

  it('changes only the switch that was sent', async () => {
    expect((await patch({ mail: false })).status).toBe(200)
    expect(m.write).toHaveBeenCalledWith({ enquiries_mail: 'false' })
    expect((await patch({})).status).toBe(400)
    expect((await patch({ bell: 'yes' })).status).toBe(400)
    expect(m.write).toHaveBeenCalledTimes(1)
  })
})
