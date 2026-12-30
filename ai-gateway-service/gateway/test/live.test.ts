import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Duplex } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import type { LiveServerEvent } from '../../sdk/types'
import {
  liveLanguage, liveModels, liveOrder, parseStart, readUpstream, setupMessage, toGoogleSchema, toolResponse, upstreamCloseCode, upstreamUrl,
} from '../src/live/google'
import { AUDIO_TOKENS_PER_SECOND, LiveMeter } from '../src/live/meter'
import { DEFAULT_LIVE_LIMITS, LiveSession, type LiveLimits } from '../src/live/session'
import { unitPrice } from '../src/pricing'
import { accept, connect } from '../src/ws/handshake'
import type { WsConn } from '../src/ws/conn'
import { startFakeLive, type FakeLive, type FakeLiveOptions } from './fake-live'

describe('Live API mapping', () => {
  it('reads the model list and order from env, default first', () => {
    expect(liveOrder(undefined)).toEqual(['google'])
    expect(liveModels('google', undefined)?.models[0]).toMatchObject({ id: 'gemini-4-live', default: true })
    expect(liveModels('google', 'gemini-4-live, gemini-live-1')?.models.map(m => m.id)).toEqual(['gemini-4-live', 'gemini-live-1'])
    expect(liveModels('azure', undefined)).toBeNull()
  })

  it('puts the key in the upstream URL', () => {
    expect(upstreamUrl('k-1', 'ws://127.0.0.1:9300/ws')).toBe('ws://127.0.0.1:9300/ws?key=k-1')
  })

  it('maps languages to the codes Live takes', () => {
    expect(liveLanguage('hi-IN')).toBe('hi')
    expect(liveLanguage('en')).toBe('en-IN')
    expect(liveLanguage('en-IN')).toBe('en-IN')
    expect(liveLanguage('')).toBeUndefined()
    expect(() => liveLanguage('not a language!')).toThrow(/language/)
  })

  it('validates start and caps maxSeconds', () => {
    expect(parseStart({}, 600)).toMatchObject({ inputRate: 16000, maxSeconds: 600, transcribe: true, tools: [] })
    expect(parseStart({ maxSeconds: 9999, inputRate: 8000 }, 600)).toMatchObject({ inputRate: 8000, maxSeconds: 600 })
    expect(() => parseStart({ inputRate: 4000 }, 600)).toThrow(/inputRate/)
    expect(() => parseStart({ tools: [{ name: '1bad' }] }, 600)).toThrow(/tool/)
    expect(() => parseStart({ voice: 'a b' }, 600)).toThrow(/voice/)
    expect(() => parseStart({ thinking: 'max' }, 600)).toThrow(/thinking/)
  })

  it('builds Google setup with voice, language, tools, VAD, transcription and resumption', () => {
    const o = parseStart({
      instructions: 'Be brief.', voice: 'Kore', language: 'ta-IN', thinking: 'low',
      tools: [{ name: 'lookup_order', description: 'Find an order', parameters: { type: 'object', properties: { id: { type: 'string' }, note: { type: ['string', 'null'] } }, required: ['id'] } }],
      vad: { silenceMs: 600, endSensitivity: 'low' },
    }, 1200)
    const { setup } = setupMessage('gemini-live-1', o, 'h1') as { setup: Record<string, any> }
    expect(setup.model).toBe('models/gemini-live-1')
    expect(setup.generationConfig).toEqual({
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } }, languageCode: 'ta' },
      thinkingConfig: { thinkingLevel: 'LOW' },
    })
    expect(setup.systemInstruction).toEqual({ parts: [{ text: 'Be brief.' }] })
    expect(setup.tools[0].functionDeclarations[0]).toMatchObject({ name: 'lookup_order', parameters: { type: 'OBJECT', required: ['id'] } })
    expect(setup.tools[0].functionDeclarations[0].parameters.properties.note).toMatchObject({ type: 'STRING', nullable: true })
    expect(setup.realtimeInputConfig).toEqual({ automaticActivityDetection: { endOfSpeechSensitivity: 'END_SENSITIVITY_LOW', silenceDurationMs: 600 } })
    expect(setup.sessionResumption).toEqual({ handle: 'h1' })
    expect(setup.contextWindowCompression).toEqual({ slidingWindow: {} })
    expect(setup.inputAudioTranscription).toEqual({})
  })

  it('lets the model talk on beside a tool that does not block it', () => {
    const o = parseStart({ tools: [{ name: 'save', behavior: 'NON_BLOCKING' }, { name: 'look', behavior: 'other' }] }, 600)
    const { setup } = setupMessage('gemini-4-live', o) as { setup: Record<string, any> }
    expect(setup.tools[0].functionDeclarations).toEqual([{ name: 'save', behavior: 'NON_BLOCKING' }, { name: 'look' }])
  })

  it('keeps the schema subset Google accepts', () => {
    expect(toGoogleSchema({ type: 'array', items: { type: 'integer' }, additionalProperties: false, $schema: 'x' })).toEqual({ type: 'ARRAY', items: { type: 'INTEGER' } })
  })

  it('wraps non-object tool results', () => {
    expect(toolResponse('c1', 'f', 'done', 'WHEN_IDLE')).toEqual({ toolResponse: { functionResponses: [{ id: 'c1', name: 'f', response: { result: 'done' }, scheduling: 'WHEN_IDLE' }] } })
    expect(toolResponse('c1', 'f', { ok: true }, 'bogus')).toEqual({ toolResponse: { functionResponses: [{ id: 'c1', name: 'f', response: { ok: true } }] } })
  })

  it('reads Google messages as events in order', () => {
    const pcm = Buffer.from([1, 2, 3, 4])
    expect(readUpstream({
      serverContent: {
        interrupted: true, inputTranscription: { text: 'hi' }, outputTranscription: { text: 'hello' }, turnComplete: true,
        modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: pcm.toString('base64') } }, { text: 'ignored' }] },
      },
    })).toEqual([
      { kind: 'interrupted' }, { kind: 'transcript', role: 'user', text: 'hi' }, { kind: 'audio', pcm },
      { kind: 'transcript', role: 'assistant', text: 'hello' }, { kind: 'turn_complete' },
    ])
    expect(readUpstream({ toolCall: { functionCalls: [{ id: 'a', name: 'f', args: { x: 1 } }] }, goAway: { timeLeft: '2.5s' } })).toEqual([
      { kind: 'tool_call', calls: [{ id: 'a', name: 'f', args: { x: 1 } }] }, { kind: 'go_away', timeLeftMs: 2500 },
    ])
    expect(readUpstream({ sessionResumptionUpdate: { newHandle: 'h', resumable: false } })).toEqual([])
  })

  it('maps Google close codes', () => {
    expect(upstreamCloseCode(1008, 'model not found')).toEqual({ code: 4409, name: 'provider_inactive' })
    expect(upstreamCloseCode(1007, '')).toEqual({ code: 4409, name: 'provider_inactive' })
    expect(upstreamCloseCode(1008, 'inactivity timeout')).toEqual({ code: 4502, name: 'upstream_error' })
    expect(upstreamCloseCode(1011, 'RESOURCE_EXHAUSTED: quota')).toEqual({ code: 4429, name: 'upstream_rate_limited' })
    expect(upstreamCloseCode(1011, 'internal')).toEqual({ code: 4502, name: 'upstream_error' })
  })
})

