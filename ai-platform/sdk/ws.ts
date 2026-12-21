// WebSocket sessions with the gateway: /v1/ws/live (realtime audio) and /v1/ws/chat (streamed chat on one socket).
// Uses the runtime's WebSocket (Node 22's sends the bearer token through `headers`); pass `WebSocket` to use another.

import type { SdkConfig } from './config'
import {
  AiClientError, type AiChatRequest, type AiChatResponse, type ChatWsServerEvent, type ChatWsUsage, type LiveServerEvent,
  type LiveStart, type LiveUsage,
} from './types'

export interface WsLike {
  binaryType: string
  readonly readyState: number
  readonly bufferedAmount: number
  send(data: string | ArrayBufferLike | ArrayBufferView): void
  close(code?: number, reason?: string): void
  onopen: ((ev: unknown) => void) | null
  onmessage: ((ev: { data: unknown }) => void) | null
  onclose: ((ev: { code: number; reason: string }) => void) | null
  onerror: ((ev: unknown) => void) | null
}
export type WsCtor = new (url: string, init?: unknown) => WsLike

export interface WsSessionOptions {
  /** Run on this provider (and model); the same checks as HTTP, at the handshake. */
  provider?: string
  model?: string
  /** The store's provider order. */
  providers?: string[]
  /** Billed to a store wallet: the model must be priced. */
  metered?: boolean
  /** Tenant id or 'platform'. */
  namespace?: string
  /** The most the session may cost (INR); reaching it closes with 4402. */
  budgetInr?: number
  WebSocket?: WsCtor
}

/** The session's URL: the gateway URL as ws(s)://, the options in the query (never the token). */
export function wsUrl(config: Pick<SdkConfig, 'gatewayUrl'>, path: string, o: WsSessionOptions = {}): string {
  const u = new URL(`${config.gatewayUrl.replace(/^http/, 'ws')}${path}`)
  if (o.provider) u.searchParams.set('provider', o.provider)
  if (o.model) u.searchParams.set('model', o.model)
  if (o.providers?.length) u.searchParams.set('providers', o.providers.join(','))
  if (o.metered) u.searchParams.set('metered', '1')
  if (o.namespace) u.searchParams.set('namespace', o.namespace)
  if (o.budgetInr != null) u.searchParams.set('budgetInr', String(o.budgetInr))
  return u.toString()
}

function dial(config: SdkConfig, path: string, o: WsSessionOptions): WsLike {
  const Ctor = o.WebSocket ?? (globalThis as unknown as { WebSocket?: WsCtor }).WebSocket
  if (!Ctor) throw new AiClientError('no WebSocket implementation: pass one as `WebSocket`', 'gateway')
  const ws = new Ctor(wsUrl(config, path, o), config.token ? { headers: { Authorization: `Bearer ${config.token}` } } : undefined)
  ws.binaryType = 'arraybuffer'
  return ws
}

const OPEN = 1

/** A live session: send PCM16 audio and control messages, get the model's audio and events back. */
export class LiveClient {
  /** Model speech, PCM16 mono at `ready.outputRate` (24 kHz). */
  onAudio: (pcm: Uint8Array) => void = () => {}
  onEvent: (e: LiveServerEvent) => void = () => {}
  /** The final event, or a synthetic one when the socket dropped without it. */
  readonly closed: Promise<Extract<LiveServerEvent, { type: 'closed' }>>
  ready: Extract<LiveServerEvent, { type: 'ready' }> | null = null
  private last: Extract<LiveServerEvent, { type: 'closed' }> | null = null
  private usage: LiveUsage | null = null

  private constructor(private readonly ws: WsLike, onReady: (r: LiveClient) => void, onFail: (e: Error) => void) {
    let settle!: (e: Extract<LiveServerEvent, { type: 'closed' }>) => void
    this.closed = new Promise(res => { settle = res })
    ws.onmessage = ev => {
      if (typeof ev.data !== 'string') { this.onAudio(new Uint8Array(ev.data as ArrayBuffer)); return }
      let e: LiveServerEvent
      try { e = JSON.parse(ev.data) as LiveServerEvent } catch { return }
      if (e.type === 'ready') { this.ready = e; onReady(this) }
      if (e.type === 'usage') this.usage = e.usage
      if (e.type === 'closed') this.last = e
      this.onEvent(e)
    }
    ws.onclose = ev => {
      if (!this.ready) onFail(new AiClientError(`live session closed before ready (${ev.code}${ev.reason ? `: ${ev.reason}` : ''})`, 'gateway'))
      settle(this.last ?? { type: 'closed', code: ev.code, reason: ev.reason || 'dropped', usage: this.usage as LiveUsage })
    }
    ws.onerror = () => {}
  }

