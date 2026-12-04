import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ bulk: vi.fn(), preview: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ bulkRunAction: m.bulk, previewBulkRuns: m.preview }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/runs/bulk/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const WF = '11111111-1111-4111-8111-111111111111'
const post = (body?: unknown) => POST(new NextRequest('http://localhost/x', { method: 'POST', ...(body === undefined ? {} : { body: JSON.stringify(body) }) }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.preview.mockResolvedValue({ count: 12, capped: false })
  m.bulk.mockResolvedValue({ count: 12, capped: false, done: 12, failed: [] })
})

describe('POST /workflows/runs/bulk', () => {
  it('gates on the write scope', async () => {
    vi.mocked(isPlatformAdmin).mockReturnValueOnce(false)
    expect((await post({})).status).toBe(403)
    await post({ filters: {}, action: { kind: 'cancel' } })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('only counts until confirmed', async () => {
    const res = await post({ filters: { workflowId: WF, status: 'failed', failedNode: 'wa', errorCode: 'wa_send_failed', dry: '0' }, action: { kind: 'rerun' } })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ count: 12, capped: false })
    expect(m.preview).toHaveBeenCalledWith({ workflowId: WF, status: 'failed', failedNode: 'wa', errorCode: 'wa_send_failed', dry: false }, { kind: 'rerun' })
    expect(m.bulk).not.toHaveBeenCalled()
  })

  it('runs the action on confirm, with the actor, the version and a meta filter', async () => {
    const res = await post({ filters: { tag: 'refund', meta: { key: 'order', value: 'A-1' } }, action: { kind: 'rerun', version: 'latest' }, confirm: true })
    expect(await res.json()).toMatchObject({ done: 12 })
    expect(m.bulk).toHaveBeenCalledWith({ tag: 'refund', metaKey: 'order', metaValue: 'A-1' }, { kind: 'rerun', version: 'latest' }, { id: 'a1', label: 'admin:a1' })
    await post({ filters: {}, action: { kind: 'cancel' }, confirm: true })
    expect(m.bulk).toHaveBeenLastCalledWith({}, { kind: 'cancel' }, expect.anything())
  })

  it('400 on a bad body or action; the engine status when it throws', async () => {
    for (const body of [undefined, {}, { filters: {}, action: { kind: 'delete' } }, { filters: { workflowId: 'x' }, action: { kind: 'cancel' } }, { filters: { status: 'nope' }, action: { kind: 'cancel' } }]) expect((await post(body)).status).toBe(400)
    m.preview.mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 409 }))
    expect((await post({ filters: {}, action: { kind: 'cancel' } })).status).toBe(409)
  })
})