describe('LiveMeter', () => {
  it('splits tokens by modality, cached input at the cache weight, output audio on its own row', () => {
    const m = new LiveMeter('google', 'gemini-live-1', 16000, 24000)
    m.add({
      promptTokenCount: 1600, cachedContentTokenCount: 100, responseTokenCount: 1550, thoughtsTokenCount: 50, toolUsePromptTokenCount: 10,
      promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 1500 }, { modality: 'TEXT', tokenCount: 100 }],
      cacheTokensDetails: [{ modality: 'TEXT', tokenCount: 100 }],
      responseTokensDetails: [{ modality: 'AUDIO', tokenCount: 1500 }, { modality: 'TEXT', tokenCount: 50 }],
    })
    const u = m.usage()
    expect(u.tokens).toEqual({ textIn: 10, audioIn: 1500, cachedIn: 100, textOut: 50, audioOut: 1500, thoughts: 50 })
    const w = unitPrice('google', 'gemini-live-1', 'token_1k_cache_read') / unitPrice('google', 'gemini-live-1', 'token_1k_in')
    expect(u.units[0]).toMatchObject({ capability: 'text', type: 'token_1k_in' })
    expect(u.units[0].qty).toBeCloseTo((10 + 100 * w) / 1000, 6)
    expect(u.units.slice(1)).toEqual([
      { capability: 'text', type: 'token_1k_out', qty: 0.1 },
      { capability: 'audio', type: 'audio_minute', qty: 1 },
      { capability: 'audio', type: 'audio_minute', qty: 1, model: 'gemini-live-1:output' },
    ])
    expect(u.costInr).toBeGreaterThan(0)
    // Google's per-minute list: $0.018 out, $0.005 in.
    expect(unitPrice('google', 'gemini-live-1:output', 'audio_minute') / unitPrice('google', 'gemini-live-1', 'audio_minute')).toBeCloseTo(3.6, 2)
  })

  it('sums per message', () => {
    const m = new LiveMeter('google', 'gemini-live-1', 16000, 24000)
    for (let i = 0; i < 3; i++) m.add({ promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 25 }], responseTokensDetails: [{ modality: 'AUDIO', tokenCount: 25 }] })
    expect(m.usage().tokens).toMatchObject({ audioIn: 75, audioOut: 75 })
  })

  it('splits totals without a breakdown against the audio it relayed', () => {
    const m = new LiveMeter('google', 'gemini-live-1', 16000, 24000)
    m.audioInBytes(16000 * 2 * 2) // 2 s in
    m.audioOutBytes(24000 * 2) // 1 s out
    m.add({ promptTokenCount: 60, responseTokenCount: 30 })
    const u = m.usage()
    expect(u.audioSeconds).toEqual({ in: 2, out: 1 })
    expect(u.tokens).toMatchObject({ audioIn: 2 * AUDIO_TOKENS_PER_SECOND, textIn: 10, audioOut: AUDIO_TOKENS_PER_SECOND, textOut: 5 })
  })
})

