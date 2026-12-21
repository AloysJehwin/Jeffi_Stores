// One WebSocket over an upgraded socket: messages in, sends out, pings, backpressure and the closing handshake.

import type { Duplex } from 'node:stream'
import { FrameError, FrameParser, OP, closePayload, encodeFrame } from './frame'

export interface WsConnOptions {
  /** 'server' reads masked frames and sends plain ones; 'client' the other way round. */
  role: 'server' | 'client'
  maxMessage: number
  /** Ping interval; two unanswered pings drop the peer. 0: no pings. */
  pingMs?: number
  /** More than this queued for the peer closes the connection with 4503 (a reader that stopped). */
  maxBuffer?: number
}

export class WsConn {
  onText: (text: string) => void = () => {}
  onBinary: (data: Buffer) => void = () => {}
  /** Once, when the socket is gone. 1006: dropped without a closing handshake. */
  onClose: (code: number, reason: string) => void = () => {}
  /** The queue for the peer fell back under the socket's high-water mark. */
  onDrain: () => void = () => {}

  framesIn = 0
  framesOut = 0
  bytesIn = 0
  bytesOut = 0

  private parser: FrameParser
  private sentClose = false
  private gotClose: { code: number; reason: string } | null = null
  private finished = false
  private missed = 0
  private pinger: ReturnType<typeof setInterval> | null = null
  private killer: ReturnType<typeof setTimeout> | null = null
  private paused = false
  private closeCode: { code: number; reason: string } | null = null

  constructor(private readonly socket: Duplex, private readonly opts: WsConnOptions, head?: Buffer) {
    this.parser = new FrameParser({ maxMessage: opts.maxMessage, masked: opts.role === 'server' })
    ;(socket as Duplex & { setNoDelay?: (v: boolean) => void }).setNoDelay?.(true)
    socket.on('data', (c: Buffer) => this.read(c))
    socket.on('drain', () => this.onDrain())
    socket.on('error', () => this.finish(1006, 'socket error'))
    socket.on('close', () => this.finish(1006, ''))
    socket.on('end', () => { if (!this.finished) socket.end() })
    if (opts.pingMs) {
      this.pinger = setInterval(() => {
        if (++this.missed > 2) return this.terminate()
        this.frame(OP.ping, Buffer.alloc(0))
      }, opts.pingMs)
      this.pinger.unref?.()
    }
    if (head?.length) queueMicrotask(() => this.read(head))
  }

  get open(): boolean { return !this.sentClose && !this.gotClose && !this.finished }
  /** Bytes queued for the peer and not yet written to the network. */
  buffered(): number { return this.socket.writableLength }

  sendText(text: string): boolean { return this.message(OP.text, Buffer.from(text, 'utf8')) }
  sendJson(value: unknown): boolean { return this.sendText(JSON.stringify(value)) }
  sendBinary(data: Buffer): boolean { return this.message(OP.binary, data) }

  /** Stop reading from the peer (its TCP window fills and it slows down) until resume(). */
  pause(): void { if (!this.paused) { this.paused = true; this.socket.pause() } }
  resume(): void { if (this.paused) { this.paused = false; this.socket.resume() } }

  /** Starts the closing handshake; the socket is destroyed if the peer does not answer within 2 s. */
  close(code = 1000, reason = ''): void {
    if (this.finished || this.sentClose) return
    this.sentClose = true
    this.closeCode = { code, reason }
    this.frame(OP.close, closePayload(code, reason))
    this.killer = setTimeout(() => this.terminate(), 2000)
    this.killer.unref?.()
  }

  terminate(): void {
    this.socket.destroy()
  }

  private message(op: number, payload: Buffer): boolean {
    if (!this.open) return false
    const ok = this.frame(op, payload)
    if (this.opts.maxBuffer && this.socket.writableLength > this.opts.maxBuffer) {
      this.close(4503, 'slow_consumer')
      return false
    }
    return ok
  }

  private frame(op: number, payload: Buffer): boolean {
    if (this.finished || this.socket.destroyed) return false
    const f = encodeFrame(op, payload, this.opts.role === 'client')
    this.framesOut++
    this.bytesOut += payload.length
    return this.socket.write(f)
  }

  private read(chunk: Buffer): void {
    if (this.finished) return
    let msgs
    try {
      msgs = this.parser.push(chunk)
    } catch (err) {
      const code = err instanceof FrameError ? err.code : 1002
      this.closeCode = { code, reason: err instanceof Error ? err.message : 'protocol error' }
      this.sentClose = true
      this.frame(OP.close, closePayload(code, this.closeCode.reason))
      this.end()
      return
    }
    for (const m of msgs) {
      this.missed = 0
      if (m.kind === 'ping') { this.frame(OP.pong, m.data); continue }
      if (m.kind === 'pong') continue
      if (m.kind === 'close') {
        this.gotClose = { code: m.code, reason: m.reason }
        if (!this.sentClose) {
          this.sentClose = true
          this.frame(OP.close, m.code === 1005 ? Buffer.alloc(0) : closePayload(m.code, m.reason))
        }
        this.end()
        return
      }
      // Messages after our close frame are dropped (the peer has not seen it yet).
      if (this.sentClose) continue
      this.framesIn++
      if (m.kind === 'text') { this.bytesIn += Buffer.byteLength(m.data); this.onText(m.data) }
      else { this.bytesIn += m.data.length; this.onBinary(m.data) }
    }
  }

  private end(): void {
    // The server ends TCP first (RFC 6455 7.1.1); a client waits for it briefly.
    if (this.opts.role === 'server') this.socket.end()
    if (!this.killer) {
      this.killer = setTimeout(() => this.terminate(), this.opts.role === 'server' ? 1000 : 2000)
      this.killer.unref?.()
    }
  }

  private finish(code: number, reason: string): void {
    if (this.finished) return
    this.finished = true
    if (this.pinger) clearInterval(this.pinger)
    if (this.killer) clearTimeout(this.killer)
    // Ours when the peer never answered, else the peer's (its echo of ours, or its own); 1006 when neither.
    const r = this.closeCode && !this.gotClose ? this.closeCode : this.gotClose ?? { code, reason }
    this.onClose(r.code, r.reason)
  }
}
