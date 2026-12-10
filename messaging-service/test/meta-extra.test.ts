import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { formatMetaTemplateRef } from '@jeffi/api-contracts'
import { sendWhatsApp, sendMedia, uploadTemplateSample, metaMediaPlan, createTemplate, listTemplates, templateUsage, businessVerification, toJpeg, MetaError } from '../src/providers/meta'

const ov = { sender: '+919900000000', config: { access_token: 'TOK', phone_number_id: 'PID', waba_id: 'WABA' } }
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })

let calls: Array<{ url: string; init: any }>
let replies: Response[]
beforeEach(() => {
  calls = []; replies = []
  vi.stubGlobal('fetch', vi.fn(async (url: any, init: any) => {
    calls.push({ url: String(url), init })
    const r = replies.shift()
    if (!r) throw new Error(`unexpected fetch ${url}`)
    return r
  }))
})
afterEach(() => { vi.unstubAllGlobals(); delete process.env.META_APP_ID })

describe('graph error mapping', () => {
  it('carries the HTTP status and Meta code, preferring the user message', async () => {
    replies.push(json({ error: { message: 'tech', error_user_msg: 'friendly', code: 100 } }, 400))
    const e = await sendWhatsApp({ to: '+919876543210', body: 'x', messageId: 'm' }, ov).catch(x => x)
    expect(e).toBeInstanceOf(MetaError)
    expect(e).toMatchObject({ message: 'friendly', status: 400, code: 100 })
  })
  it('falls back to the HTTP status when the body is not JSON', async () => {
    replies.push(new Response('<html>', { status: 503 }))
    await expect(sendWhatsApp({ to: '+919876543210', body: 'x', messageId: 'm' }, ov)).rejects.toMatchObject({ message: 'Meta returned HTTP 503', status: 503 })
  })
  it('an error object on a 200 still fails', async () => {
    replies.push(json({ error: { message: 'soft' } }))
    await expect(createTemplate(ov, {})).rejects.toThrow('soft')
  })
  it('a send with no message id in the reply fails', async () => {
    replies.push(json({ messages: [] }))
    await expect(sendWhatsApp({ to: '+919876543210', body: 'x', messageId: 'm' }, ov)).rejects.toThrow('no message id')
  })
})

