// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({ query: vi.fn(), startRun: vi.fn(), wait: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ startRun: (...a: unknown[]) => h.startRun(...a) }))
vi.mock('@controller/lib/outreach/workflows/webhooks', async orig => ({ ...(await orig<object>()), waitForAnswer: (...a: unknown[]) => h.wait(...a) }))

import { chatAnswer, handleChatPath, renderChatPage } from '@controller/lib/outreach/workflows/items/chat-trigger'
import { TRIGGER_EXECUTORS } from '@controller/lib/outreach/workflows/items/nodes/triggers'
import { NodeError } from '@controller/lib/outreach/workflows/items/errors'
import { fakeCtx } from './fake-ctx'

const WF = '8fa2cbaa-d821-4da7-b7f4-65f68abe8975'
const chat = (config: Record<string, unknown>) => ({ id: 'chat', type: 'core.chatTrigger', config: { public: true, mode: 'hostedChat', ...config } })
const graphWith = (node: unknown) => h.query.mockResolvedValue({ rows: [{ graph: { engine: 'items', nodes: [node], edges: [] } }] })
const url = `http://localhost/api/webhooks/outreach-workflows/chat/${WF}/chat`
const post = (body: unknown, headers: Record<string, string> = {}) => handleChatPath(new NextRequest(url, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } }), [WF, 'chat'])

beforeEach(() => {
  vi.clearAllMocks()
  graphWith(chat({}))
  h.startRun.mockResolvedValue({ run: { id: 'r1' } })
  h.wait.mockResolvedValue({ answer: { status: 'completed', outcome: null, respond: null, result: [{ output: 'Hello!' }] }, settled: true })
})

describe('Chat Trigger node', () => {
  it('outputs the message it was sent', async () => {
    const r = await TRIGGER_EXECUTORS['core.chatTrigger'].run(fakeCtx('core.chatTrigger', {}, [], { run: { context: { trigger: { data: { sessionId: 's1', action: 'sendMessage', chatInput: 'hi' } } } } as never }))
    expect(r).toEqual({ kind: 'output', outputs: [[{ json: { sessionId: 's1', action: 'sendMessage', chatInput: 'hi' } }]] })
  })
  it('asks for a message when run with none', async () => {
    await expect(TRIGGER_EXECUTORS['core.chatTrigger'].run(fakeCtx('core.chatTrigger', {}, []))).rejects.toThrow(NodeError)
  })
})

describe('public chat', () => {
  it('starts a run from the Chat Trigger with the message and answers with the first item', async () => {
    const res = await post({ action: 'sendMessage', sessionId: 's1', chatInput: 'hi there' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ output: 'Hello!' })
    expect(h.startRun).toHaveBeenCalledWith(expect.objectContaining({ workflowId: WF, startNodeId: 'chat', triggerData: { sessionId: 's1', action: 'sendMessage', chatInput: 'hi there' } }))
  })

  it('is closed unless the node is public, enabled and the workflow active', async () => {
    graphWith(chat({ public: false }))
    expect((await post({ chatInput: 'x' })).status).toBe(404)
    graphWith({ ...chat({}), disabled: true })
    expect((await post({ chatInput: 'x' })).status).toBe(404)
    h.query.mockResolvedValue({ rows: [] })
    expect((await post({ chatInput: 'x' })).status).toBe(404)
    expect((await handleChatPath(new NextRequest(url), ['not-a-uuid', 'chat'])).status).toBe(404)
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('rejects bad bodies before starting a run', async () => {
    expect((await post({ action: 'sendMessage' })).status).toBe(400)
    expect((await post({ action: 'deleteEverything', chatInput: 'x' })).status).toBe(400)
    expect((await post({ chatInput: 'x'.repeat(20_001) })).status).toBe(413)
    const bad = await handleChatPath(new NextRequest(url, { method: 'POST', body: '{nope' }), [WF, 'chat'])
    expect(bad.status).toBe(400)
    expect((await post({ action: 'loadPreviousSession', sessionId: 's1' })).status).toBe(200)
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('answers from a Respond to Webhook node in that mode, and 202 while the run is still going', async () => {
    graphWith(chat({ options: { responseMode: 'responseNode' } }))
    h.wait.mockResolvedValueOnce({ answer: { status: 'running', outcome: null, respond: { status: 201, headers: {}, body: { text: 'Later' } } }, settled: false })
    const r1 = await post({ chatInput: 'x' })
    expect(r1.status).toBe(201)
    expect(await r1.json()).toEqual({ text: 'Later' })
    graphWith(chat({}))
    h.wait.mockResolvedValueOnce({ answer: { status: 'running', outcome: null, respond: null }, settled: false })
    expect((await post({ chatInput: 'x' })).status).toBe(202)
    h.wait.mockResolvedValueOnce({ answer: { status: 'failed', outcome: null, respond: null }, settled: true })
    expect((await post({ chatInput: 'x' })).status).toBe(500)
  })

  it('applies the allowed origins', async () => {
    graphWith(chat({ options: { allowedOrigins: 'https://shop.test' } }))
    expect((await post({ chatInput: 'x' }, { origin: 'https://shop.test' })).headers.get('access-control-allow-origin')).toBe('https://shop.test')
    expect((await post({ chatInput: 'x' }, { origin: 'https://evil.test' })).headers.get('access-control-allow-origin')).toBeNull()
  })

  it('serves the hosted page with a nonce CSP, and none for embedded mode', async () => {
    graphWith(chat({ initialMessages: 'Hi\nAsk me', options: { title: 'Help <desk>', customCss: '</style><script>x</script>' } }))
    const res = await handleChatPath(new NextRequest(url), [WF, 'chat'])
    expect(res.status).toBe(200)
    const csp = res.headers.get('content-security-policy')!
    const nonce = /'nonce-([^']+)'/.exec(csp)![1]
    const html = await res.text()
    expect(html).toContain(`<script nonce="${nonce}">`)
    expect(html).toContain('Help &lt;desk&gt;')
    expect(html).not.toContain('</style><script>x')
    expect(html).toContain('"initial":["Hi","Ask me"]')
    graphWith(chat({ mode: 'webhook' }))
    expect((await handleChatPath(new NextRequest(url), [WF, 'chat'])).status).toBe(404)
  })

  it('keeps the page config out of reach of a closing script tag', () => {
    const html = renderChatPage(chat({ options: { inputPlaceholder: '</script><img src=x>' } }) as never, 'n')
    expect(html).not.toContain('</script><img')
    expect(chatAnswer([])).toEqual({})
  })
})
