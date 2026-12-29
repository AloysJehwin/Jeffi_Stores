import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), getContact: vi.fn(), ask: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/contacts', () => ({ getContact: h.getContact }))
vi.mock('@controller/lib/outreach/agent/tools/team', () => ({ askTheTeam: h.ask }))

import { passOnPromisedQuestions } from '@controller/lib/outreach/agent/promised'

const call = (transcript: unknown[]) => ({ id: 'c1', contact_id: 'k1', language: 'en', transcript })
const promised = [{ role: 'user', text: 'Can it take table bookings?' }, { role: 'agent', text: "I'll ask our team and get back to you." }]

beforeEach(() => {
  vi.clearAllMocks()
  h.getContact.mockResolvedValue({ id: 'k1' })
})

describe('passOnPromisedQuestions', () => {
  it('sends their words to the team when the agent promised to ask and did not', async () => {
    h.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [call(promised)] })
    expect(await passOnPromisedQuestions('c1')).toBe(1)
    expect(h.ask).toHaveBeenCalledWith(expect.objectContaining({ contact: { id: 'k1' }, channel: 'voice', call: expect.objectContaining({ id: 'c1' }) }), expect.stringContaining('did not pass the question on'), 'Can it take table bookings?')
  })

  it('sends nothing when the agent asked the team on that call, or promised nothing', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ '?column?': 1 }] })
    expect(await passOnPromisedQuestions('c1')).toBe(0)
    h.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [call([{ role: 'user', text: 'Hi' }, { role: 'agent', text: 'Our team will send the links on WhatsApp.' }])] })
    expect(await passOnPromisedQuestions('c1')).toBe(0)
    expect(h.ask).not.toHaveBeenCalled()
  })
})
