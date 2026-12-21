import { createServer, request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { FrameError, FrameParser, OP, acceptKey, closePayload, encodeFrame } from '../src/ws/frame'
import { HandshakeError, accept, connect, refuse } from '../src/ws/handshake'
import type { WsConn } from '../src/ws/conn'

describe('frames', () => {
  it('computes the RFC 6455 accept key', () => {
    expect(acceptKey('dGhlIHNhbXBsZSBub25jZQ==')).toBe('s3pPLMBiTxaQ9kYGzzhZRbK+xOo=')
  })

  it('round-trips masked text across chunk boundaries and sizes', () => {
    const server = new FrameParser({ maxMessage: 1 << 20, masked: true })
    for (const size of [0, 5, 125, 126, 65535, 65536]) {
      const text = 'x'.repeat(size)
      const frame = encodeFrame(OP.text, Buffer.from(text), true)
      const out = [...server.push(frame.subarray(0, 3)), ...server.push(frame.subarray(3))]
      expect(out).toEqual([{ kind: 'text', data: text }])
    }
  })

  it('joins fragments and lets control frames through between them', () => {
    const p = new FrameParser({ maxMessage: 1024, masked: false })
    const out = p.push(Buffer.concat([
      encodeFrame(OP.text, Buffer.from('hel'), false, false),
      encodeFrame(OP.ping, Buffer.from('p'), false),
      encodeFrame(OP.cont, Buffer.from('lo'), false, true),
    ]))
    expect(out).toEqual([{ kind: 'ping', data: Buffer.from('p') }, { kind: 'text', data: 'hello' }])
  })

  it('reads close codes; an empty close is 1005', () => {
    const p = new FrameParser({ maxMessage: 1024, masked: false })
    expect(p.push(encodeFrame(OP.close, closePayload(4409, 'provider_inactive'), false))).toEqual([{ kind: 'close', code: 4409, reason: 'provider_inactive' }])
    expect(new FrameParser({ maxMessage: 1024, masked: false }).push(encodeFrame(OP.close, Buffer.alloc(0), false))).toEqual([{ kind: 'close', code: 1005, reason: '' }])
  })

  it('refuses unmasked client frames, oversized messages and bad UTF-8 with their close codes', () => {
    const code = (fn: () => unknown) => { try { fn() } catch (e) { return (e as FrameError).code } return 0 }
    expect(code(() => new FrameParser({ maxMessage: 1024, masked: true }).push(encodeFrame(OP.text, Buffer.from('a'), false)))).toBe(1002)
    expect(code(() => new FrameParser({ maxMessage: 4, masked: false }).push(encodeFrame(OP.text, Buffer.from('12345'), false)))).toBe(1009)
    expect(code(() => new FrameParser({ maxMessage: 64, masked: false }).push(encodeFrame(OP.text, Buffer.from([0xff, 0xfe]), false)))).toBe(1007)
    const rsv = encodeFrame(OP.text, Buffer.from('a'), false)
    rsv[0] |= 0x40
    expect(code(() => new FrameParser({ maxMessage: 64, masked: false }).push(rsv))).toBe(1002)
  })
})

let server: Server | null = null
const sockets = new Set<import('node:stream').Duplex>()
afterEach(async () => {
  for (const s of sockets) s.destroy()
  sockets.clear()
  await new Promise<void>(r => (server ? server.close(() => r()) : r()))
  server = null
})

async function listen(onConn: (c: WsConn) => void, opts: { maxMessage?: number; maxBuffer?: number; refuseWith?: number } = {}): Promise<string> {
  server = createServer((_q, s) => s.writeHead(404).end())
  server.on('upgrade', (req, socket, head) => {
    sockets.add(socket)
    if (opts.refuseWith) return refuse(socket, opts.refuseWith, { error: 'nope', code: 'provider_inactive' })
    const c = accept(req, socket, head, { maxMessage: opts.maxMessage ?? 1024, maxBuffer: opts.maxBuffer })
    if (c) onConn(c)
  })
  await new Promise<void>(r => server!.listen(0, '127.0.0.1', r))
  return `ws://127.0.0.1:${(server!.address() as AddressInfo).port}/x`
}

const closed = (c: WsConn) => new Promise<{ code: number; reason: string }>(r => { c.onClose = (code, reason) => r({ code, reason }) })

describe('connections', () => {
  it('echoes text and binary, then closes with the code both ends see', async () => {
    let serverSide!: WsConn
    let serverClosed!: Promise<{ code: number; reason: string }>
    const url = await listen(c => {
      serverSide = c
      c.onText = t => c.sendText(t.toUpperCase())
      c.onBinary = b => c.sendBinary(Buffer.concat([b, b]))
      serverClosed = closed(c)
    })
    const client = await connect(url, { maxMessage: 1024 })
    const got: unknown[] = []
    const two = new Promise<void>(r => {
      client.onText = t => { got.push(t); if (got.length === 2) r() }
      client.onBinary = b => { got.push([...b]); if (got.length === 2) r() }
    })
    client.sendText('hello')
    client.sendBinary(Buffer.from([1, 2]))
    await two
    expect(got).toEqual(['HELLO', [1, 2, 1, 2]])
    const clientClosed = closed(client)
    serverSide.close(4504, 'session_time_limit')
    expect(await clientClosed).toEqual({ code: 4504, reason: 'session_time_limit' })
    expect(await serverClosed).toEqual({ code: 4504, reason: 'session_time_limit' })
    expect(client.framesOut).toBeGreaterThanOrEqual(2)
  })

  it('closes with 1009 when a message is over the limit', async () => {
    let serverSide: Promise<{ code: number; reason: string }> | null = null
    const url = await listen(c => { serverSide = closed(c) }, { maxMessage: 8 })
    const client = await connect(url, { maxMessage: 1024 })
    const clientClosed = closed(client)
    client.sendText('more than eight bytes')
    expect((await clientClosed).code).toBe(1009)
    expect((await serverSide!).code).toBe(1009)
  })

  it('rejects a refused handshake with its status and body', async () => {
    const url = await listen(() => {}, { refuseWith: 409 })
    const err = await connect(url, { maxMessage: 1024 }).catch(e => e)
    expect(err).toBeInstanceOf(HandshakeError)
    expect(err.status).toBe(409)
    expect(JSON.parse(err.body)).toEqual({ error: 'nope', code: 'provider_inactive' })
  })

  it('refuses a plain GET on the upgrade path with 400', async () => {
    const url = await listen(() => {})
    const res = await new Promise<number>((resolve, reject) => {
      const u = new URL(url)
      const req = httpRequest({ host: u.hostname, port: u.port, path: '/x', headers: { Connection: 'Upgrade', Upgrade: 'websocket' } })
      req.on('response', r => resolve(r.statusCode ?? 0))
      req.on('upgrade', () => reject(new Error('upgraded')))
      req.on('error', reject)
      req.end()
    })
    expect(res).toBe(400)
  })
})
