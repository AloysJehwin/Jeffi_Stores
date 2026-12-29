import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Duplex } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import type { AiChatRequest, AiChatResponse, ChatWsServerEvent } from '../../sdk/types'
import { CodedHttpError } from '../src/errors'
import { ChatSession, SessionHub, type ChatContext, type ChatSessionDeps } from '../src/ws/chat'
import { accept, connect } from '../src/ws/handshake'

let gw: Server | null = null
const sockets = new Set<Duplex>()
afterEach(async () => {
  for (const s of sockets) s.destroy()
  sockets.clear()
  await new Promise<void>(r => (gw ? gw.close(() => r()) : r()))
  gw = null
})

const reply = (req: AiChatRequest, costInr = 0.5): AiChatResponse => ({
  content: `echo:${req.messages.at(-1)?.content}`, provider: 'anthropic', model: String(req.models?.anthropic ?? 'claude-haiku'),
  latencyMs: 1, fallbackUsed: false, usage: { promptTokens: 10, completionTokens: 4, costInr },
})

async function setup(ctx: ChatContext = {}, over: Partial<ChatSessionDeps> = {}) {
  const seen: AiChatRequest[] = []
  const logs: Record<string, unknown>[] = []
  const hub = new SessionHub()
  gw = createServer((_q, s) => s.writeHead(404).end())
  gw.on('upgrade', (req, socket, head) => {
    sockets.add(socket)
    const c = accept(req, socket, head, { maxMessage: 1 << 20 })
    if (!c) return
    hub.add(new ChatSession(c, ctx, {
      async run(r, emit, signal) {
        seen.push(r)
        if (r.messages[0]?.content === 'slow') {
          await new Promise((res, rej) => { const t = setTimeout(res, 5000); signal.addEventListener('abort', () => { clearTimeout(t); rej(new Error('aborted')) }) })
        }
        emit({ type: 'text', text: 'echo:' })
        emit({ type: 'tool_call', id: 't1', name: 'lookup' })
        return reply(r)
      },
      prepare: r => r,
      status: err => (err instanceof CodedHttpError ? err.status : 500),
      limits: { concurrency: 2, idleS: 60 },
      log: e => logs.push(e),
      ...over,
    }))
  })
  await new Promise<void>(r => gw!.listen(0, '127.0.0.1', r))
  const client = await connect(`ws://127.0.0.1:${(gw.address() as AddressInfo).port}/v1/ws/chat`, { maxMessage: 1 << 20 })
  const events: ChatWsServerEvent[] = []
  const waiters: { pred: (e: ChatWsServerEvent) => boolean; resolve: (e: ChatWsServerEvent) => void }[] = []
  client.onText = t => {
    const e = JSON.parse(t) as ChatWsServerEvent
    events.push(e)
    for (const w of [...waiters]) if (w.pred(e)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(e) }
  }
  const until = (pred: (e: ChatWsServerEvent) => boolean) => {
    const seenE = events.find(pred)
    if (seenE) return Promise.resolve(seenE)
    return new Promise<ChatWsServerEvent>((resolve, reject) => {
      waiters.push({ pred, resolve })
      setTimeout(() => reject(new Error(`timed out; got ${JSON.stringify(events)}`)), 3000)
    })
  }
  const closedCode = new Promise<number>(r => { client.onClose = code => r(code) })
  const chat = (id: string, content: string, extra: Partial<AiChatRequest> = {}) =>
    client.sendJson({ type: 'chat', id, request: { messages: [{ role: 'user', content }], ...extra } })
  return { client, events, until, closedCode, chat, seen, logs, hub }
}

