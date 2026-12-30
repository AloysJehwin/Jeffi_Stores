// One /v1/ws/live session: the client's socket proxied to Google's Live API, with metering, limits, backpressure and
// resumption when Google moves the session. Logs never carry text, audio or tool arguments.

import { randomUUID } from 'node:crypto'
import type { LiveServerEvent, LiveUsage } from '../../../sdk/types'
import type { WsConn } from '../ws/conn'
import { HandshakeError } from '../ws/handshake'
import {
  LIVE_OUTPUT_RATE, audioInput, audioStreamEnd, parseStart, readUpstream, setupMessage, textInput, toolResponse,
  upstreamCloseCode, type StartOptions,
} from './google'
import { LiveMeter } from './meter'

export interface LiveLimits {
  startTimeoutMs: number
  /** No client frame for this long closes with 4408. */
  idleS: number
  /** The cap on the client's `maxSeconds`. */
  maxSeconds: number
  /** Past this many bytes queued on one side, the other side stops being read until it drains. */
  highWater: number
  /** Reconnects after Google drops the session unexpectedly. */
  maxResumes: number
  /** Nothing sent to Google for this long: an audioStreamEnd keeps the session open. */
  keepAliveMs: number
  setupTimeoutMs: number
  /** Client input held while Google (re)connects; the oldest audio goes first past it. */
  maxPendingBytes: number
}

export const DEFAULT_LIVE_LIMITS: LiveLimits = {
  startTimeoutMs: 10_000, idleS: 60, maxSeconds: 1200, highWater: 1 << 20, maxResumes: 3, keepAliveMs: 30_000,
  setupTimeoutMs: 15_000, maxPendingBytes: 512 * 1024,
}

export interface LiveContext { provider: string; model: string; namespace?: string; budgetInr?: number }

export interface LiveSessionDeps {
  /** Opens Google's socket (the URL and key live in the caller). */
  dial(): Promise<WsConn>
  limits: LiveLimits
  log(entry: Record<string, unknown>): void
  now?: () => number
}

type Pending = { audio: Buffer } | { json: Record<string, unknown> }
type State = 'start' | 'connecting' | 'live' | 'resuming' | 'closed'

const TEXT_MAX = 10_000

export class LiveSession {
  readonly id = randomUUID()
  readonly kind = 'live'
  /** Called once when the session is over. */
  onEnd: () => void = () => {}

  private state: State = 'start'
  private up: WsConn | null = null
  private opts: StartOptions | null = null
  private meter: LiveMeter
  private handle: string | undefined
  private resumes = 0
  private moves = 0
  private moveSoon = false
  private pending: Pending[] = []
  private pendingBytes = 0
  private readonly timers = new Set<ReturnType<typeof setTimeout>>()
  private setupTimer: ReturnType<typeof setTimeout> | null = null
  private readonly opened: number
  private started = 0
  private lastClient: number
  private lastUp: number
  private readonly now: () => number

  constructor(private readonly client: WsConn, private readonly ctx: LiveContext, private readonly deps: LiveSessionDeps) {
    this.now = deps.now ?? Date.now
    this.opened = this.lastClient = this.lastUp = this.now()
    this.meter = new LiveMeter(ctx.provider, ctx.model, 16_000, LIVE_OUTPUT_RATE)
    client.onText = t => this.fromClientText(t)
    client.onBinary = b => this.fromClientAudio(b)
    client.onClose = code => this.clientGone(code)
    client.onDrain = () => this.up?.resume()
    this.after(deps.limits.startTimeoutMs, () => { if (this.state === 'start') this.finish(4408, 'start_timeout', 'no start message in time') })
    const tick = setInterval(() => this.tick(), 1000)
    tick.unref?.()
    this.timers.add(tick)
  }

  /** The gateway is shutting down: the session ends with 1001. */
  shutdown(): void { this.finish(1001, 'going_away') }

  private after(ms: number, fn: () => void): ReturnType<typeof setTimeout> {
    const t = setTimeout(() => { this.timers.delete(t); fn() }, ms)
    t.unref?.()
    this.timers.add(t)
    return t
  }

