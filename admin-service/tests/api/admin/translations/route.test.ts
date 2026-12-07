import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/i18n/content/admin', () => {
  class TranslationInputError extends Error {
    constructor(message: string, readonly code?: string) {
      super(message)
    }
  }
  return { getTranslationPanel: vi.fn(), saveHumanTranslation: vi.fn(), translateRecord: vi.fn(), aiTranslationAllowed: vi.fn(), TranslationInputError }
})

import { GET, PUT, POST } from '@admin/app/api/(admin)/admin/translations/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { CONTENT_ENTITIES } from '@/lib/i18n/content/registry'
import { getTranslationPanel, saveHumanTranslation, translateRecord, aiTranslationAllowed, TranslationInputError } from '@/lib/i18n/content/admin'

const admin = { adminId: 'admin-1', username: 'a', role: 'manager', scopes: [] }
const url = 'http://localhost/api/admin/translations'
const get = (qs: string) => new NextRequest(`${url}${qs}`)
const send = (method: string, body: unknown) =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

describe('/api/admin/translations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue(admin as never)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(aiTranslationAllowed).mockResolvedValue(true)
    vi.mocked(getTranslationPanel).mockResolvedValue({} as never)
    vi.mocked(translateRecord).mockResolvedValue({ translated: 0, failed: 0, remaining: 0, chargedInr: 0, stoppedBy: 'empty' } as never)
  })

  it('returns 401 when signed out, on every method', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await GET(get('?entity=product&id=p1'))).status).toBe(401)
    expect((await PUT(send('PUT', {}))).status).toBe(401)
    expect((await POST(send('POST', {}))).status).toBe(401)
  })

  it('returns 400 for an unknown entity or a missing id', async () => {
    expect((await GET(get('?entity=order&id=p1'))).status).toBe(400)
    expect((await GET(get('?entity=product'))).status).toBe(400)
    expect((await PUT(send('PUT', { entity: 'x', id: '1' }))).status).toBe(400)
    expect((await POST(send('POST', { entity: 'product' }))).status).toBe(400)
  })

  it('checks the entity read scope on GET and 403s without it', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    const res = await GET(get('?entity=category&id=c1'))
    expect(res.status).toBe(403)
    expect(hasScope).toHaveBeenCalledWith('manager', [], 'categories:read')
    expect(getTranslationPanel).not.toHaveBeenCalled()
  })

  it('404s when the entity does not exist and returns the panel otherwise', async () => {
    vi.mocked(getTranslationPanel).mockResolvedValueOnce(null)
    expect((await GET(get('?entity=product&id=p1'))).status).toBe(404)
    vi.mocked(getTranslationPanel).mockResolvedValueOnce({ entity: 'product', id: 'p1' } as never)
    const res = await GET(get('?entity=product&id=p1'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ entity: 'product', id: 'p1' })
    expect(getTranslationPanel).toHaveBeenLastCalledWith('product', 'p1')
  })

  it('403s writes without the entity write scope', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await PUT(send('PUT', { entity: 'product', id: 'p1', field: 'name', locale: 'hi', text: 'x' }))).status).toBe(403)
    expect(hasScope).toHaveBeenLastCalledWith('manager', [], 'products:write')
    expect((await POST(send('POST', { entity: 'category', id: 'c1' }))).status).toBe(403)
    expect(hasScope).toHaveBeenLastCalledWith('manager', [], 'categories:write')
    expect(saveHumanTranslation).not.toHaveBeenCalled()
    expect(translateRecord).not.toHaveBeenCalled()
  })

  it('PUT saves the text as the signed-in admin', async () => {
    const res = await PUT(send('PUT', { entity: 'product', id: 'p1', field: 'name', locale: 'hi', text: 'नमस्ते' }))
    expect(res.status).toBe(200)
    expect(saveHumanTranslation).toHaveBeenCalledWith({ entity: 'product', id: 'p1', field: 'name', locale: 'hi', text: 'नमस्ते', adminId: 'admin-1' })
  })

  it('PUT needs field, locale and text', async () => {
    expect((await PUT(send('PUT', { entity: 'product', id: 'p1', field: 'name', locale: 'hi' }))).status).toBe(400)
  })

  it('maps input errors to 400', async () => {
    vi.mocked(saveHumanTranslation).mockRejectedValueOnce(new TranslationInputError('Too long'))
    const put = await PUT(send('PUT', { entity: 'product', id: 'p1', field: 'name', locale: 'hi', text: 'x' }))
    expect(put.status).toBe(400)
    expect(await put.json()).toEqual({ error: 'Too long' })
    vi.mocked(translateRecord).mockRejectedValueOnce(new TranslationInputError('The store does not offer this language'))
    expect((await POST(send('POST', { entity: 'product', id: 'p1', engine: 'free', locale: 'xx' }))).status).toBe(400)
    vi.mocked(saveHumanTranslation).mockRejectedValueOnce(new TranslationInputError('Other script', 'wrong_script'))
    const script = await PUT(send('PUT', { entity: 'product', id: 'p1', field: 'name', locale: 'ta', text: 'x' }))
    expect(await script.json()).toEqual({ error: 'Other script', code: 'wrong_script' })
  })

  it('POST translates with the chosen engine and reports the charge', async () => {
    const outcome = { translated: 2, failed: 0, remaining: 0, chargedInr: 0.04, stoppedBy: 'empty' }
    vi.mocked(translateRecord).mockResolvedValueOnce(outcome as never)
    const res = await POST(send('POST', { entity: 'product', id: 'p1', engine: 'ai', fields: ['name', 7], locale: 'hi' }))
    expect(await res.json()).toEqual(outcome)
    expect(translateRecord).toHaveBeenCalledWith({ entity: 'product', id: 'p1', engine: 'ai', fields: ['name'], locale: 'hi', force: false, resume: false })
  })

  it('POST needs an engine, and a plan with AI for the paid one', async () => {
    expect((await POST(send('POST', { entity: 'product', id: 'p1' }))).status).toBe(400)
    vi.mocked(aiTranslationAllowed).mockResolvedValue(false)
    expect((await POST(send('POST', { entity: 'product', id: 'p1', engine: 'ai' }))).status).toBe(403)
    expect(translateRecord).not.toHaveBeenCalled()
    expect((await POST(send('POST', { entity: 'product', id: 'p1', engine: 'free' }))).status).toBe(200)
  })

  it('keeps its literal scopes equal to the registry', async () => {
    for (const [name, def] of Object.entries(CONTENT_ENTITIES)) {
      vi.mocked(hasScope).mockClear()
      await GET(get(`?entity=${name}&id=1`))
      expect(hasScope).toHaveBeenCalledWith('manager', [], def.scopes.read)
      await POST(send('POST', { entity: name, id: '1', engine: 'free' }))
      expect(hasScope).toHaveBeenLastCalledWith('manager', [], def.scopes.write)
    }
  })
})
