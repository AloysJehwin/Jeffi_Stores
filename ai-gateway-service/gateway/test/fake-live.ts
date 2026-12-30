// A fake of Google's Live API for tests and the local smoke test (no key, no cost):
//   npx tsx ai-gateway-service/gateway/test/fake-live.ts        (listens on :9300; AI_LIVE_UPSTREAM_URL=ws://localhost:9300)
// It answers setup with setupComplete and a resumption handle, echoes audio back as the model's speech with usage,
// answers text with a transcript, and records every message it got.

import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { accept, refuse } from '../src/ws/handshake'
import type { WsConn } from '../src/ws/conn'

export interface FakeLiveOptions {
  port?: number
  /** Refuse the handshake with this HTTP status. */
  refuseStatus?: number
  /** Never send setupComplete. */
  silent?: boolean
  /** Send Google's messages as binary frames (as Google does). */
  binary?: boolean
  /** usageMetadata sent with each echoed audio chunk; null sends none. */
  usage?: Record<string, unknown> | null
}

export interface FakeLive {
  url: string
  /** Every message received, per connection (0 = the first). */
  received: Record<string, any>[][]
  connections: number
  /** Sends to the newest connection. */
  send(msg: Record<string, unknown>): void
  /** Closes the newest connection with a code (1011 = Google's error, 1008 = refused). */
  drop(code?: number, reason?: string): void
  waitFor(pred: (m: Record<string, any>, conn: number) => boolean, timeoutMs?: number): Promise<Record<string, any>>
  close(): Promise<void>
}

export async function startFakeLive(opts: FakeLiveOptions = {}): Promise<FakeLive> {
  const conns: WsConn[] = []
  const received: Record<string, any>[][] = []
  const waiters: { pred: (m: Record<string, any>, i: number) => boolean; resolve: (m: Record<string, any>) => void }[] = []
  const server: Server = createServer((_req, res) => { res.writeHead(404).end() })
  server.on('upgrade', (req, socket, head) => {
    if (opts.refuseStatus) return refuse(socket, opts.refuseStatus, { error: { code: opts.refuseStatus, message: 'refused by the fake' } })
    const conn = accept(req, socket, head, { maxMessage: 16 << 20 })
    if (!conn) return
    const i = conns.push(conn) - 1
    received[i] = []
    const out = (m: Record<string, unknown>) => (opts.binary ? conn.sendBinary(Buffer.from(JSON.stringify(m))) : conn.sendJson(m))
    conn.onText = t => {
      const m = JSON.parse(t) as Record<string, any>
      received[i].push(m)
      for (const w of [...waiters]) if (w.pred(m, i)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m) }
      if (m.setup && !opts.silent) {
        out({ setupComplete: {} })
        out({ sessionResumptionUpdate: { newHandle: `handle-${i}`, resumable: true } })
      }
      const audio = m.realtimeInput?.audio
      if (audio?.data) {
        out({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: audio.data } }] } } })
        if (opts.usage !== null) {
          out({ usageMetadata: opts.usage ?? {
            promptTokenCount: 30, responseTokenCount: 20,
            promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 25 }, { modality: 'TEXT', tokenCount: 5 }],
            responseTokensDetails: [{ modality: 'AUDIO', tokenCount: 20 }],
          } })
        }
      }
      if (typeof m.realtimeInput?.text === 'string') {
        out({ serverContent: { outputTranscription: { text: 'ok' } } })
        out({ serverContent: { turnComplete: true } })
      }
    }
  })
  await new Promise<void>(resolve => server.listen(opts.port ?? 0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  return {
    url: `ws://127.0.0.1:${port}/ws`,
    received,
    get connections() { return conns.length },
    send: m => { const c = conns[conns.length - 1]; if (opts.binary) c.sendBinary(Buffer.from(JSON.stringify(m))); else c.sendJson(m) },
    drop: (code = 1011, reason = '') => conns[conns.length - 1]?.close(code, reason),
    waitFor: (pred, timeoutMs = 3000) => {
      for (const [i, list] of received.entries()) for (const m of list ?? []) if (pred(m, i)) return Promise.resolve(m)
      return new Promise((resolve, reject) => {
        const w = { pred, resolve }
        waiters.push(w)
        setTimeout(() => { const k = waiters.indexOf(w); if (k >= 0) { waiters.splice(k, 1); reject(new Error('fake live: timed out waiting')) } }, timeoutMs)
      })
    },
    close: () => new Promise<void>(resolve => {
      for (const c of conns) c.terminate()
      server.close(() => resolve())
    }),
  }
}

if (process.argv[1]?.endsWith('fake-live.ts')) {
  void startFakeLive({ port: Number(process.env.PORT) || 9300 }).then(f => console.log(`fake Live API on ${f.url}`))
}