  /** Connects, sends `start`, and resolves once the provider's session is ready. */
  static open(config: SdkConfig, start: Omit<LiveStart, 'type'>, opts: WsSessionOptions = {}): Promise<LiveClient> {
    return new Promise((resolve, reject) => {
      let ws: WsLike
      try { ws = dial(config, '/v1/ws/live', opts) } catch (err) { return reject(err) }
      const client = new LiveClient(ws, resolve, reject)
      ws.onopen = () => ws.send(JSON.stringify({ ...start, type: 'start' }))
      void client
    })
  }

  /** Bytes the socket has not sent yet: pause the microphone feed while this grows. */
  get buffered(): number { return this.ws.bufferedAmount }

  sendAudio(pcm: Uint8Array): void { if (this.ws.readyState === OPEN) this.ws.send(pcm) }
  sendText(text: string): void { this.json({ type: 'text', text }) }
  sendToolResult(id: string, name: string, result: unknown, scheduling?: 'INTERRUPT' | 'WHEN_IDLE' | 'SILENT'): void {
    this.json({ type: 'tool_result', id, name, result, ...(scheduling ? { scheduling } : {}) })
  }
  audioEnd(): void { this.json({ type: 'audio_end' }) }
  /** Ends the session; resolves with the final usage. */
  close(): Promise<Extract<LiveServerEvent, { type: 'closed' }>> {
    this.json({ type: 'close' })
    return this.closed
  }
  private json(v: unknown): void { if (this.ws.readyState === OPEN) this.ws.send(JSON.stringify(v)) }
}

/** Several chat requests over one socket, each resolving like aiChatStream(). */
export class ChatClient {
  readonly closed: Promise<Extract<ChatWsServerEvent, { type: 'closed' }>>
  private seq = 0
  private readonly waiting = new Map<string, { onText?: (t: string) => void; resolve: (r: AiChatResponse) => void; reject: (e: Error) => void }>()

  private constructor(private readonly ws: WsLike) {
    let settle!: (e: Extract<ChatWsServerEvent, { type: 'closed' }>) => void
    let last: Extract<ChatWsServerEvent, { type: 'closed' }> | null = null
    this.closed = new Promise(res => { settle = res })
    ws.onmessage = ev => {
      if (typeof ev.data !== 'string') return
      let e: ChatWsServerEvent
      try { e = JSON.parse(ev.data) as ChatWsServerEvent } catch { return }
      if (e.type === 'closed') { last = e; return }
      const w = 'id' in e && e.id ? this.waiting.get(e.id) : undefined
      if (!w) return
      if (e.type === 'text') w.onText?.(e.text)
      else if (e.type === 'done') { this.waiting.delete(e.id); w.resolve(e.response) }
      else if (e.type === 'error') { this.waiting.delete(e.id!); w.reject(new AiClientError(`AI gateway ${e.status}${e.code ? ` ${e.code}` : ''}: ${e.error}`, 'gateway')) }
    }
    ws.onclose = ev => {
      for (const w of this.waiting.values()) w.reject(new AiClientError(`chat session closed (${ev.code})`, 'gateway'))
      this.waiting.clear()
      const usage: ChatWsUsage = { promptTokens: 0, completionTokens: 0, costInr: 0, requests: 0 }
      settle(last ?? { type: 'closed', code: ev.code, reason: ev.reason || 'dropped', usage })
    }
    ws.onerror = () => {}
  }

  static open(config: SdkConfig, opts: WsSessionOptions = {}): Promise<ChatClient> {
    return new Promise((resolve, reject) => {
      let ws: WsLike
      try { ws = dial(config, '/v1/ws/chat', opts) } catch (err) { return reject(err) }
      const client = new ChatClient(ws)
      ws.onopen = () => resolve(client)
      void client.closed.then(e => reject(new AiClientError(`chat session refused or closed (${e.code})`, 'gateway')))
    })
  }

  chat(request: AiChatRequest, opts: { onText?: (t: string) => void; signal?: AbortSignal } = {}): Promise<AiChatResponse> {
    const id = `r${++this.seq}`
    return new Promise((resolve, reject) => {
      if (this.ws.readyState !== OPEN) return reject(new AiClientError('chat session is closed', 'gateway'))
      this.waiting.set(id, { onText: opts.onText, resolve, reject })
      opts.signal?.addEventListener('abort', () => { if (this.waiting.has(id) && this.ws.readyState === OPEN) this.ws.send(JSON.stringify({ type: 'cancel', id })) }, { once: true })
      this.ws.send(JSON.stringify({ type: 'chat', id, request }))
    })
  }

  close(): Promise<Extract<ChatWsServerEvent, { type: 'closed' }>> {
    if (this.ws.readyState === OPEN) this.ws.send(JSON.stringify({ type: 'close' }))
    return this.closed
  }
}
