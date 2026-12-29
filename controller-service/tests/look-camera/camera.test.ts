// @vitest-environment node
import { createHmac } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { describe, it, expect } from 'vitest'
import { hostAllowed, Pipe, resolverRules, screenTops, SIZES } from '../../look-camera/chrome.mjs'
import { requestOf, tokenOk } from '../../look-camera/server.mjs'

// The look check's camera: only the controller's token, only our hosts, one screen after another, and the browser's
// pipe read message by message.

const KEY = Buffer.from('ab'.repeat(32), 'hex')
const NOW = 1_800_000_000_000
const token = (claims: object, key = KEY) => {
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url')
  return `Bearer ${body}.${createHmac('sha256', key).update(body).digest('base64url')}`
}

describe('the camera token', () => {
  it('takes the controller token of the next minutes', () => {
    expect(tokenOk(token({ a: 'look-camera', e: NOW / 1000 + 60 }), KEY, NOW)).toBe(true)
  })

  it('refuses another key, another audience, an old token and one that lives too long', () => {
    expect(tokenOk(token({ a: 'look-camera', e: NOW / 1000 + 60 }, Buffer.from('cd'.repeat(32), 'hex')), KEY, NOW)).toBe(false)
    expect(tokenOk(token({ a: 'gateway', e: NOW / 1000 + 60 }), KEY, NOW)).toBe(false)
    expect(tokenOk(token({ a: 'look-camera', e: NOW / 1000 - 1 }), KEY, NOW)).toBe(false)
    expect(tokenOk(token({ a: 'look-camera', e: NOW / 1000 + 3600 }), KEY, NOW)).toBe(false)
    expect(tokenOk(undefined, KEY, NOW)).toBe(false)
    expect(tokenOk(token({ a: 'look-camera', e: NOW / 1000 + 60 }), null, NOW)).toBe(false)
  })
})

describe('what the camera opens', () => {
  const HOSTS = ['ecom.example.com', 'cdn.example.com']

  it('opens https pages of its own hosts, with the pictures of the hosts it also allows', () => {
    expect(requestOf({ url: 'https://ecom.example.com/look/1?t=x', allow: ['cdn.example.com', 'evil.example.net', 7] }, HOSTS)).toEqual({
      url: 'https://ecom.example.com/look/1?t=x',
      allow: ['ecom.example.com', 'cdn.example.com'],
      sizes: ['phone', 'computer'],
      maxHeight: 6000,
    })
  })

  it('refuses other hosts, plain http and anything that is not a page', () => {
    expect(requestOf({ url: 'https://evil.example.net/' }, HOSTS)).toBeNull()
    expect(requestOf({ url: 'http://ecom.example.com/' }, HOSTS)).toBeNull()
    expect(requestOf({ url: 'file:///etc/passwd' }, HOSTS)).toBeNull()
    expect(requestOf(null, HOSTS)).toBeNull()
    expect(requestOf({ url: 'https://ecom.example.com/' }, [])).toBeNull()
  })

  it('keeps the sizes it knows and the height within bounds', () => {
    const r = requestOf({ url: 'https://ecom.example.com/', sizes: ['phone', 'tv', 'phone'], maxHeight: 99_999 }, HOSTS)
    expect(r?.sizes).toEqual(['phone'])
    expect(r?.maxHeight).toBe(8000)
    expect(requestOf({ url: 'https://ecom.example.com/', maxHeight: 10 }, HOSTS)?.maxHeight).toBe(844)
  })

  it('lets the page fetch only https from the allowed hosts, and resolves no other name', () => {
    expect(hostAllowed('https://cdn.example.com/a.jpg', ['cdn.example.com'])).toBe(true)
    expect(hostAllowed('http://cdn.example.com/a.jpg', ['cdn.example.com'])).toBe(false)
    expect(hostAllowed('https://fonts.googleapis.com/css2', ['cdn.example.com'])).toBe(false)
    expect(hostAllowed('not a url', ['cdn.example.com'])).toBe(false)
    expect(resolverRules(['ecom.example.com', 'cdn.example.com'])).toBe('--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE ecom.example.com, EXCLUDE cdn.example.com')
  })
})

describe('the pictures', () => {
  it('takes one screen after another, the last flush with the end, at most as many as allowed', () => {
    expect(screenTops(600, 844, 8)).toEqual([0])
    expect(screenTops(2000, 844, 8)).toEqual([0, 844, 1156])
    expect(screenTops(1688, 844, 8)).toEqual([0, 844])
    expect(screenTops(20_000, 800, SIZES.computer.most)).toEqual([0, 800, 1600, 2400, 3200, 4000])
  })
})

describe("the browser's pipe", () => {
  const pipe = () => {
    const read = new EventEmitter()
    const sent: string[] = []
    const p = new Pipe({ write: (s: string) => sent.push(s) } as never, read as never)
    return { p, read, sent }
  }

  it('sends numbered messages ended by a NUL and answers each from its reply, however the bytes arrive', async () => {
    const { p, read, sent } = pipe()
    const a = p.send('Page.navigate', { url: 'https://ecom.example.com/' }, 'S1')
    const b = p.send('Runtime.evaluate', {})
    expect(sent.map(s => s.endsWith('\0'))).toEqual([true, true])
    expect(JSON.parse(sent[0].slice(0, -1))).toEqual({ id: 1, method: 'Page.navigate', params: { url: 'https://ecom.example.com/' }, sessionId: 'S1' })
    const reply = Buffer.from('{"id":2,"result":{"v":"é"}}\0{"id":1,"result":{"frameId":"F"}}\0')
    // Cut inside the two bytes of é.
    read.emit('data', reply.subarray(0, 24))
    read.emit('data', reply.subarray(24))
    await expect(b).resolves.toEqual({ v: 'é' })
    await expect(a).resolves.toEqual({ frameId: 'F' })
  })

  it('passes events on, fails a refused command, and fails all that wait when the browser closes', async () => {
    const { p, read } = pipe()
    const seen: unknown[] = []
    const off = p.on('Page.loadEventFired', (params, sid) => seen.push([params, sid]))
    read.emit('data', Buffer.from('{"method":"Page.loadEventFired","params":{"t":1},"sessionId":"S1"}\0'))
    off()
    read.emit('data', Buffer.from('{"method":"Page.loadEventFired","params":{"t":2}}\0'))
    expect(seen).toEqual([[{ t: 1 }, 'S1']])
    const refused = p.send('Page.navigate')
    read.emit('data', Buffer.from('{"id":1,"error":{"message":"No target"}}\0'))
    await expect(refused).rejects.toThrow('No target')
    const waiting = p.send('Page.captureScreenshot')
    p.close(new Error('the browser closed'))
    await expect(waiting).rejects.toThrow('the browser closed')
  })

  it('fails what waits and what is sent later when the browser resets the pipe, without throwing', async () => {
    const { p, read, sent } = pipe()
    const waiting = p.send('Page.navigate')
    read.emit('error', Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }))
    await expect(waiting).rejects.toThrow('ECONNRESET')
    await expect(p.send('Page.captureScreenshot')).rejects.toThrow('ECONNRESET')
    expect(sent).toHaveLength(1)
  })
})
