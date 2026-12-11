import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { formatMetaTemplateRef } from '@jeffi/api-contracts'
import { sendWhatsApp, sendMedia, uploadTemplateSample, metaMediaPlan, metaWhatsAppConfigured, createTemplate, listTemplates } from '../src/providers/meta'

const ov = { sender: '+919900000000', config: { access_token: 'TOK', phone_number_id: 'PID', waba_id: 'WABA' } }
const json = (data: unknown, init: { status?: number; headers?: Record<string, string> } = {}) =>
  new Response(JSON.stringify(data), { status: init.status ?? 200, headers: { 'content-type': 'application/json', ...init.headers } })

let calls: Array<{ url: string; init: any }>
let replies: Array<Response | ((url: string, init: any) => Response)>
beforeEach(() => {
  calls = []
  replies = []
  vi.stubGlobal('fetch', vi.fn(async (url: any, init: any) => {
    calls.push({ url: String(url), init })
    const r = replies.shift()
    if (!r) throw new Error(`unexpected fetch ${url}`)
    return typeof r === 'function' ? r(String(url), init) : r
  }))
})
afterEach(() => { vi.unstubAllGlobals(); for (const k of ['META_WHATSAPP_TOKEN', 'META_WHATSAPP_PHONE_NUMBER_ID', 'META_GRAPH_VERSION', 'META_APP_ID']) delete process.env[k] })

describe('meta send', () => {
  it('free text goes to /{phone_number_id}/messages with the store token', async () => {
    replies.push(json({ messages: [{ id: 'wamid.1' }] }))
    expect(await sendWhatsApp({ to: '9876543210', body: 'hello', messageId: 'm1' }, ov)).toBe('wamid.1')
    expect(calls[0].url).toBe('https://graph.facebook.com/v27.0/PID/messages')
    expect(calls[0].init.headers.authorization).toBe('Bearer TOK')
    expect(JSON.parse(calls[0].init.body)).toMatchObject({ type: 'text', to: '919876543210', text: { body: 'hello' } })
  })

  it('a template sends the numbered variables by its meta ref', async () => {
    replies.push(json({ messages: [{ id: 'wamid.2' }] }))
    await sendWhatsApp({ to: '+919876543210', contentSid: 'meta:chat_start_v1:en', variables: { '1': 'Priya', '2': 'your order', '3': 'Jeffi' }, messageId: 'm2' }, ov)
    const t = JSON.parse(calls[0].init.body).template
    expect(t).toMatchObject({ name: 'chat_start_v1', language: { code: 'en' } })
    expect(t.components[0]).toEqual({ type: 'body', parameters: ['Priya', 'your order', 'Jeffi'].map(text => ({ type: 'text', text })) })
  })

  it('refuses a ref that is not a meta ref', async () => {
    await expect(sendWhatsApp({ to: '+919876543210', contentSid: 'HX123', messageId: 'm' }, ov)).rejects.toThrow(/not approved on your Meta number/)
  })

  it('a document header is fetched, uploaded to Meta and sent by media id with its filename', async () => {
    const ref = formatMetaTemplateRef({ name: 'invoice_document_v1', lang: 'en', header: { slot: '5', kind: 'document' }, buttons: [] })
    replies.push(new Response(new Uint8Array([37, 80, 68, 70]), { headers: { 'content-type': 'application/pdf' } }))
    replies.push(json({ id: 'MEDIA1' }))
    replies.push(json({ messages: [{ id: 'wamid.3' }] }))
    await sendWhatsApp({ to: '+919876543210', contentSid: ref, variables: { '1': 'Priya', '2': 'INV-1', '3': 'order 9', '4': 'Jeffi' }, messageId: 'm3', header: { url: 'https://signed.example/x.pdf', filename: 'INV-1.pdf' } }, ov)
    expect(calls[1].url).toBe('https://graph.facebook.com/v27.0/PID/media')
    expect(calls[1].init.body.get('type')).toBe('application/pdf')
    const header = JSON.parse(calls[2].init.body).template.components[0]
    expect(header).toEqual({ type: 'header', parameters: [{ type: 'document', document: { id: 'MEDIA1', filename: 'INV-1.pdf' } }] })
  })

  it('a header file over 16 MB is refused', async () => {
    const ref = formatMetaTemplateRef({ name: 'x_v1', lang: 'en', header: { slot: '2', kind: 'document' }, buttons: [] })
    replies.push(new Response('x', { headers: { 'content-length': String(17 * 1024 * 1024) } }))
    await expect(sendWhatsApp({ to: '+919876543210', contentSid: ref, messageId: 'm', header: { url: 'https://signed.example/big.pdf' } }, ov)).rejects.toThrow(/16 MB/)
  })

  it('says what is missing when not configured, and reads the platform env', async () => {
    await expect(sendWhatsApp({ to: '+91', body: 'x', messageId: 'm' })).rejects.toThrow(/META_WHATSAPP_PHONE_NUMBER_ID/)
    expect(metaWhatsAppConfigured()).toBe(false)
    process.env.META_WHATSAPP_TOKEN = 't'; process.env.META_WHATSAPP_PHONE_NUMBER_ID = 'p'
    expect(metaWhatsAppConfigured()).toBe(true)
    process.env.META_GRAPH_VERSION = 'v30.0'
    replies.push(json({ messages: [{ id: 'w' }] }))
    await sendWhatsApp({ to: '+919876543210', body: 'x', messageId: 'm' })
    expect(calls[0].url).toBe('https://graph.facebook.com/v30.0/p/messages')
  })

  it('surfaces the Graph error message', async () => {
    replies.push(json({ error: { message: 'bad param', code: 100 } }, { status: 400 }))
    await expect(sendWhatsApp({ to: '+919876543210', body: 'x', messageId: 'm' }, ov)).rejects.toThrow('bad param')
  })

  it('says what to fix for a known Meta code', async () => {
    replies.push(json({ error: { message: 'Business eligibility payment issue', code: 131042 } }, { status: 400 }))
    await expect(sendWhatsApp({ to: '+919876543210', body: 'x', messageId: 'm' }, ov)).rejects.toThrow(/payment method in Meta Business Suite/)
  })
})

