// RFC 6455 frames, no extensions: the gateway's own codec, so the image needs no new dependency.

import { createHash, randomBytes } from 'node:crypto'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
export const acceptKey = (key: string): string => createHash('sha1').update(key + GUID).digest('base64')

export const OP = { cont: 0x0, text: 0x1, binary: 0x2, close: 0x8, ping: 0x9, pong: 0xa } as const

/** A protocol violation: the connection closes with `code` (1002 protocol, 1007 bad UTF-8, 1009 too big). */
export class FrameError extends Error {
  constructor(readonly code: number, message: string) { super(message) }
}

export type Message =
  | { kind: 'text'; data: string }
  | { kind: 'binary'; data: Buffer }
  | { kind: 'close'; code: number; reason: string }
  | { kind: 'ping'; data: Buffer }
  | { kind: 'pong'; data: Buffer }

/** One frame. Clients mask (RFC 6455 5.3), servers never do. */
export function encodeFrame(op: number, payload: Buffer, mask: boolean, fin = true): Buffer {
  const len = payload.length
  const head = len < 126 ? 2 : len < 65536 ? 4 : 10
  const out = Buffer.allocUnsafe(head + (mask ? 4 : 0) + len)
  out[0] = (fin ? 0x80 : 0) | op
  if (len < 126) out[1] = len
  else if (len < 65536) { out[1] = 126; out.writeUInt16BE(len, 2) }
  else { out[1] = 127; out.writeBigUInt64BE(BigInt(len), 2) }
  if (!mask) { payload.copy(out, head); return out }
  out[1] |= 0x80
  const key = randomBytes(4)
  key.copy(out, head)
  for (let i = 0; i < len; i++) out[head + 4 + i] = payload[i] ^ key[i & 3]
  return out
}

export function closePayload(code: number, reason = ''): Buffer {
  const r = Buffer.from(reason.slice(0, 120), 'utf8').subarray(0, 123)
  const out = Buffer.allocUnsafe(2 + r.length)
  out.writeUInt16BE(code, 0)
  r.copy(out, 2)
  return out
}

const validCloseCode = (c: number) => (c >= 1000 && c <= 1014 && c !== 1004 && c !== 1005 && c !== 1006) || (c >= 3000 && c <= 4999)
const utf8 = new TextDecoder('utf-8', { fatal: true })

function text(buf: Buffer): string {
  try { return utf8.decode(buf) } catch { throw new FrameError(1007, 'invalid UTF-8') }
}

/** Incremental parser: push socket chunks, get whole messages (fragments joined, control frames between them). */
export class FrameParser {
  private buf: Buffer = Buffer.alloc(0)
  private frag: { op: number; parts: Buffer[]; size: number } | null = null

  constructor(private readonly opts: { maxMessage: number; masked: boolean }) {}

  push(chunk: Buffer): Message[] {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk
    const out: Message[] = []
    for (;;) {
      const m = this.next()
      if (m === undefined) break
      if (m) out.push(m)
    }
    return out
  }

  /** undefined: needs more bytes; null: a frame consumed with no message yet (a fragment). */
  private next(): Message | null | undefined {
    const b = this.buf
    if (b.length < 2) return undefined
    const fin = (b[0] & 0x80) !== 0
    if (b[0] & 0x70) throw new FrameError(1002, 'reserved bits set')
    const op = b[0] & 0x0f
    const masked = (b[1] & 0x80) !== 0
    if (masked !== this.opts.masked) throw new FrameError(1002, masked ? 'server frames must not be masked' : 'client frames must be masked')
    let len = b[1] & 0x7f
    let off = 2
    if (len === 126) {
      if (b.length < 4) return undefined
      len = b.readUInt16BE(2)
      off = 4
    } else if (len === 127) {
      if (b.length < 10) return undefined
      const big = b.readBigUInt64BE(2)
      if (big > BigInt(this.opts.maxMessage)) throw new FrameError(1009, 'message too big')
      len = Number(big)
      off = 10
    }
    const control = op >= 0x8
    if (control && (!fin || len > 125)) throw new FrameError(1002, 'bad control frame')
    if (!control && (this.frag ? this.frag.size : 0) + len > this.opts.maxMessage) throw new FrameError(1009, 'message too big')
    const keyAt = off
    if (masked) off += 4
    if (b.length < off + len) return undefined
    let payload = b.subarray(off, off + len)
    if (masked) {
      const p = Buffer.allocUnsafe(len)
      for (let i = 0; i < len; i++) p[i] = payload[i] ^ b[keyAt + (i & 3)]
      payload = p
    } else {
      payload = Buffer.from(payload)
    }
    this.buf = b.subarray(off + len)

    if (op === OP.close) {
      if (len === 1) throw new FrameError(1002, 'bad close frame')
      const code = len >= 2 ? payload.readUInt16BE(0) : 1005
      if (len >= 2 && !validCloseCode(code)) throw new FrameError(1002, 'bad close code')
      return { kind: 'close', code, reason: len > 2 ? text(payload.subarray(2)) : '' }
    }
    if (op === OP.ping) return { kind: 'ping', data: payload }
    if (op === OP.pong) return { kind: 'pong', data: payload }
    if (op === OP.cont) {
      if (!this.frag) throw new FrameError(1002, 'continuation without a start')
      this.frag.parts.push(payload)
      this.frag.size += len
      if (!fin) return null
      const whole = Buffer.concat(this.frag.parts)
      const first = this.frag.op
      this.frag = null
      return first === OP.text ? { kind: 'text', data: text(whole) } : { kind: 'binary', data: whole }
    }
    if (op !== OP.text && op !== OP.binary) throw new FrameError(1002, `unknown opcode ${op}`)
    if (this.frag) throw new FrameError(1002, 'new message inside a fragmented one')
    if (!fin) { this.frag = { op, parts: [payload], size: len }; return null }
    return op === OP.text ? { kind: 'text', data: text(payload) } : { kind: 'binary', data: payload }
  }
}
