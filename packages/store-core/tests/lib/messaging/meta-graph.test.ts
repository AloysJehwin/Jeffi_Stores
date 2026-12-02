import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHmac } from 'crypto'
const app = vi.hoisted(() => ({ cfg: null as null | { appId: string; appSecret: string } }))
vi.mock('@/lib/catalog/meta', () => ({ findMetaConfig: async () => app.cfg }))

import { metaWhatsAppEnv, verifyMetaSignature, sendCloudMessage, getBusinessProfile, MetaGraphError } from '@/lib/messaging/meta-graph'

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
})