describe('credentials', () => {
  it('a store number without a token or phone id is named as such', async () => {
    await expect(sendWhatsApp({ to: '+91', body: 'x', messageId: 'm' }, { sender: 's', config: {} })).rejects.toThrow(/This store's Meta WhatsApp number/)
  })
  it('template calls need the waba id too', async () => {
    const noWaba = { sender: 's', config: { access_token: 't', phone_number_id: 'p' } }
    await expect(createTemplate(noWaba, {})).rejects.toThrow(/WABA id/)
    await expect(listTemplates(noWaba)).rejects.toThrow(/WABA id/)
  })
  it('listTemplates stops when a page has no data and follows no further', async () => {
    replies.push(json({}))
    expect(await listTemplates(ov)).toEqual([])
    expect(calls).toHaveLength(1)
    expect(new URL(calls[0].url).searchParams.get('limit')).toBe('200')
  })
})

describe('uploadTemplateSample failures', () => {
  beforeEach(() => { process.env.META_APP_ID = ' APP ' })
  it('no session id', async () => {
    replies.push(json({}))
    await expect(uploadTemplateSample(ov, Buffer.from('x'), 'image/jpeg', 's.jpg')).rejects.toThrow('no upload session')
  })
  it('upload rejected with Meta message or generic', async () => {
    replies.push(json({ id: 'u1' }), json({ error: { message: 'too big' } }, 400))
    await expect(uploadTemplateSample(ov, Buffer.from('x'), 'image/jpeg', 's.jpg')).rejects.toMatchObject({ message: 'too big', status: 400 })
    replies.push(json({ id: 'u1' }), json({}, 200))
    await expect(uploadTemplateSample(ov, Buffer.from('x'), 'image/jpeg', 's.jpg')).rejects.toThrow('Meta upload failed')
  })
  it('a missing META_APP_ID is a 503', async () => {
    process.env.META_APP_ID = '  '
    await expect(uploadTemplateSample(ov, Buffer.from('x'), 'a/b', 'f')).rejects.toMatchObject({ status: 503 })
  })
})

describe('sendWhatsApp header handling', () => {
  const imgRef = formatMetaTemplateRef({ name: 'img_v1', lang: 'en', header: { slot: '2', kind: 'image' }, buttons: [] })

  it('an image header that is not jpeg/png is converted to JPEG before upload', async () => {
    const sharp = (await import('sharp')).default
    const webp = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#f00' } }).webp().toBuffer()
    replies.push(new Response(new Uint8Array(webp), { headers: { 'content-type': 'image/webp' } }), json({ id: 'MID' }), json({ messages: [{ id: 'w' }] }))
    await sendWhatsApp({ to: '+919876543210', contentSid: imgRef, variables: { '1': 'a' }, messageId: 'm', header: { url: 'https://s.example/p.webp' } }, ov)
    expect(calls[1].init.body.get('type')).toBe('image/jpeg')
    expect(calls[1].init.body.get('file').name).toBe('file')
    const header = JSON.parse(calls[2].init.body).template.components[0]
    expect(header.parameters[0]).toEqual({ type: 'image', image: { id: 'MID' } })
  })

  it('a failed header fetch is a 422', async () => {
    replies.push(new Response('', { status: 404 }))
    await expect(sendWhatsApp({ to: '+919876543210', contentSid: imgRef, messageId: 'm', header: { url: 'https://s.example/p.png' } }, ov)).rejects.toMatchObject({ status: 422 })
  })

  it('a template without a header slot ignores a given header and sends no variables as empty', async () => {
    replies.push(json({ messages: [{ id: 'w' }] }))
    await sendWhatsApp({ to: '+919876543210', contentSid: 'meta:plain_v1:en', messageId: 'm', header: { url: 'https://s.example/x.pdf' } }, ov)
    expect(calls).toHaveLength(1)
    expect(JSON.parse(calls[0].init.body).template.name).toBe('plain_v1')
  })

  it('free text with no body sends an empty text', async () => {
    replies.push(json({ messages: [{ id: 'w' }] }))
    await sendWhatsApp({ to: '+919876543210', messageId: 'm' }, ov)
    expect(JSON.parse(calls[0].init.body).text.body).toBe('')
  })
})

describe('sendMedia', () => {
  it('needs bytes or a url', async () => {
    await expect(sendMedia({ to: '+919876543210' }, ov)).rejects.toThrow('bytes or a url')
  })
  it('fetches a url, guesses the mime from the extension, and sends a captioned image', async () => {
    replies.push(new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'application/octet-stream' } }), json({ id: 'M' }), json({ messages: [{ id: 'w' }] }))
    await sendMedia({ to: '+919876543210', url: 'https://s.example/a/pic.png?sig=1', caption: 'hi' }, ov)
    expect(calls[1].init.body.get('type')).toBe('image/png')
    expect(JSON.parse(calls[2].init.body).image).toEqual({ id: 'M', caption: 'hi' })
  })
  it('unknown extension falls back to octet-stream and goes as a document', async () => {
    replies.push(new Response(new Uint8Array([1]), { headers: { 'content-type': 'application/octet-stream' } }), json({ id: 'M' }), json({ messages: [{ id: 'w' }] }))
    await sendMedia({ to: '+919876543210', url: 'https://s.example/blob.xyz' }, ov)
    expect(JSON.parse(calls[2].init.body).document.filename).toBe('document')
  })
  it('a sticker is sent as type sticker without a plus on the number', async () => {
    replies.push(json({ id: 'S' }), json({ messages: [{ id: 'w' }] }))
    await sendMedia({ to: '+919876543210', bytes: Buffer.from('w'), mime: 'image/webp', sticker: true }, ov)
    expect(JSON.parse(calls[1].init.body)).toMatchObject({ type: 'sticker', to: '919876543210', sticker: { id: 'S' } })
  })
  it('a non-jpeg image is converted before upload', async () => {
    const sharp = (await import('sharp')).default
    const gif = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#0f0' } }).webp().toBuffer()
    replies.push(json({ id: 'I' }), json({ messages: [{ id: 'w' }] }))
    await sendMedia({ to: '+919876543210', bytes: gif, mime: 'image/webp' }, ov)
    expect(calls[0].init.body.get('type')).toBe('image/jpeg')
  })
  it('a url over the cap is refused', async () => {
    replies.push(new Response('x', { headers: { 'content-length': String(101 * 1024 * 1024) } }))
    await expect(sendMedia({ to: '+919876543210', url: 'https://s.example/big.mp4' }, ov)).rejects.toMatchObject({ status: 413 })
  })
})

describe('plans and conversion', () => {
  it('an empty mime is a document; svg is a document; oversize video becomes a document', () => {
    expect(metaMediaPlan('', 10)).toMatchObject({ kind: 'document', mime: 'application/octet-stream' })
    expect(metaMediaPlan('image/svg+xml', 10).kind).toBe('document')
    expect(metaMediaPlan('video/mp4; codecs=x', 17 * 1024 * 1024).kind).toBe('document')
    expect(metaMediaPlan('video/mp4', 1).kind).toBe('video')
    expect(metaMediaPlan('audio/ogg', 1).kind).toBe('audio')
    expect(metaMediaPlan('image/webp', 600 * 1024, { sticker: true }).kind).toBe('image')
  })
  it('toJpeg returns a jpeg for a real image', async () => {
    const sharp = (await import('sharp')).default
    const png = await sharp({ create: { width: 30, height: 30, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.5 } } }).png().toBuffer()
    const out = await toJpeg(png)
    expect(out[0]).toBe(0xff)
    expect(out[1]).toBe(0xd8)
  })
})

describe('template usage and verification', () => {
  it('reads the count and cap from the listing summary', async () => {
    replies.push(json({ data: [], summary: { message_template_count: 12, message_template_limit: 250 } }))
    expect(await templateUsage(ov)).toEqual({ count: 12, limit: 250 })
    expect(calls[0].url).toContain('/WABA/message_templates')
    expect(calls[0].url).toContain('summary=message_template_count')
  })
  it('falls back to total_count and leaves an unsaid cap null', async () => {
    replies.push(json({ data: [], summary: { total_count: 7 } }))
    expect(await templateUsage(ov)).toEqual({ count: 7, limit: null })
    replies.push(json({ data: [] }))
    expect(await templateUsage(ov)).toEqual({ count: null, limit: null })
  })
  it('reads the business verification of the WABA', async () => {
    replies.push(json({ business_verification_status: 'verified' }))
    expect(await businessVerification(ov)).toBe('verified')
    expect(calls[0].url).toContain('fields=business_verification_status')
    replies.push(json({ id: 'WABA' }))
    expect(await businessVerification(ov)).toBeNull()
  })
})
