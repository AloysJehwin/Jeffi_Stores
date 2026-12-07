import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/i18n/content/admin', () => {
  class TranslationInputError extends Error {}
  return {
    estimateBackfill: vi.fn(),
    storeSummary: vi.fn(),
    startBackfill: vi.fn(),
    setTranslationPaused: vi.fn(),
    repairWrongScript: vi.fn(),
    aiTranslationAllowed: vi.fn(),
    TranslationInputError,
  }
})

import { GET, POST } from '@admin/app/api/(admin)/admin/translations/backfill/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { CONTENT_ENTITIES } from '@/lib/i18n/content/registry'
import { aiTranslationAllowed, estimateBackfill, repairWrongScript, storeSummary, startBackfill, setTranslationPaused, TranslationInputError } from '@/lib/i18n/content/admin'

const admin = { adminId: 'admin-1', username: 'a', role: 'manager', scopes: [] }
const url = 'http://localhost/api/admin/translations/backfill'
const post = (body: unknown) => new NextRequest(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

describe('/api/admin/translations/backfill', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue(admin as never)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(storeSummary).mockResolvedValue({ pending: 1 } as never)
    vi.mocked(estimateBackfill).mockResolvedValue({ strings: 4 } as never)
    vi.mocked(aiTranslationAllowed).mockResolvedValue(true)
  })

  it('returns 401 when signed out', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await GET(new NextRequest(url))).status).toBe(401)
    expect((await POST(post({ action: 'pause' }))).status).toBe(401)
  })

  it('needs the read scope of every entity on GET', async () => {
    vi.mocked(hasScope).mockImplementation((_r, _s, scope) => scope !== 'categories:read')
    expect((await GET(new NextRequest(url))).status).toBe(403)
    expect(estimateBackfill).not.toHaveBeenCalled()
  })

  it('needs the write scope of every entity on POST', async () => {
    vi.mocked(hasScope).mockImplementation((_r, _s, scope) => scope !== 'products:write')
    expect((await POST(post({ action: 'pause' }))).status).toBe(403)
    expect(setTranslationPaused).not.toHaveBeenCalled()
  })

  it('GET returns the estimate and the store summary', async () => {
    const res = await GET(new NextRequest(url))
    expect(await res.json()).toEqual({ estimate: { strings: 4 }, store: { pending: 1 }, ai: true })
  })

  it('start passes the admin, the engine and the estimate', async () => {
    const res = await POST(post({ action: 'start', engine: 'ai', estimateInr: 12.5 }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, store: { pending: 1 } })
    expect(startBackfill).toHaveBeenCalledWith({ adminId: 'admin-1', estimateInr: 12.5, engine: 'ai' })
    await POST(post({ action: 'start', engine: 'free' }))
    expect(startBackfill).toHaveBeenLastCalledWith({ adminId: 'admin-1', estimateInr: 0, engine: 'free' })
  })

  it('start needs an engine, and a numeric estimate for AI', async () => {
    expect((await POST(post({ action: 'start', estimateInr: 1 }))).status).toBe(400)
    expect((await POST(post({ action: 'start', engine: 'ai', estimateInr: 'x' }))).status).toBe(400)
    vi.mocked(aiTranslationAllowed).mockResolvedValueOnce(false)
    expect((await POST(post({ action: 'start', engine: 'ai', estimateInr: 1 }))).status).toBe(403)
    expect(startBackfill).not.toHaveBeenCalled()
  })

  it('pauses and resumes', async () => {
    await POST(post({ action: 'pause' }))
    expect(setTranslationPaused).toHaveBeenLastCalledWith(true)
    await POST(post({ action: 'resume' }))
    expect(setTranslationPaused).toHaveBeenLastCalledWith(false)
  })

  it('repairs wrong-script rows and says how many', async () => {
    vi.mocked(repairWrongScript).mockResolvedValueOnce(3)
    const res = await POST(post({ action: 'repair' }))
    expect(await res.json()).toEqual({ ok: true, store: { pending: 1 }, repaired: 3 })
  })

  it('rejects an unknown action and a bad body', async () => {
    expect((await POST(post({ action: 'wipe' }))).status).toBe(400)
    expect((await POST(new NextRequest(url, { method: 'POST', body: 'nope' }))).status).toBe(400)
  })

  it('maps input errors to 400', async () => {
    vi.mocked(startBackfill).mockRejectedValueOnce(new TranslationInputError('The store offers one language'))
    const res = await POST(post({ action: 'start', engine: 'free' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'The store offers one language' })
  })

  it('keeps its literal scopes equal to the registry', async () => {
    await GET(new NextRequest(url))
    await POST(post({ action: 'pause' }))
    const asked = vi.mocked(hasScope).mock.calls.map(c => c[2])
    for (const def of Object.values(CONTENT_ENTITIES)) {
      expect(asked).toContain(def.scopes.read)
      expect(asked).toContain(def.scopes.write)
    }
  })
})
