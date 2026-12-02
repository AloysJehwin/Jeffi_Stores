import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHmac } from 'crypto'
const app = vi.hoisted(() => ({ cfg: null as null | { appId: string; appSecret: string } }))
vi.mock('@/lib/catalog/meta', () => ({ findMetaConfig: async () => app.cfg }))

import { metaWhatsAppEnv, verifyMetaSignature, sendCloudMessage, getBusinessProfile, exchangeSignupCode, subscribeApp, MetaGraphError } from '@/lib/messaging/meta-graph'

const KEYS = ['META_APP_ID', 'META_APP_SECRET', 'META_ES_CONFIG_ID', 'META_WEBHOOK_VERIFY_TOKEN']
const ENV_KEYS = ['META_ES_CONFIG_ID', 'META_WEBHOOK_VERIFY_TOKEN']

describe('meta-graph', () => {
  const saved: Record<string, string | undefined> = {}
  beforeEach(() => KEYS.forEach(k => { saved[k] = process.env[k]; delete process.env[k] }))
  afterEach(() => {
    KEYS.forEach(k => (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k])))
    vi.unstubAllGlobals()
  })

  it('names what is missing, and is configured once the platform app, config id and verify token are there', async () => {
    app.cfg = null
    expect(await metaWhatsAppEnv()).toMatchObject({ configured: false, missing: KEYS })
    ENV_KEYS.forEach(k => (process.env[k] = 'x'))
    expect(await metaWhatsAppEnv()).toMatchObject({ configured: false, missing: ['META_APP_ID', 'META_APP_SECRET'] })
    app.cfg = { appId: '1590445405336310', appSecret: 's' }
    expect(await metaWhatsAppEnv()).toMatchObject({ configured: true, missing: [], appId: '1590445405336310', appSecret: 's' })
  })

  it('takes the app from the platform resolver, not a raw META_APP_ID', async () => {
    process.env.META_APP_ID = '1612001456985590'
    app.cfg = { appId: '1590445405336310', appSecret: 's' }
    expect((await metaWhatsAppEnv()).appId).toBe('1590445405336310')
  })

  it('accepts only the body signed with the app secret', () => {
    const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [] })
    const sig = `sha256=${createHmac('sha256', 'secret').update(body).digest('hex')}`
    expect(verifyMetaSignature(body, sig, 'secret')).toBe(true)
    expect(verifyMetaSignature(body + ' ', sig, 'secret')).toBe(false)
    expect(verifyMetaSignature(body, sig, 'other')).toBe(false)
    expect(verifyMetaSignature(body, null, 'secret')).toBe(false)
    expect(verifyMetaSignature(body, 'sha256=zz', 'secret')).toBe(false)
    expect(verifyMetaSignature(body, sig, '')).toBe(false)
  })

  it('returns the wamid of a send and surfaces Graph errors', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ messages: [{ id: 'wamid.1' }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'Bad token', code: 190, fbtrace_id: 't' } }), { status: 401 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(sendCloudMessage('123', 'tok', { to: '9198' })).resolves.toBe('wamid.1')
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toMatch(/\/123\/messages$/)
    expect(init.headers.authorization).toBe('Bearer tok')
    await expect(sendCloudMessage('123', 'tok', {})).rejects.toBeInstanceOf(MetaGraphError)
  })

  it('reads the first business profile row, with the fields asked for', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ about: 'Hi', profile_picture_url: 'https://pps/p.jpg' }] }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(getBusinessProfile('123', 'tok')).resolves.toEqual({ about: 'Hi', profile_picture_url: 'https://pps/p.jpg' })
    const url = new URL(String(fetchMock.mock.calls[0][0]))
    expect(url.pathname).toMatch(/\/123\/whatsapp_business_profile$/)
    expect(url.searchParams.get('fields')).toBe('about,profile_picture_url,description,vertical,websites')
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }))
    await expect(getBusinessProfile('123', 'tok')).resolves.toEqual({})
  })
  describe('exchangeSignupCode', () => {
    const mismatch = () => new Response(JSON.stringify({ error: { message: 'Error validating verification code. Please make sure your redirect_uri is identical', code: 100, error_subcode: 36008, fbtrace_id: 't1' } }), { status: 400 })
    const ok = () => new Response(JSON.stringify({ access_token: 'biz' }), { status: 200 })
    const redirectOf = (call: unknown[]) => new URL(String(call[0])).searchParams.get('redirect_uri')
    beforeEach(() => { app.cfg = { appId: 'app', appSecret: 's' } })

    it('tries no redirect_uri first, then each candidate after a redirect mismatch only', async () => {
      const fetchMock = vi.fn().mockResolvedValueOnce(mismatch()).mockResolvedValueOnce(mismatch()).mockResolvedValueOnce(ok())
      vi.stubGlobal('fetch', fetchMock)
      await expect(exchangeSignupCode('c0de', ['https://staticxx.facebook.com/x/connect/xd_arbiter/?version=46#cb=f1', '', 'https://x.in/admin'])).resolves.toBe('biz')
      expect(fetchMock.mock.calls.map(redirectOf)).toEqual([null, 'https://staticxx.facebook.com/x/connect/xd_arbiter/?version=46#cb=f1', ''])
      expect(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get('code')).toBe('c0de')
    })

    it('stops at any other refusal, and reports the last mismatch when every form is refused', async () => {
      const used = new Response(JSON.stringify({ error: { message: 'This authorization code has been used.', code: 100, error_subcode: 36009 } }), { status: 400 })
      const fetchMock = vi.fn().mockResolvedValueOnce(mismatch()).mockResolvedValueOnce(used)
      vi.stubGlobal('fetch', fetchMock)
      await expect(exchangeSignupCode('c0de', ['a', 'b'])).rejects.toMatchObject({ subcode: 36009 })
      expect(fetchMock).toHaveBeenCalledTimes(2)
      vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => mismatch()))
      await expect(exchangeSignupCode('c0de', ['a', 'a'])).rejects.toMatchObject({ subcode: 36008, traceId: 't1' })
      expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2)
    })
  })

  describe('subscribeApp', () => {
    const body = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body))
    const ok = () => new Response(JSON.stringify({ success: true }), { status: 200 })

    it("points the WABA's webhook at the platform's endpoint, and falls back to the app callback when Meta refuses", async () => {
      process.env.META_WEBHOOK_VERIFY_TOKEN = 'vt'
      const fetchMock = vi.fn().mockResolvedValueOnce(ok())
      vi.stubGlobal('fetch', fetchMock)
      await subscribeApp('9001', 'tok')
      expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/9001\/subscribed_apps$/)
      expect(body(fetchMock.mock.calls[0])).toEqual({ override_callback_uri: 'https://jeffistores.in/api/webhooks/meta-whatsapp', verify_token: 'vt' })

      const refused = new Response(JSON.stringify({ error: { message: 'Callback verification failed', code: 2200 } }), { status: 400 })
      const fallback = vi.fn().mockResolvedValueOnce(refused).mockResolvedValueOnce(ok())
      vi.stubGlobal('fetch', fallback)
      vi.spyOn(console, 'error').mockImplementation(() => {})
      await subscribeApp('9001', 'tok')
      expect(fallback.mock.calls.map(body)).toEqual([{ override_callback_uri: 'https://jeffistores.in/api/webhooks/meta-whatsapp', verify_token: 'vt' }, {}])
    })

    it('subscribes plainly without a verify token', async () => {
      const fetchMock = vi.fn().mockResolvedValueOnce(ok())
      vi.stubGlobal('fetch', fetchMock)
      await subscribeApp('9001', 'tok')
      expect(body(fetchMock.mock.calls[0])).toEqual({})
    })
  })
})
