import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/i18n/api-text', () => ({ controllerApi: async (k: string) => k }))
const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const inbox = vi.hoisted(() => ({ getPerson: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/inbox', () => inbox)
const suggest = vi.hoisted(() => ({ matchesFor: vi.fn<(...a: any[]) => any>(), suggestions: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/incidents/suggest', () => suggest)

import { GET } from '@controller/app/api/(admin)/admin/ecom/support/incidents/suggestions/route'
import { incident, media } from '../../../../../../components/support/incidents/incident-fixtures'

const C1 = '22222222-2222-4222-8222-222222222222'
const admin = { controllerUserId: 'c-1', name: 'Test Member', email: 'member@example.test', role: 'support' }
const get = (qs = '') => GET(new NextRequest(`http://localhost/api/admin/ecom/support/incidents/suggestions${qs}`))
const SUGGESTION = { key: 'c1', words: ['checkout', 'error'], people: 2, items: [] }

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue(admin)
  suggest.suggestions.mockResolvedValue([SUGGESTION])
  suggest.matchesFor.mockResolvedValue({ said: null, matches: [incident()], media: [media()] })
  inbox.getPerson.mockResolvedValue({ key: 'owner:o1', id: C1 })
})

describe('GET /support/incidents/suggestions', () => {
  it('passes the gate refusal through (read)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
  })

  it('lists what several people wrote about', async () => {
    expect(await (await get()).json()).toEqual({ suggestions: [SUGGESTION], matches: [], said: null, media: [] })
    expect(suggest.matchesFor).not.toHaveBeenCalled()
  })

  it('matches one conversation against the open incidents', async () => {
    expect(await (await get(`?c=${C1}`)).json()).toEqual(JSON.parse(JSON.stringify({ suggestions: [], said: null, matches: [incident()], media: [media()] })))
    expect(suggest.suggestions).not.toHaveBeenCalled()
  })

  it('404s for a bad or unknown conversation', async () => {
    expect((await get('?c=nope')).status).toBe(404)
    expect(inbox.getPerson).not.toHaveBeenCalled()
    inbox.getPerson.mockResolvedValue(null)
    expect((await get(`?c=${C1}`)).status).toBe(404)
  })
})
