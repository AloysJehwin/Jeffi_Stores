import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/connections', () => ({ listConnections: m.list, createConnection: m.create }))

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/connections/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const post = (body: unknown) => POST(new NextRequest('http://localhost/x', { method: 'POST', body: JSON.stringify(body) }))
const view = { id: 'c1', name: 'Acme', kind: 'bearer', secretNames: ['ACME_TOKEN'], secrets: [{ name: 'ACME_TOKEN', slot: 'token', set: true }], settings: {} }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.list.mockResolvedValue([view])
  m.create.mockResolvedValue(view)
})

describe('GET/POST /workflows/connections', () => {
  it('gates reads on :read and creates on :write', async () => {
    await GET(new NextRequest('http://localhost/x'))
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
    await post({ name: 'Acme', kind: 'bearer', secretNames: ['ACME_TOKEN'] })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(new NextRequest('http://localhost/x'))).status).toBe(401)
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await post({})).status).toBe(403)
    expect(m.create).toHaveBeenCalledTimes(1)
  })

  it('GET lists the connections with set/missing per secret name', async () => {
    expect(await (await GET(new NextRequest('http://localhost/x'))).json()).toEqual({ connections: [view] })
  })

  it('POST creates and answers 201, passing the actor', async () => {
    const res = await post({ name: 'Acme', kind: 'bearer', secretNames: ['ACME_TOKEN'] })
    expect(res.status).toBe(201)
    expect((await res.json()).connection).toEqual(view)
    expect(m.create).toHaveBeenCalledWith({ name: 'Acme', kind: 'bearer', secretNames: ['ACME_TOKEN'] }, expect.objectContaining({ label: 'admin:a1' }))
  })

  it('POST refuses a non-object body and maps a validation error to its status', async () => {
    expect((await post([1])).status).toBe(400)
    expect((await POST(new NextRequest('http://localhost/x', { method: 'POST', body: 'not json' }))).status).toBe(400)
    m.create.mockRejectedValueOnce(Object.assign(new Error('A connection with that name already exists'), { status: 409 }))
    const res = await post({ name: 'Acme', kind: 'bearer', secretNames: ['A'] })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain('already exists')
  })

  it('answers no secret value even when one is set in the environment', async () => {
    process.env.WORKFLOW_SECRET_ACME_TOKEN = 'sk-live-should-never-show'
    const text = await (await GET(new NextRequest('http://localhost/x'))).text()
    delete process.env.WORKFLOW_SECRET_ACME_TOKEN
    expect(text).not.toContain('sk-live-should-never-show')
  })
})