  // ── Client → Google ──
  private fromClientText(raw: string): void {
    this.lastClient = this.now()
    let msg: Record<string, unknown>
    try { msg = JSON.parse(raw) } catch { return this.finish(4400, 'bad_request', 'message is not JSON') }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return this.finish(4400, 'bad_request', 'message is not an object')
    if (msg.type === 'start') {
      if (this.state !== 'start') return this.finish(4400, 'bad_request', 'start was already sent')
      try { this.opts = parseStart(msg, this.deps.limits.maxSeconds) } catch (err) { return this.finish(4400, 'bad_request', (err as Error).message) }
      this.meter = new LiveMeter(this.ctx.provider, this.ctx.model, this.opts.inputRate, LIVE_OUTPUT_RATE)
      void this.open(false)
      return
    }
    if (msg.type === 'close') return this.finish(1000, 'normal')
    if (this.state === 'start') return this.finish(4400, 'bad_request', 'send start first')
    if (msg.type === 'text') {
      if (typeof msg.text !== 'string' || !msg.text || msg.text.length > TEXT_MAX) return this.finish(4400, 'bad_request', `text must be 1..${TEXT_MAX} characters`)
      return this.toUp({ json: textInput(msg.text) })
    }
    if (msg.type === 'tool_result') {
      if (typeof msg.id !== 'string' || typeof msg.name !== 'string') return this.finish(4400, 'bad_request', 'tool_result needs id and name')
      return this.toUp({ json: toolResponse(msg.id, msg.name, msg.result, typeof msg.scheduling === 'string' ? msg.scheduling : undefined) })
    }
    if (msg.type === 'audio_end') return this.toUp({ json: audioStreamEnd() })
    this.finish(4400, 'bad_request', 'unknown message type')
  }

  private fromClientAudio(pcm: Buffer): void {
    this.lastClient = this.now()
    if (this.state === 'start') return this.finish(4400, 'bad_request', 'send start before audio')
    if (pcm.length) this.toUp({ audio: pcm })
  }

  private toUp(p: Pending): void {
    if (this.state === 'closed') return
    if (this.state !== 'live' || !this.up) {
      this.pending.push(p)
      this.pendingBytes += 'audio' in p ? p.audio.length : 256
      // Keep the newest audio (and every control message) within the cap.
      while (this.pendingBytes > this.deps.limits.maxPendingBytes) {
        const i = this.pending.findIndex(x => 'audio' in x)
        if (i < 0) break
        this.pendingBytes -= (this.pending[i] as { audio: Buffer }).audio.length
        this.pending.splice(i, 1)
      }
      return
    }
    this.send(this.up, p)
  }

  private send(up: WsConn, p: Pending): void {
    if ('audio' in p) {
      this.meter.audioInBytes(p.audio.length)
      up.sendJson(audioInput(p.audio, this.opts!.inputRate))
    } else up.sendJson(p.json)
    this.lastUp = this.now()
    if (up.buffered() > this.deps.limits.highWater) this.client.pause()
  }

  // ── Google ──
  private async open(resume: boolean): Promise<void> {
    this.state = resume ? 'resuming' : 'connecting'
    let up: WsConn
    try {
      up = await this.deps.dial()
    } catch (err) {
      if (err instanceof HandshakeError) {
        const s = err.status
        if (s === 429) return this.finish(4429, 'upstream_rate_limited', 'the provider is rate limiting')
        if (s === 400 || s === 401 || s === 403 || s === 404) return this.finish(4409, 'provider_inactive', `the provider refused the session (HTTP ${s})`)
      }
      return this.finish(4502, 'upstream_error', resume ? 'could not resume the session' : 'could not reach the provider')
    }
    if ((this.state as State) === 'closed') { up.close(1000); return }
    this.up = up
    up.onText = t => this.fromUp(up, t)
    up.onBinary = b => this.fromUp(up, b.toString('utf8'))
    up.onClose = (code, reason) => this.upClosed(up, code, reason)
    up.onDrain = () => this.client.resume()
    up.sendJson(setupMessage(this.ctx.model, this.opts!, resume ? this.handle : undefined))
    this.lastUp = this.now()
    this.setupTimer = this.after(this.deps.limits.setupTimeoutMs, () => {
      if (this.up === up && this.state !== 'live') this.finish(4502, 'upstream_error', 'the provider did not finish the setup')
    })
  }

