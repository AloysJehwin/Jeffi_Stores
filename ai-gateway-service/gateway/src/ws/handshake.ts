// The opening handshake: the gateway accepting an upgrade, refusing one with a JSON answer, and dialling out (Google).

import { STATUS_CODES, request as httpRequest, type IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { randomBytes } from 'node:crypto'
import type { Duplex } from 'node:stream'
import { acceptKey } from './frame'
import { WsConn, type WsConnOptions } from './conn'

/** The request is a well-formed WebSocket upgrade (RFC 6455 4.2.1). */
export function isUpgrade(req: IncomingMessage): boolean {
  const key = req.headers['sec-websocket-key']
  return req.method === 'GET'
    && String(req.headers.upgrade || '').toLowerCase() === 'websocket'
    && /\bupgrade\b/i.test(String(req.headers.connection || ''))
    && req.headers['sec-websocket-version'] === '13'
    && typeof key === 'string' && Buffer.from(key, 'base64').length === 16
}

/** Answers the upgrade with plain HTTP and a JSON body, then closes the socket. */
export function refuse(socket: Duplex, status: number, body: Record<string, unknown>, headers: Record<string, string> = {}): void {
  if (socket.destroyed) return
  const s = JSON.stringify(body)
  const extra = Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join('')
  socket.end(`HTTP/1.1 ${status} ${STATUS_CODES[status] ?? 'Error'}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(s)}\r\n${extra}Connection: close\r\n\r\n${s}`)
  setTimeout(() => socket.destroy(), 1000).unref?.()
}

/** Switches the protocol; null when the request is not a valid upgrade (refused with 400). */
export function accept(req: IncomingMessage, socket: Duplex, head: Buffer, opts: Omit<WsConnOptions, 'role'>): WsConn | null {
  if (!isUpgrade(req)) {
    refuse(socket, 400, { error: 'not a WebSocket upgrade', code: 'bad_request' })
    return null
  }
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
    + `Sec-WebSocket-Accept: ${acceptKey(String(req.headers['sec-websocket-key']))}\r\n\r\n`,
  )
  return new WsConn(socket, { ...opts, role: 'server' }, head)
}

/** Refused by the far side before upgrading: its HTTP status and (short) body. */
export class HandshakeError extends Error {
  constructor(readonly status: number, readonly body: string) { super(`WebSocket handshake refused: HTTP ${status}`) }
}

/** Dials a ws:// or wss:// URL. The URL may carry a key (Google's): it is never logged here. */
export function connect(url: string, opts: Omit<WsConnOptions, 'role'> & { headers?: Record<string, string>; timeoutMs?: number }): Promise<WsConn> {
  const u = new URL(url)
  const secure = u.protocol === 'wss:' || u.protocol === 'https:'
  const key = randomBytes(16).toString('base64')
  const req = (secure ? httpsRequest : httpRequest)({
    host: u.hostname,
    port: u.port || (secure ? 443 : 80),
    path: `${u.pathname}${u.search}`,
    method: 'GET',
    headers: {
      ...opts.headers,
      Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': key,
    },
    ...(secure ? { servername: u.hostname } : {}),
  })
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { req.destroy(new Error('WebSocket connect timed out')) }, opts.timeoutMs ?? 10_000)
    req.on('upgrade', (res, socket, head) => {
      clearTimeout(timer)
      if (res.headers['sec-websocket-accept'] !== acceptKey(key)) {
        socket.destroy()
        return reject(new Error('WebSocket handshake: bad Sec-WebSocket-Accept'))
      }
      resolve(new WsConn(socket, { ...opts, role: 'client' }, head))
    })
    req.on('response', res => {
      clearTimeout(timer)
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c: string) => { if (body.length < 2000) body += c })
      res.on('end', () => reject(new HandshakeError(res.statusCode ?? 0, body.slice(0, 2000))))
      res.on('error', reject)
    })
    req.on('error', err => { clearTimeout(timer); reject(err) })
    req.end()
  })
}
