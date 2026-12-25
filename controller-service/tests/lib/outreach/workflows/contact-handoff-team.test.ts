import { describe, it, expect, vi, beforeEach } from 'vitest'

// The hand-off's "Open a Team WhatsApp chat": the chat opens after a successful hand-off and never undoes it.
const h = vi.hoisted(() => ({ callTool: vi.fn(), open: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({ callTool: (...a: unknown[]) => h.callTool(...a), fromTool: vi.fn(), stopNote: () => '' }))
vi.mock('@controller/lib/team-whatsapp/handoff', () => ({ BIND_HREF: '/providers/numbers#team', openHandoffChat: (...a: unknown[]) => h.open(...a) }))

import { contactHandoff } from '@controller/lib/outreach/workflows/nodes/contact'

const CONTACT = { id: 'c1', phone: '+919800000002', owner_name: 'Ravi' }
const ctx = (config: Record<string, unknown>, o: Record<string, unknown> = {}) => ({ config, contact: CONTACT, run: { id: 'r1' }, ...o }) as any

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.callTool.mockResolvedValue({ ok: true })
  h.open.mockResolvedValue({ ok: true, id: 'chat-1', url: '/support?tab=team&c=chat-1' })
})

describe('contactHandoff with a Team WhatsApp chat', () => {
  it('off (the default): hands off as before, no chat', async () => {
    expect(await contactHandoff.execute(ctx({ reason: 'wants a person' }))).toEqual({ kind: 'next', port: 'out', output: { reason: 'wants a person' } })
    expect(h.callTool).toHaveBeenCalledWith(expect.anything(), 'handOff', { reason: 'wants a person', why: 'other' })
    expect(h.open).not.toHaveBeenCalled()
  })

  it('on: opens the chat for the team and member, and returns where it is', async () => {
    const r = await contactHandoff.execute(ctx({ reason: 'pricing', teamChat: true, teamRole: 'support', teamMember: 'u-1' }))
    expect(r).toEqual({ kind: 'next', port: 'out', output: { reason: 'pricing', teamChat: { id: 'chat-1', url: '/support?tab=team&c=chat-1' } } })
    expect(h.open).toHaveBeenCalledWith({ contact: CONTACT, reason: 'pricing', runId: 'r1', role: 'support', memberId: 'u-1' })
    expect(h.callTool.mock.invocationCallOrder[0]).toBeLessThan(h.open.mock.invocationCallOrder[0])
  })

  it('no team number: still hands off, says why and where to bind one', async () => {
    h.open.mockResolvedValue({ ok: false, error: 'no_team_number' })
    const r = await contactHandoff.execute(ctx({ reason: 'x', teamChat: 'true' }))
    expect(r).toEqual({ kind: 'next', port: 'out', output: { reason: 'x', teamChatError: 'no_team_number', teamChatHint: '/providers/numbers#team' } })
  })

  it('an unknown team is none; a failing chat never fails the hand-off', async () => {
    await contactHandoff.execute(ctx({ reason: 'x', teamChat: true, teamRole: 'owner' }))
    expect(h.open.mock.calls[0][0]).toMatchObject({ role: null, memberId: null })
    h.open.mockRejectedValue(new Error('db down'))
    expect(await contactHandoff.execute(ctx({ reason: 'x', teamChat: true }))).toEqual({ kind: 'next', port: 'out', output: { reason: 'x', teamChatError: 'team_chat_failed' } })
  })

  it('no chat when the hand-off itself fails, or on a dry run', async () => {
    h.callTool.mockResolvedValue({ ok: false, error: 'failed' })
    expect(await contactHandoff.execute(ctx({ reason: 'x', teamChat: true }))).toEqual({ kind: 'fail', error: 'failed' })
    h.callTool.mockResolvedValue({ ok: true })
    await contactHandoff.execute(ctx({ reason: 'x', teamChat: true }, { dry: true }))
    expect(h.open).not.toHaveBeenCalled()
  })
})
