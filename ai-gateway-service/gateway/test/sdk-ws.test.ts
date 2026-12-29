import { describe, expect, it } from 'vitest'
import { loadConfig } from '../../sdk/config'
import { gatewayError } from '../../sdk/transport'
import { AiGatewayError } from '../../sdk/types'
import { ChatClient, LiveClient, wsUrl, type WsLike } from '../../sdk/ws'

const config = loadConfig({ gatewayUrl: 'https://ai.example.test', token: 'tok' })

class FakeWs implements WsLike {
  static last: FakeWs
  binaryType = 'blob'
  readyState = 0
  bufferedAmount = 0
  sent: unknown[] = []
  closedWith: number | null = null
  onopen: ((ev: unknown) => void) | null = null
  onmessage: ((ev: { data: unknown }) => void) | null = null
  onclose: ((ev: { code: number; reason: string }) => void) | null = null
  onerror: ((ev: unknown) => void) | null = null
  constructor(readonly url: string, readonly init?: unknown) { FakeWs.last = this }
  send(data: string | ArrayBufferLike | ArrayBufferView): void { this.sent.push(typeof data === 'string' ? JSON.parse(data) : data) }
  close(code?: number): void { this.closedWith = code ?? 1000 }
  // Test side
  open(): void { this.readyState = 1; this.onopen?.({}) }
  event(e: unknown): void { this.onmessage?.({ data: JSON.stringify(e) }) }
  binary(b: Uint8Array): void { this.onmessage?.({ data: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }) }
  drop(code: number, reason = ''): void { this.readyState = 3; this.onclose?.({ code, reason }) }
}

const usage = { provider: 'google', model: 'gemini-live-1', tokens: {}, audioSeconds: { in: 0, out: 0 }, units: [], costInr: 0.12 }

describe('wsUrl', () => {
  it('turns the gateway URL into ws(s) and puts the options in the query, never the token', () => {
    const u = new URL(wsUrl(config, '/v1/ws/live', { provider: 'google', model: 'gemini-live-1', providers: ['google'], metered: true, namespace: 'platform', budgetInr: 5 }))
    expect(u.protocol).toBe('wss:')
    expect(u.pathname).toBe('/v1/ws/live')
    expect(Object.fromEntries(u.searchParams)).toEqual({ provider: 'google', model: 'gemini-live-1', providers: 'google', metered: '1', namespace: 'platform', budgetInr: '5' })
    expect(u.toString()).not.toContain('tok')
    expect(wsUrl(loadConfig({ gatewayUrl: 'http://localhost:8080' }), '/v1/ws/chat')).toBe('ws://localhost:8080/v1/ws/chat')
  })
})