describe('ChatSession', () => {
  it('streams text and tool calls, then done with the response', async () => {
    const s = await setup({ namespace: 'tenant-a' })
    s.chat('r1', 'hello')
    const done = await s.until(e => e.type === 'done')
    expect(s.events.filter(e => 'id' in e && e.id === 'r1').map(e => e.type)).toEqual(['text', 'tool_call', 'done'])
    expect(done).toMatchObject({ type: 'done', id: 'r1', response: { content: 'echo:hello' } })
    expect(s.seen[0].cacheNamespace).toBe('tenant-a')
  })

  it('applies the handshake choice to requests that name none, and marks them metered', async () => {
    const s = await setup({ provider: 'anthropic', model: 'claude-sonnet', providers: ['anthropic', 'razer'], metered: true })
    s.chat('a', 'x')
    s.chat('b', 'y', { provider: 'razer' })
    await s.until(e => e.type === 'done' && e.id === 'b')
    await s.until(e => e.type === 'done' && e.id === 'a')
    const a = s.seen.find(r => r.messages[0].content === 'x')!
    const b = s.seen.find(r => r.messages[0].content === 'y')!
    expect(a).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet', providers: ['anthropic', 'razer'], metered: true })
    expect(b.provider).toBe('razer')
    expect(b.model).toBeUndefined()
  })

  it('answers a refused choice with the coded error and keeps the session', async () => {
    const s = await setup({}, { prepare: r => { if (r.provider === 'nope') throw new CodedHttpError(409, 'provider nope is not active', 'provider_inactive'); return r } })
    s.chat('r1', 'x', { provider: 'nope' })
    expect(await s.until(e => e.type === 'error')).toEqual({ type: 'error', id: 'r1', error: 'provider nope is not active', status: 409, code: 'provider_inactive' })
    s.chat('r2', 'y')
    await s.until(e => e.type === 'done' && e.id === 'r2')
  })

  it('refuses more than the concurrency limit with 429 busy and duplicate ids with 400', async () => {
    const s = await setup()
    s.chat('a', 'slow')
    s.chat('a', 'slow')
    s.chat('b', 'slow')
    s.chat('c', 'slow')
    expect(await s.until(e => e.type === 'error' && e.id === 'a')).toMatchObject({ status: 400, code: 'bad_request' })
    expect(await s.until(e => e.type === 'error' && e.id === 'c')).toMatchObject({ status: 429, code: 'busy' })
  })

  it('cancels a running request with 499', async () => {
    const s = await setup()
    s.chat('a', 'slow')
    await new Promise(r => setTimeout(r, 50))
    s.client.sendJson({ type: 'cancel', id: 'a' })
    expect(await s.until(e => e.type === 'error' && e.id === 'a')).toMatchObject({ status: 499, code: 'cancelled' })
  })

  it('closes with 4402 once the budget is spent, with the summed usage', async () => {
    const s = await setup({ budgetInr: 0.9 })
    s.chat('a', 'x')
    await s.until(e => e.type === 'done' && e.id === 'a')
    s.chat('b', 'y')
    const closed = await s.until(e => e.type === 'closed')
    expect(closed).toMatchObject({ code: 4402, reason: 'budget_exhausted', usage: { requests: 2, promptTokens: 20, completionTokens: 8, costInr: 1 } })
    expect(await s.closedCode).toBe(4402)
  })

  it('closes with 4400 on a binary frame and on a malformed message', async () => {
    const a = await setup()
    a.client.sendBinary(Buffer.from([1]))
    expect(await a.closedCode).toBe(4400)
    for (const x of sockets) x.destroy()
    await new Promise<void>(r => gw!.close(() => r()))
    gw = null
    const b = await setup()
    b.client.sendText('not json')
    expect(await b.closedCode).toBe(4400)
  })

  it('closes cleanly on close, logging counts without content', async () => {
    const s = await setup({ namespace: 'tenant-a' })
    s.chat('a', 'secret words')
    await s.until(e => e.type === 'done')
    s.client.sendJson({ type: 'close' })
    expect(await s.closedCode).toBe(1000)
    expect(s.logs[0]).toMatchObject({ evt: 'ws_session', kind: 'chat', namespace: 'tenant-a', requests: 1, closeCode: 1000 })
    expect(JSON.stringify(s.logs)).not.toContain('secret')
    expect(s.hub.size).toBe(0)
  })

  it('closes every session with 1001 on drain', async () => {
    const s = await setup()
    expect(s.hub.size).toBe(1)
    s.hub.closeAll()
    expect(await s.closedCode).toBe(1001)
    expect(s.hub.size).toBe(0)
  })
})
