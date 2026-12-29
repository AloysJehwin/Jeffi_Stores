import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn() }))
vi.mock('@/lib/support/http', () => ({ adminFor: vi.fn(), adminLanguage: vi.fn() }))
vi.mock('@/lib/support/types', () => ({ isSupportLanguage: (l: unknown) => l === 'en' || l === 'hi' }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: vi.fn() }))

import { GET, PATCH } from '@admin/app/api/(admin)/admin/support/preferences/route'
import { query } from '@/lib/shared/db'
import { adminFor, adminLanguage } from '@/lib/support/http'
import { getSessionRow } from '@/lib/support/sessions'

const get = () => new NextRequest('http://localhost/api/admin/support/preferences')
const patch = (body: unknown) =>
  new NextRequest('http://localhost/api/admin/support/preferences', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminFor).mockResolvedValue({ adminId: 'a1' } as any)
})

describe('GET /api/admin/support/preferences', () => {
  it('rejects unauthenticated and missing scope', async () => {
    vi.mocked(adminFor).mockResolvedValueOnce(deny(401))
    expect((await GET(get())).status).toBe(401)
    vi.mocked(adminFor).mockResolvedValueOnce(deny(403))
    expect((await GET(get())).status).toBe(403)
    expect(adminFor).toHaveBeenCalledWith(expect.anything(), 'customers:read', { passive: true })
  })

  it('returns the agent language', async () => {
    vi.mocked(adminLanguage).mockResolvedValue('hi' as any)
    expect(await (await GET(get())).json()).toEqual({ lang: 'hi' })
    expect(adminLanguage).toHaveBeenCalledWith('a1')
  })
})

describe('PATCH /api/admin/support/preferences', () => {
  it('rejects unauthenticated and missing scope', async () => {
    vi.mocked(adminFor).mockResolvedValueOnce(deny(401))
    expect((await PATCH(patch({ lang: 'en' }))).status).toBe(401)
    vi.mocked(adminFor).mockResolvedValueOnce(deny(403))
    expect((await PATCH(patch({ lang: 'en' }))).status).toBe(403)
    expect(query).not.toHaveBeenCalled()
  })

  it('returns 400 for an unsupported language', async () => {
    expect((await PATCH(patch({ lang: 'xx' }))).status).toBe(400)
    expect((await PATCH(patch({}))).status).toBe(400)
    expect(query).not.toHaveBeenCalled()
  })

  it('saves the language on the admin row', async () => {
    expect(await (await PATCH(patch({ lang: 'hi' }))).json()).toEqual({ lang: 'hi' })
    expect(query).toHaveBeenCalledWith(expect.stringContaining('UPDATE admins SET support_language'), ['a1', 'hi'])
  })

  it('saves the inbox auto-translate switch without touching the language', async () => {
    expect(await (await PATCH(patch({ autoTranslate: false }))).json()).toEqual({ autoTranslate: false })
    expect(query).toHaveBeenCalledWith(expect.stringContaining('UPDATE admins SET inbox_auto_translate'), ['a1', false])
    expect(query).toHaveBeenCalledTimes(1)
  })

  it('does not take an auto-translate value that is not a boolean', async () => {
    expect((await PATCH(patch({ autoTranslate: 'yes' }))).status).toBe(400)
    expect(query).not.toHaveBeenCalled()
  })

  describe("the assistant's note a member closed", () => {
    const SID = '11111111-1111-4111-8111-111111111111'
    const AT = '2026-12-01T10:00:00.000Z'

    it('saves it for this member and this handover', async () => {
      vi.mocked(getSessionRow).mockResolvedValue({ id: SID } as any)
      expect(await (await PATCH(patch({ noteClosed: { sessionId: SID, handoffAt: AT } }))).json()).toEqual({ noteClosed: { sessionId: SID, handoffAt: AT } })
      expect(query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO support_note_closes'), ['a1', SID, AT])
      expect(query).toHaveBeenCalledWith(expect.stringContaining('ON CONFLICT (admin_id, session_id) DO UPDATE'), expect.anything())
    })

    it('needs a chat id and a handover time', async () => {
      for (const noteClosed of [null, {}, { sessionId: 'nope', handoffAt: AT }, { sessionId: SID }, { sessionId: SID, handoffAt: 'soon' }]) {
        expect((await PATCH(patch({ noteClosed }))).status).toBe(400)
      }
      expect(query).not.toHaveBeenCalled()
    })

    it('404 for a chat that is not there', async () => {
      vi.mocked(getSessionRow).mockResolvedValue(null as any)
      expect((await PATCH(patch({ noteClosed: { sessionId: SID, handoffAt: AT } }))).status).toBe(404)
      expect(query).not.toHaveBeenCalled()
    })

    it('rejects unauthenticated and missing scope', async () => {
      vi.mocked(adminFor).mockResolvedValueOnce(deny(401))
      expect((await PATCH(patch({ noteClosed: { sessionId: SID, handoffAt: AT } }))).status).toBe(401)
      expect(getSessionRow).not.toHaveBeenCalled()
    })
  })

  it('propagates a db failure', async () => {
    vi.mocked(query).mockRejectedValue(new Error('db'))
    await expect(PATCH(patch({ lang: 'en' }))).rejects.toThrow('db')
  })
})
