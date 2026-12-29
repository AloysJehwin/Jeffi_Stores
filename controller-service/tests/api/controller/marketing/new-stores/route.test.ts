// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const h = vi.hoisted(() => ({ gate: vi.fn(), view: vi.fn(), days: vi.fn(), save: vi.fn() }))
vi.mock('@/lib/controller-auth/gate', () => ({ requireController: h.gate }))
vi.mock('@controller/lib/marketing/new-stores/view', () => ({ newStoresView: h.view }))
vi.mock('@controller/lib/marketing/new-stores/days', () => ({ keptDays: h.days }))
vi.mock('@controller/lib/marketing/new-stores/settings', async original => ({ ...(await original<typeof import('@controller/lib/marketing/new-stores/settings')>()), saveSettings: h.save }))

import { GET, PATCH } from '@controller/app/api/(controller)/controller/marketing/new-stores/route'
import { SettingsError } from '@controller/lib/marketing/new-stores/settings'

const url = 'http://localhost/api/controller/marketing/new-stores'
const get = (q = '') => GET(new NextRequest(`${url}${q}`))
const patch = (body: unknown) => PATCH(new NextRequest(url, { method: 'PATCH', body: typeof body === 'string' ? body : JSON.stringify(body) }))
const goal = { from: '2033-03-01', until: '2033-03-31', least: 1, planned: 2, best: 3, marks: [] }

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.gate.mockResolvedValue({ userId: 'u1', role: 'manager', scopes: null })
  h.view.mockResolvedValue({ span: 'today' })
  h.days.mockResolvedValue({ rows: [], total: 0 })
  h.save.mockResolvedValue({ goal, mail: { on: false, to: [] } })
})

describe('marketing/new-stores', () => {
  it('needs the right scope for reading and for changing', async () => {
    h.gate.mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await get()).status).toBe(403)
    expect(h.gate).toHaveBeenLastCalledWith(expect.anything(), 'marketing:read')
    expect((await patch({ goal })).status).toBe(403)
    expect(h.gate).toHaveBeenLastCalledWith(expect.anything(), 'marketing:write')
    expect([h.view, h.days, h.save].some(f => f.mock.calls.length)).toBe(false)
  })

  it('answers one period or a page of evenings, and names of the team only for who may change it', async () => {
    expect(await (await get('?span=week')).json()).toEqual({ span: 'today' })
    expect(h.view).toHaveBeenLastCalledWith('week', true)
    h.gate.mockResolvedValue({ userId: 'u2', role: 'viewer', scopes: null })
    await get()
    expect(h.view).toHaveBeenLastCalledWith('today', false)
    expect(await (await get('?days=2')).json()).toEqual({ rows: [], total: 0 })
    expect(h.days).toHaveBeenCalledWith(2)
    expect(await Promise.all(['?span=year', '?days=0', '?days=x'].map(async q => (await get(q)).status))).toEqual([400, 400, 400])
    h.view.mockRejectedValue(new Error('down'))
    expect((await get()).status).toBe(500)
  })

  it('saves the goal and the mail, and says why it refuses', async () => {
    expect((await patch({ goal })).status).toBe(200)
    expect(h.save).toHaveBeenCalledWith({ goal }, 'u1')
    expect((await patch({ goal: { ...goal, planned: 0 } })).status).toBe(400)
    expect((await patch('not json')).status).toBe(400)
    h.save.mockRejectedValueOnce(new SettingsError('order'))
    const refused = await patch({ goal })
    expect([refused.status, (await refused.json()).code]).toEqual([409, 'order'])
    h.save.mockRejectedValueOnce(new Error('down'))
    expect((await patch({ goal })).status).toBe(500)
  })
})