describe('metaMediaPlan', () => {
  const MB = 1024 * 1024
  it('keeps jpeg/png, converts other images and big ones', () => {
    expect(metaMediaPlan('image/jpeg', MB)).toMatchObject({ kind: 'image', convertToJpeg: false })
    expect(metaMediaPlan('image/webp', 1000)).toMatchObject({ kind: 'image', convertToJpeg: true, mime: 'image/jpeg' })
    expect(metaMediaPlan('image/png', 6 * MB)).toMatchObject({ kind: 'image', convertToJpeg: true })
  })
  it('sticker only on request for small webp', () => {
    expect(metaMediaPlan('image/webp', 1000, { sticker: true }).kind).toBe('sticker')
    expect(metaMediaPlan('image/webp', 600 * 1024, { sticker: true }).kind).toBe('image')
  })
  it('video and audio fall back to a document', () => {
    expect(metaMediaPlan('video/mp4', 10 * MB).kind).toBe('video')
    expect(metaMediaPlan('video/quicktime', MB)).toMatchObject({ kind: 'document', asDocument: true })
    expect(metaMediaPlan('video/mp4', 20 * MB).kind).toBe('document')
    expect(metaMediaPlan('audio/ogg; codecs=opus', MB).kind).toBe('audio')
    expect(metaMediaPlan('audio/webm', MB).kind).toBe('document')
  })
  it('documents are capped at 100 MB', () => {
    expect(metaMediaPlan('application/pdf', 99 * MB).kind).toBe('document')
    expect(() => metaMediaPlan('application/pdf', 101 * MB)).toThrow(/100 MB/)
  })
})

describe('sendMedia', () => {
  it('uploads then sends a captioned document with its filename; audio gets no caption', async () => {
    replies.push(json({ id: 'M1' }), json({ messages: [{ id: 'w1' }] }), json({ id: 'M2' }), json({ messages: [{ id: 'w2' }] }))
    await sendMedia({ to: '+919876543210', bytes: Buffer.from('pdf'), mime: 'application/pdf', filename: 'a.pdf', caption: 'here' }, ov)
    expect(JSON.parse(calls[1].init.body).document).toEqual({ id: 'M1', caption: 'here', filename: 'a.pdf' })
    await sendMedia({ to: '+919876543210', bytes: Buffer.from('aud'), mime: 'audio/mpeg', caption: 'ignored' }, ov)
    expect(JSON.parse(calls[3].init.body).audio).toEqual({ id: 'M2' })
  })
})

describe('template calls', () => {
  it('create and list use the store waba, list follows paging', async () => {
    replies.push(json({ id: 'T1', status: 'PENDING' }))
    expect(await createTemplate(ov, { name: 'n' })).toMatchObject({ id: 'T1' })
    expect(calls[0].url).toBe('https://graph.facebook.com/v27.0/WABA/message_templates')
    replies.push(json({ data: [{ id: '1', name: 'a', language: 'en', status: 'APPROVED' }], paging: { next: 'https://graph.facebook.com/v27.0/WABA/message_templates?after=x' } }))
    replies.push(json({ data: [{ id: '2', name: 'b', language: 'en', status: 'PENDING' }] }))
    expect((await listTemplates(ov)).map(t => t.id)).toEqual(['1', '2'])
  })

  it('header sample goes through the resumable upload on META_APP_ID', async () => {
    await expect(uploadTemplateSample(ov, Buffer.from('x'), 'application/pdf', 's.pdf')).rejects.toThrow(/META_APP_ID/)
    process.env.META_APP_ID = 'APP'
    replies.push(json({ id: 'upload:abc' }), json({ h: 'HANDLE' }))
    expect(await uploadTemplateSample(ov, Buffer.from('xyz'), 'application/pdf', 's.pdf')).toBe('HANDLE')
    const u = new URL(calls[0].url)
    expect(u.pathname).toBe('/v27.0/APP/uploads')
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ file_name: 's.pdf', file_length: '3', file_type: 'application/pdf', access_token: 'TOK' })
    expect(calls[1].url).toBe('https://graph.facebook.com/v27.0/upload:abc')
    expect(calls[1].init.headers).toMatchObject({ authorization: 'OAuth TOK', file_offset: '0' })
  })
})