// ── A session end to end: client → test gateway (LiveSession) → fake Google ──

let gw: Server | null = null
let fake: FakeLive | null = null
const sockets = new Set<Duplex>()
const logs: Record<string, unknown>[] = []

afterEach(async () => {
  for (const s of sockets) s.destroy()
  sockets.clear()
  logs.length = 0
  await new Promise<void>(r => (gw ? gw.close(() => r()) : r()))
  gw = null
  await fake?.close()
  fake = null
})

async function setup(opts: { fake?: FakeLiveOptions; limits?: Partial<LiveLimits>; budgetInr?: number; maxBuffer?: number } = {}) {
  fake = await startFakeLive(opts.fake)
  const upstream = fake.url
  gw = createServer((_q, s) => s.writeHead(404).end())
  gw.on('upgrade', (req, socket, head) => {
    sockets.add(socket)
    const c = accept(req, socket, head, { maxMessage: 1 << 20, maxBuffer: opts.maxBuffer })
    if (!c) return
    new LiveSession(c, { provider: 'google', model: 'gemini-live-1', namespace: 'platform', budgetInr: opts.budgetInr }, {
      dial: () => connect(upstreamUrl('test-key', upstream), { maxMessage: 16 << 20, timeoutMs: 2000 }),
      limits: { ...DEFAULT_LIVE_LIMITS, ...opts.limits },
      log: e => logs.push(e),
    })
  })
  await new Promise<void>(r => gw!.listen(0, '127.0.0.1', r))
  const client = await connect(`ws://127.0.0.1:${(gw.address() as AddressInfo).port}/v1/ws/live`, { maxMessage: 1 << 20 })
  const events: LiveServerEvent[] = []
  const audio: Buffer[] = []
  const waiters: { pred: (e: LiveServerEvent) => boolean; resolve: (e: LiveServerEvent) => void }[] = []
  client.onText = t => {
    const e = JSON.parse(t) as LiveServerEvent
    events.push(e)
    for (const w of [...waiters]) if (w.pred(e)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(e) }
  }
  client.onBinary = b => audio.push(b)
  const until = <T extends LiveServerEvent['type']>(type: T, timeoutMs = 3000) => {
    const seen = events.find(e => e.type === type)
    if (seen) return Promise.resolve(seen as Extract<LiveServerEvent, { type: T }>)
    return new Promise<Extract<LiveServerEvent, { type: T }>>((resolve, reject) => {
      waiters.push({ pred: e => e.type === type, resolve: e => resolve(e as Extract<LiveServerEvent, { type: T }>) })
      setTimeout(() => reject(new Error(`no ${type} event; got ${events.map(e => e.type).join(',')}`)), timeoutMs)
    })
  }
  const closedCode = new Promise<number>(r => { client.onClose = code => r(code) })
  return { client, events, audio, until, closedCode, fake: fake! }
}