  private fromUp(up: WsConn, raw: string): void {
    if (up !== this.up || this.state === 'closed') return
    let msg: Record<string, unknown>
    try { msg = JSON.parse(raw) } catch { return }
    for (const e of readUpstream(msg)) {
      if ((this.state as State) === 'closed') return
      switch (e.kind) {
        case 'setup_complete': this.ready(up); break
        case 'audio':
          this.meter.audioOutBytes(e.pcm.length)
          this.client.sendBinary(e.pcm)
          if (this.client.buffered() > this.deps.limits.highWater) up.pause()
          break
        case 'transcript': this.emit({ type: 'transcript', role: e.role, text: e.text }); break
        case 'tool_call': this.emit({ type: 'tool_call', calls: e.calls }); break
        case 'tool_cancel': this.emit({ type: 'tool_cancel', ids: e.ids }); break
        case 'interrupted': this.emit({ type: 'interrupted' }); break
        case 'turn_complete':
          this.emit({ type: 'turn_complete' })
          if (this.moveSoon) this.move()
          break
        case 'resumption': this.handle = e.handle; break
        case 'go_away':
          // Move between turns; at the latest just before Google's deadline.
          this.moveSoon = true
          this.after(Math.max(0, e.timeLeftMs - 1500), () => { if (this.moveSoon && this.up === up) this.move() })
          break
        case 'usage': {
          this.meter.add(e.usage)
          const usage = this.meter.usage()
          this.emit({ type: 'usage', usage })
          if (this.ctx.budgetInr != null && usage.costInr >= this.ctx.budgetInr) return this.finish(4402, 'budget_exhausted', 'the session reached its budget')
          break
        }
      }
    }
  }

  private ready(up: WsConn): void {
    if (this.setupTimer) { clearTimeout(this.setupTimer); this.timers.delete(this.setupTimer); this.setupTimer = null }
    const resumed = this.state === 'resuming'
    this.state = 'live'
    if (resumed) this.emit({ type: 'resumed' })
    else {
      this.started = this.now()
      this.emit({
        type: 'ready', sessionId: this.id, provider: this.ctx.provider, model: this.ctx.model, inputRate: this.opts!.inputRate,
        outputRate: LIVE_OUTPUT_RATE, maxSeconds: this.opts!.maxSeconds, idleSeconds: this.deps.limits.idleS,
      })
    }
    const queued = this.pending
    this.pending = []
    this.pendingBytes = 0
    for (const p of queued) this.send(up, p)
  }

  /** Google asked to move: reconnect with the latest handle. */
  private move(): void {
    const old = this.up
    this.moveSoon = false
    if (!old || this.state !== 'live') return
    if (!this.handle) return // nothing to resume with: the session ends when Google closes
    this.moves++
    this.up = null
    old.close(1000)
    void this.open(true)
  }

  private upClosed(up: WsConn, code: number, reason: string): void {
    if (up !== this.up || this.state === 'closed') return
    this.up = null
    const mapped = upstreamCloseCode(code, reason)
    if (this.state === 'live' && mapped.code === 4502 && this.handle && this.resumes < this.deps.limits.maxResumes) {
      this.resumes++
      void this.open(true)
      return
    }
    this.finish(mapped.code, mapped.name, `the provider closed the session (${code}${reason ? `: ${reason.slice(0, 120)}` : ''})`)
  }

  private tick(): void {
    if (this.state === 'closed') return
    const now = this.now()
    if (now - this.lastClient > this.deps.limits.idleS * 1000) return this.finish(4408, 'idle_timeout', 'no frame from the client in time')
    if (this.started && this.opts && now - this.started >= this.opts.maxSeconds * 1000) return this.finish(4504, 'session_time_limit', 'the session reached maxSeconds')
    if (this.state === 'live' && this.up && now - this.lastUp > this.deps.limits.keepAliveMs) this.send(this.up, { json: audioStreamEnd() })
  }

  private emit(e: LiveServerEvent): void { this.client.sendJson(e) }

  usage(): LiveUsage { return this.meter.usage() }

  /** Ends the session: `error` (unless normal), `closed` with the final usage, then the close code. */
  private finish(code: number, reason: string, message?: string): void {
    if (this.state === 'closed') return
    this.state = 'closed'
    const usage = this.meter.usage()
    if (code !== 1000 && code !== 1001) this.emit({ type: 'error', code: reason, message: message ?? reason })
    this.emit({ type: 'closed', code, reason, usage })
    this.client.close(code, reason)
    this.end(code, usage)
  }

  private clientGone(code: number): void {
    if (this.state === 'closed') return
    this.state = 'closed'
    this.end(code, this.meter.usage())
  }

  private end(code: number, usage: LiveUsage): void {
    for (const t of this.timers) clearTimeout(t)
    this.timers.clear()
    this.up?.close(1000)
    this.up = null
    this.pending = []
    this.deps.log({
      evt: 'ws_session', kind: 'live', id: this.id, provider: this.ctx.provider, model: this.ctx.model, namespace: this.ctx.namespace,
      durationMs: this.now() - this.opened, framesIn: this.client.framesIn, framesOut: this.client.framesOut,
      bytesIn: this.client.bytesIn, bytesOut: this.client.bytesOut, audioSeconds: usage.audioSeconds, tokens: usage.tokens,
      costInr: usage.costInr, resumes: this.resumes, moves: this.moves, closeCode: code,
    })
    this.onEnd()
  }
}
