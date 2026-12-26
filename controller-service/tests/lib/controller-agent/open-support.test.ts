import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const listPeople = vi.hoisted(() => vi.fn())
vi.mock('@controller/lib/owner-support/inbox', () => ({ listPeople }))
// Uses React's server cache(), which tests don't have.
vi.mock('@controller/app/(controller)/controller/spend/_components/data', () => ({ getTenantSpend: vi.fn() }))

import { CONTROLLER_TOOLS } from '@controller/lib/controller-agent/tools'

const tool = CONTROLLER_TOOLS.find(t => t.name === 'open_support')!
const ME = '11111111-1111-4111-8111-111111111111'
const person = {
  key: 'owner:o1', id: '22222222-2222-4222-8222-222222222222', name: 'Test Owner', store: 'Test Store', phone: null, email: 'owner@example.test',
  ownerId: 'o1', tenantId: 't1', status: 'open', automated: false, takenOver: false, assigneeId: null, assigneeName: null, assigneeRole: 'support',
  unread: 2, channels: ['chat', 'whatsapp'], lastAt: '2026-12-01T10:00:00.000Z', lastChannel: 'whatsapp', preview: { text: 'x'.repeat(250), from: 'customer', authorId: null },
}

beforeEach(() => {
  listPeople.mockReset()
  listPeople.mockResolvedValue({ people: [person], counts: { open: 1 }, nextCursor: 'next' })
})

describe('open_support', () => {
  it('reads the one inbox for the member asking, each person with a link', async () => {
    const r = (await tool.handler({ view: 'mine', channel: 'whatsapp', q: ' shop ', limit: 5 }, { adminId: ME, role: 'support', scopes: ['support:read'] })) as Record<string, any>
    expect(tool.scope).toBe('support:read')
    expect(listPeople).toHaveBeenCalledWith({ view: 'mine', channel: 'whatsapp', me: { id: ME, role: 'support' }, q: 'shop', limit: 5 })
    expect(r.ok).toBe(true)
    expect(r.link).toBe('/support')
    expect(r.meta.more).toBe(true)
    expect(r.data.people[0]).toMatchObject({ name: 'Test Owner', channels: ['chat', 'whatsapp'], last_channel: 'whatsapp', assignee: 'support', unread: 2, link: `/support?c=${person.id}` })
    expect(r.data.people[0].last_message).toHaveLength(200)
  })

  it('falls back to Open, every channel and nobody as "mine"', async () => {
    await tool.handler({ view: 'taken_over', channel: 'fax' })
    expect(listPeople).toHaveBeenCalledWith({ view: 'open', channel: null, me: { id: '00000000-0000-0000-0000-000000000000', role: '' }, q: undefined, limit: 10 })
  })
})