const start = (c: WsConn, extra: Record<string, unknown> = {}) => c.sendJson({ type: 'start', instructions: 'Speak Hindi.', language: 'hi-IN', voice: 'Kore', inputRate: 8000, ...extra })

describe('LiveSession', () => {
  it('sets up Google, relays audio both ways, meters it and logs no content', async () => {
    const s = await setup()
    start(s.client)
    const ready = await s.until('ready')
    expect(ready).toMatchObject({ provider: 'google', model: 'gemini-live-1', inputRate: 8000, outputRate: 24000 })
    const setupMsg = await s.fake.waitFor(m => !!m.setup)
    expect(setupMsg.setup).toMatchObject({ model: 'models/gemini-live-1', systemInstruction: { parts: [{ text: 'Speak Hindi.' }] } })
    expect(setupMsg.setup.generationConfig.speechConfig.languageCode).toBe('hi')

    const pcm = Buffer.alloc(320, 7)
    s.client.sendBinary(pcm)
    const sent = await s.fake.waitFor(m => !!m.realtimeInput?.audio)
    expect(sent.realtimeInput.audio.mimeType).toBe('audio/pcm;rate=8000')
    expect(Buffer.from(sent.realtimeInput.audio.data, 'base64')).toEqual(pcm)
    const usage = await s.until('usage')
    expect(usage.usage.tokens).toMatchObject({ audioIn: 25, textIn: 5, audioOut: 20 })
    expect(s.audio[0]).toEqual(pcm)

    s.client.sendJson({ type: 'text', text: 'नमस्ते' })
    expect(await s.until('transcript')).toEqual({ type: 'transcript', role: 'assistant', text: 'ok' })
    await s.until('turn_complete')

    s.client.sendJson({ type: 'close' })
    const closed = await s.until('closed')
    expect(closed).toMatchObject({ code: 1000, reason: 'normal' })
    expect(closed.usage.costInr).toBeGreaterThan(0)
    expect(await s.closedCode).toBe(1000)
    const log = logs.find(l => l.evt === 'ws_session')!
    expect(log).toMatchObject({ kind: 'live', provider: 'google', model: 'gemini-live-1', namespace: 'platform', closeCode: 1000 })
    expect(JSON.stringify(log)).not.toMatch(/Speak Hindi|नमस्ते|test-key/)
  })

  it('queues input sent before Google is ready', async () => {
    const s = await setup()
    start(s.client)
    s.client.sendJson({ type: 'text', text: 'early' })
    await s.until('ready')
    expect((await s.fake.waitFor(m => m.realtimeInput?.text === 'early')).realtimeInput.text).toBe('early')
  })

  it('relays tool calls, cancellations and interruptions, and sends tool results back', async () => {
    const s = await setup()
    start(s.client, { tools: [{ name: 'lookup_order', parameters: { type: 'object', properties: {} } }] })
    await s.until('ready')
    s.fake.send({ toolCall: { functionCalls: [{ id: 'c1', name: 'lookup_order', args: { id: '42' } }] } })
    expect(await s.until('tool_call')).toEqual({ type: 'tool_call', calls: [{ id: 'c1', name: 'lookup_order', args: { id: '42' } }] })
    s.client.sendJson({ type: 'tool_result', id: 'c1', name: 'lookup_order', result: { status: 'shipped' } })
    const resp = await s.fake.waitFor(m => !!m.toolResponse)
    expect(resp.toolResponse.functionResponses[0]).toEqual({ id: 'c1', name: 'lookup_order', response: { status: 'shipped' } })
    s.fake.send({ toolCallCancellation: { ids: ['c1'] } })
    expect(await s.until('tool_cancel')).toEqual({ type: 'tool_cancel', ids: ['c1'] })
    s.fake.send({ serverContent: { interrupted: true } })
    await s.until('interrupted')
  })

  it('reads Google messages sent as binary frames', async () => {
    const s = await setup({ fake: { binary: true } })
    start(s.client)
    await s.until('ready')
  })

  it('resumes with the latest handle when Google drops the session', async () => {
    const s = await setup()
    start(s.client)
    await s.until('ready')
    await s.fake.waitFor((m, i) => i === 0 && !!m.setup)
    s.fake.drop(1011, 'internal')
    await s.until('resumed')
    const again = await s.fake.waitFor((m, i) => i === 1 && !!m.setup)
    expect(again.setup.sessionResumption).toEqual({ handle: 'handle-0' })
    s.client.sendBinary(Buffer.alloc(32))
    await s.fake.waitFor((m, i) => i === 1 && !!m.realtimeInput?.audio)
  })

  it('moves to a new connection after goAway at the turn end', async () => {
    const s = await setup()
    start(s.client)
    await s.until('ready')
    s.fake.send({ goAway: { timeLeft: '30s' } })
    s.fake.send({ serverContent: { turnComplete: true } })
    await s.until('resumed')
    expect(s.fake.connections).toBe(2)
  })

  it('closes with 4409 when Google refuses the model', async () => {
    const s = await setup()
    start(s.client)
    await s.until('ready')
    s.fake.drop(1008, 'model not found')
    const err = await s.until('error')
    expect(err).toMatchObject({ code: 'provider_inactive' })
    expect(await s.closedCode).toBe(4409)
  })

  it('closes with 4409 when Google refuses the handshake, 4429 on its rate limit', async () => {
    const a = await setup({ fake: { refuseStatus: 403 } })
    start(a.client)
    expect(await a.closedCode).toBe(4409)
    for (const x of sockets) x.destroy()
    await new Promise<void>(r => gw!.close(() => r()))
    gw = null
    await fake!.close()
    const b = await setup({ fake: { refuseStatus: 429 } })
    start(b.client)
    expect(await b.closedCode).toBe(4429)
  })

  it('closes with 4502 when Google never finishes the setup', async () => {
    const s = await setup({ fake: { silent: true }, limits: { setupTimeoutMs: 200 } })
    start(s.client)
    expect(await s.closedCode).toBe(4502)
  })

  it('closes with 4402 once the budget is spent', async () => {
    const s = await setup({ budgetInr: 0.000001 })
    start(s.client)
    await s.until('ready')
    s.client.sendBinary(Buffer.alloc(320))
    const err = await s.until('error')
    expect(err).toMatchObject({ code: 'budget_exhausted' })
    expect(await s.closedCode).toBe(4402)
  })

  it('closes with 4408 without a start in time', async () => {
    const s = await setup({ limits: { startTimeoutMs: 100 } })
    expect(await s.closedCode).toBe(4408)
    expect(s.fake.connections).toBe(0)
  })

  it('closes with 4400 on audio before start and on a bad start', async () => {
    const a = await setup()
    a.client.sendBinary(Buffer.alloc(10))
    expect(await a.closedCode).toBe(4400)
    for (const x of sockets) x.destroy()
    await new Promise<void>(r => gw!.close(() => r()))
    gw = null
    await fake!.close()
    const b = await setup()
    start(b.client, { inputRate: 1 })
    expect((await b.until('error')).message).toMatch(/inputRate/)
    expect(await b.closedCode).toBe(4400)
  })
})
