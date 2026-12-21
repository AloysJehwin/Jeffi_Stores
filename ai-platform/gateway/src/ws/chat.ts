// One /v1/ws/chat session: chat requests over one socket, each streamed back like POST /v1/chat/stream.

import { randomUUID } from 'node:crypto'
import type { AiChatRequest, AiChatResponse, AiChatStreamEvent, ChatWsServerEvent, ChatWsUsage } from '../../../sdk/types'
import { CodedHttpError } from '../errors'
import type { WsConn } from './conn'

export interface ChatContext {
  provider?: string
  model?: string
  providers?: string[]
  namespace?: string
  metered?: boolean
  budgetInr?: number
}

export interface ChatSessionDeps {
  run(req: AiChatRequest, emit: (e: AiChatStreamEvent) => void, signal: AbortSignal): Promise<AiChatResponse>
  /** The pin checks and rewrite for one request; throws the coded refusals. */
  prepare(req: AiChatRequest): AiChatRequest
  status(err: unknown): number
  limits: { concurrency: number; idleS: number }
  log(entry: Record<string, unknown>): void
  now?: () => number
}

const ID = /^[A-Za-z0-9._:-]{1,64}$/

export class ChatSession {
  readonly id = randomUUID()
  readonly kind = 'chat'
  onEnd: () => void = () => {}

  private readonly running = new Map<string, AbortController>()
  private readonly usage: ChatWsUsage = { promptTokens: 0, completionTokens: 0, costInr: 0, requests: 0 }
  private closed = false
  private lastFrame: number
  private readonly opened: number
  private readonly tick: ReturnType<typeof setInterval>
  private readonly now: () => number

  constructor(private readonly client: WsConn, private readonly ctx: ChatContext, private readonly deps: ChatSessionDeps) {
    this.now = deps.now ?? Date.now
    this.opened = this.lastFrame = this.now()
    client.onText = t => this.onText(t)
    client.onBinary = () => this.finish(4400, 'bad_request', 'binary frames are not used on chat')
    client.onClose = code => this.gone(code)
    this.tick = setInterval(() => {
      if (!this.running.size && this.now() - this.lastFrame > deps.limits.idleS * 1000) this.finish(4408, 'idle_timeout', 'no request in time')
    }, 1000)
    this.tick.unref?.()
  }

  shutdown(): void { this.finish(1001, 'going_away') }

  private send(e: ChatWsServerEvent): void { this.client.sendJson(e) }

  private onText(raw: string): void {
    this.lastFrame = this.now()
    let msg: Record<string, unknown>
    try { msg = JSON.parse(raw) } catch { return this.finish(4400, 'bad_request', 'message is not JSON') }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return this.finish(4400, 'bad_request', 'message is not an object')
    if (msg.type === 'close') return this.finish(1000, 'normal')
    if (msg.type === 'cancel') { if (typeof msg.id === 'string') this.running.get(msg.id)?.abort(); return }
    if (msg.type !== 'chat') return this.finish(4400, 'bad_request', 'unknown message type')
    const id = msg.id
    if (typeof id !== 'string' || !ID.test(id)) return this.finish(4400, 'bad_request', 'chat needs an id of 1..64 letters, digits and . _ : -')
    if (!msg.request || typeof msg.request !== 'object' || Array.isArray(msg.request)) return this.send({ type: 'error', id, error: 'request must be an object', status: 400, code: 'bad_request' })
    if (this.running.has(id)) return this.send({ type: 'error', id, error: 'a request with this id is running', status: 400, code: 'bad_request' })
    if (this.running.size >= this.deps.limits.concurrency) return this.send({ type: 'error', id, error: 'too many requests at once on this session', status: 429, code: 'busy' })
    this.start(id, msg.request as AiChatRequest)
  }

  private start(id: string, request: AiChatRequest): void {
    const req: AiChatRequest = { ...request }
    if (req.provider == null && req.model == null) { req.provider = this.ctx.provider; req.model = this.ctx.model }
    if (req.providers == null && this.ctx.providers) req.providers = this.ctx.providers
    if (this.ctx.metered) req.metered = true
    if (req.cacheNamespace == null && this.ctx.namespace) req.cacheNamespace = this.ctx.namespace
    let prepared: AiChatRequest
    try { prepared = this.deps.prepare(req) } catch (err) { return this.fail(id, err) }
    const ac = new AbortController()
    this.running.set(id, ac)
    this.deps.run(prepared, e => {
      if (this.closed || ac.signal.aborted) return
      if (e.type === 'text') this.send({ type: 'text', id, text: e.text })
      else if (e.type === 'tool_call') this.send({ type: 'tool_call', id, name: e.name })
    }, ac.signal).then(res => {
      this.usage.requests++
      this.usage.promptTokens += res.usage?.promptTokens ?? 0
      this.usage.completionTokens += res.usage?.completionTokens ?? 0
      this.usage.costInr = Math.round((this.usage.costInr + (res.usage?.costInr ?? 0)) * 1e4) / 1e4
      if (!this.closed) this.send({ type: 'done', id, response: res })
      if (this.ctx.budgetInr != null && this.usage.costInr >= this.ctx.budgetInr) this.finish(4402, 'budget_exhausted', 'the session reached its budget')
    }, err => {
      if (!this.closed) this.fail(id, ac.signal.aborted ? new CodedHttpError(499, 'cancelled', 'cancelled') : err)
    }).finally(() => {
      this.running.delete(id)
      this.lastFrame = this.now()
    })
  }

  private fail(id: string, err: unknown): void {
    this.send({
      type: 'error', id, error: err instanceof Error ? err.message : 'internal error', status: this.deps.status(err),
      ...(err instanceof CodedHttpError ? { code: err.code } : {}),
    })
  }

  private finish(code: number, reason: string, message?: string): void {
    if (this.closed) return
    for (const ac of this.running.values()) ac.abort()
    if (code !== 1000 && code !== 1001) this.send({ type: 'error', error: message ?? reason, status: code, code: reason })
    this.send({ type: 'closed', code, reason, usage: { ...this.usage } })
    this.closed = true
    this.client.close(code, reason)
    this.end(code)
  }

  private gone(code: number): void {
    if (this.closed) return
    this.closed = true
    for (const ac of this.running.values()) ac.abort()
    this.end(code)
  }

  private end(code: number): void {
    clearInterval(this.tick)
    this.deps.log({
      evt: 'ws_session', kind: 'chat', id: this.id, provider: this.ctx.provider, model: this.ctx.model, namespace: this.ctx.namespace,
      durationMs: this.now() - this.opened, framesIn: this.client.framesIn, framesOut: this.client.framesOut,
      requests: this.usage.requests, promptTokens: this.usage.promptTokens, completionTokens: this.usage.completionTokens,
      costInr: this.usage.costInr, closeCode: code,
    })
    this.onEnd()
  }
}

/** The open sessions of this replica: counted for the limit, closed on drain. */
export class SessionHub {
  private readonly sessions = new Set<{ shutdown(): void; onEnd: () => void }>()
  get size(): number { return this.sessions.size }
  add<S extends { shutdown(): void; onEnd: () => void }>(s: S): S {
    this.sessions.add(s)
    const prev = s.onEnd
    s.onEnd = () => { this.sessions.delete(s); prev() }
    return s
  }
  closeAll(): void { for (const s of [...this.sessions]) s.shutdown() }
}
