import { describe, it, expect, vi, beforeEach } from 'vitest'
import { boot, dbQuery, resetFakes, undiciMock, up } from './harness'

vi.mock('fastify', async orig => (await import('./harness')).fastifyCapture(orig as any))
vi.mock('undici', async () => { const h = await import('./harness'); return { request: (...a: any[]) => h.undiciMock(...a) } })
vi.mock('@jeffi/tenancy', async () => { const h = await import('./harness'); return { mainPool: () => ({ query: h.dbQuery }) } })

const auth = { authorization: 'Bearer user-token' }
const writes = () => dbQuery.mock.calls.filter(c => String(c[0]).startsWith('UPDATE users'))

beforeEach(() => resetFakes(() => up(200, { user: { id: 'u1' } })))

describe('GET /v1/app/locale', () => {
  it('returns the saved language of the person the storefront says is calling', async () => {
    dbQuery.mockResolvedValueOnce({ rows: [{ preferred_locale: 'ta' }] })
    const res = await (await boot()).inject({ method: 'GET', url: '/v1/app/locale', headers: auth })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ locale: 'ta' })
    const [url, opts] = undiciMock.mock.calls[0]
    expect(url).toBe('http://storefront.test/api/auth/me')
    expect(opts.headers).toMatchObject({ authorization: 'Bearer user-token', host: 'shop.test', 'x-jeffi-client': 'mobile' })
    expect(dbQuery.mock.calls[0][1]).toEqual(['u1'])
  })

  it('401s a caller with no session', async () => {
    resetFakes(() => up(200, { user: null }))
    const res = await (await boot()).inject({ method: 'GET', url: '/v1/app/locale' })
    expect(res.statusCode).toBe(401)
    expect(dbQuery).not.toHaveBeenCalled()
  })
})

describe('PUT /v1/app/locale', () => {
  it("writes only the caller's own row, asking the business session for a business caller", async () => {
    const res = await (await boot()).inject({ method: 'PUT', url: '/v1/app/locale', headers: { ...auth, 'x-auth-portal': 'business' }, payload: { locale: 'hi' } })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ locale: 'hi' })
    expect(undiciMock.mock.calls[0][0]).toBe('http://storefront.test/api/business/me')
    expect(writes()[0][1]).toEqual(['u1', 'hi'])
  })

  it("400s a language the store doesn't offer, in the caller's language, before asking who is calling", async () => {
    const res = await (await boot()).inject({ method: 'PUT', url: '/v1/app/locale', headers: { ...auth, 'accept-language': 'ta' }, payload: { locale: 'te' } })
    expect(res.statusCode).toBe(400)
    expect(res.json().error).toBe('bad_request')
    expect(res.json().message).not.toBe('This store does not offer that language')
    expect(undiciMock).not.toHaveBeenCalledWith(expect.stringContaining('/api/auth/me'), expect.anything())
    expect(writes()).toEqual([])
  })

  it('400s an unsupported language and 401s a caller with no session, writing nothing', async () => {
    const app = await boot()
    expect((await app.inject({ method: 'PUT', url: '/v1/app/locale', headers: auth, payload: { locale: 'fr' } })).statusCode).toBe(400)
    resetFakes(() => up(401, { error: 'unauthorized' }))
    expect((await app.inject({ method: 'PUT', url: '/v1/app/locale', headers: auth, payload: { locale: 'hi' } })).statusCode).toBe(401)
    expect(writes()).toEqual([])
  })
})