describe('LiveClient', () => {
  it('sends start with the bearer header, resolves on ready, relays audio and events', async () => {
    const opening = LiveClient.open(config, { instructions: 'hi', inputRate: 8000 }, { WebSocket: FakeWs, provider: 'google' })
    const ws = FakeWs.last
    expect(ws.init).toEqual({ headers: { Authorization: 'Bearer tok' } })
    expect(ws.binaryType).toBe('arraybuffer')
    ws.open()
    expect(ws.sent[0]).toEqual({ instructions: 'hi', inputRate: 8000, type: 'start' })
    ws.event({ type: 'ready', sessionId: 's', provider: 'google', model: 'gemini-live-1', inputRate: 8000, outputRate: 24000, maxSeconds: 1200, idleSeconds: 60 })
    const live = await opening
    expect(live.ready?.outputRate).toBe(24000)

    const audio: number[][] = []
    const events: string[] = []
    live.onAudio = pcm => audio.push([...pcm])
    live.onEvent = e => events.push(e.type)
    ws.binary(new Uint8Array([1, 2, 3, 4]))
    ws.event({ type: 'interrupted' })
    expect(audio).toEqual([[1, 2, 3, 4]])
    expect(events).toEqual(['interrupted'])

    live.sendAudio(new Uint8Array([9]))
    live.sendText('hello')
    live.sendToolResult('c1', 'lookup', { ok: true }, 'WHEN_IDLE')
    live.audioEnd()
    expect(ws.sent.slice(1)).toEqual([new Uint8Array([9]), { type: 'text', text: 'hello' }, { type: 'tool_result', id: 'c1', name: 'lookup', result: { ok: true }, scheduling: 'WHEN_IDLE' }, { type: 'audio_end' }])

    const done = live.close()
    expect(ws.sent.at(-1)).toEqual({ type: 'close' })
    ws.event({ type: 'closed', code: 1000, reason: 'normal', usage })
    ws.drop(1000)
    expect(await done).toEqual({ type: 'closed', code: 1000, reason: 'normal', usage })
  })

  it('rejects when the session closes before ready', async () => {
    const opening = LiveClient.open(config, {}, { WebSocket: FakeWs })
    const ws = FakeWs.last
    ws.open()
    ws.event({ type: 'error', code: 'provider_inactive', message: 'refused' })
    ws.drop(4409, 'provider_inactive')
    await expect(opening).rejects.toThrow(/4409/)
  })

  it('reports a dropped socket with the last usage', async () => {
    const opening = LiveClient.open(config, {}, { WebSocket: FakeWs })
    const ws = FakeWs.last
    ws.open()
    ws.event({ type: 'ready', sessionId: 's', provider: 'google', model: 'm', inputRate: 16000, outputRate: 24000, maxSeconds: 60, idleSeconds: 60 })
    const live = await opening
    ws.event({ type: 'usage', usage })
    ws.drop(1006)
    expect(await live.closed).toEqual({ type: 'closed', code: 1006, reason: 'dropped', usage })
  })
})

describe('ChatClient', () => {
  it('runs requests over one socket, streaming text to each', async () => {
    const opening = ChatClient.open(config, { WebSocket: FakeWs, model: 'claude-haiku' })
    const ws = FakeWs.last
    expect(new URL(ws.url).searchParams.get('model')).toBe('claude-haiku')
    ws.open()
    const chat = await opening
    const text: string[] = []
    const a = chat.chat({ messages: [{ role: 'user', content: 'a' }] }, { onText: t => text.push(t) })
    const b = chat.chat({ messages: [{ role: 'user', content: 'b' }] })
    expect(ws.sent.map(m => (m as { id: string }).id)).toEqual(['r1', 'r2'])
    ws.event({ type: 'text', id: 'r1', text: 'he' })
    ws.event({ type: 'error', id: 'r2', error: 'model unknown', status: 400, code: 'model_unknown' })
    ws.event({ type: 'done', id: 'r1', response: { content: 'hey', provider: 'anthropic', model: 'claude-haiku', latencyMs: 1, fallbackUsed: false } })
    expect((await a).content).toBe('hey')
    expect(text).toEqual(['he'])
    await expect(b).rejects.toThrow(/400 model_unknown/)
  })

  it('cancels through the signal and fails pending requests when the socket closes', async () => {
    const opening = ChatClient.open(config, { WebSocket: FakeWs })
    const ws = FakeWs.last
    ws.open()
    const chat = await opening
    const ac = new AbortController()
    const p = chat.chat({ messages: [{ role: 'user', content: 'x' }] }, { signal: ac.signal })
    ac.abort()
    expect(ws.sent.at(-1)).toEqual({ type: 'cancel', id: 'r1' })
    ws.drop(4408, 'idle_timeout')
    await expect(p).rejects.toThrow(/4408/)
    expect((await chat.closed).code).toBe(4408)
  })

  it('rejects open when the handshake is refused', async () => {
    const opening = ChatClient.open(config, { WebSocket: FakeWs })
    FakeWs.last.drop(1006)
    await expect(opening).rejects.toThrow(/1006/)
  })
})

describe('gatewayError', () => {
  it('carries the status and the refusal code', () => {
    const e = gatewayError(409, JSON.stringify({ error: 'provider x is not active', code: 'provider_inactive' }))
    expect(e).toBeInstanceOf(AiGatewayError)
    expect(e).toMatchObject({ status: 409, code: 'provider_inactive', provider: 'gateway' })
    expect(gatewayError(502, 'bad gateway').code).toBeUndefined()
  })
})
