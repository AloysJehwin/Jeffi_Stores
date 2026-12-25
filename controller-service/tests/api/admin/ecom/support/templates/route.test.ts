import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const tpl = vi.hoisted(() => {
  class TemplatesUnavailable extends Error {}
  return { listTemplates: vi.fn<(...a: any[]) => any>(), TemplatesUnavailable }
})
vi.mock('@controller/lib/owner-support/templates', () => tpl)

import { GET } from '@controller/app/api/(admin)/admin/ecom/support/templates/route'

const admin = { controllerUserId: 'c-1', name: 'Test Member', email: 'member@example.test', role: 'support' }
const LIST = {
  provider: 'meta',
  templates: [{ slug: 'support/hello', name: 'Hello', body: 'Hi {{1}}', variables: ['1'], category: 'UTILITY', header: null, approved: true }],
}
const get = (qs = '') => GET(new NextRequest(`http://localhost/api/admin/ecom/support/templates${qs}`))

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue(admin)
  tpl.listTemplates.mockResolvedValue(LIST)
})

describe('GET /support/templates', () => {
  it('passes the gate refusal through (read)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
    expect(tpl.listTemplates).not.toHaveBeenCalled()
  })

  it('the ecom number by default; ?number=team the Team number; anything else ecom', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(LIST)
    expect(tpl.listTemplates).toHaveBeenLastCalledWith('ecom')
    await get('?number=team')
    expect(tpl.listTemplates).toHaveBeenLastCalledWith('team')
    await get('?number=other')
    expect(tpl.listTemplates).toHaveBeenLastCalledWith('ecom')
  })

  it('503s when messaging-service does not answer; any other error is thrown', async () => {
    tpl.listTemplates.mockRejectedValue(new tpl.TemplatesUnavailable('down'))
    const res = await get()
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'Not found', code: 'templates_down' })
    tpl.listTemplates.mockRejectedValue(new Error('boom'))
    await expect(get()).rejects.toThrow('boom')
  })
})
