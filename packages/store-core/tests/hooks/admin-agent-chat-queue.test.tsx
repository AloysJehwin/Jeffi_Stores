import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@/lib/client/agent-events', () => ({ announceAgentChange: vi.fn() }))

import { useAdminAgentChat } from '@/hooks/useAdminAgentChat'

// One SSE answer per /chat call, fed by the test; aborting fails the pending read as a real stream would.
interface Answer { message: string; send: (event: string, data: unknown) => void; end: () => void }
let answers: Answer[] = []

function answer(message: string, signal: AbortSignal) {
  const enc = new TextEncoder()
  const chunks: (Uint8Array | null)[] = []
  let waiting: { resolve: (r: any) => void; reject: (e: unknown) => void } | null = null
  const aborted = () => new DOMException('Aborted', 'AbortError')
  const push = (v: Uint8Array | null) => {
    if (!waiting) return void chunks.push(v)
    const w = waiting
    waiting = null
    w.resolve(v ? { done: false, value: v } : { done: true, value: undefined })
  }
  signal.addEventListener('abort', () => {
    const w = waiting
    waiting = null
    w?.reject(aborted())
  })
  const reader = {
    read: () => {
      if (signal.aborted) return Promise.reject(aborted())
      if (chunks.length) {
        const v = chunks.shift()!
        return Promise.resolve(v ? { done: false, value: v } : { done: true, value: undefined })
      }
      return new Promise((resolve, reject) => (waiting = { resolve, reject }))
    },
  }
  answers.push({ message, send: (event, data) => push(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)), end: () => push(null) })
  return { ok: true, status: 200, headers: { get: () => 'text/event-stream' }, body: { getReader: () => reader } }
}

beforeEach(() => {
  answers = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) =>
    String(url).endsWith('/chat') ? answer(JSON.parse(init.body).message, init.signal) : { ok: true, status: 200, json: async () => ({ items: [] }) }
  ))
})

afterAll(() => vi.unstubAllGlobals())

async function streaming() {
  const hook = renderHook(() => useAdminAgentChat())
  act(() => void hook.result.current.sendMessage('first question'))
  await waitFor(() => expect(answers).toHaveLength(1))
  return hook
}

describe('useAdminAgentChat queue', () => {
  it('queues a message sent while a turn streams and sends it when the turn ends', async () => {
    const { result } = await streaming()
    await act(() => result.current.sendMessage('and the M12 too'))
    expect(result.current.queued.map(q => q.text)).toEqual(['and the M12 too'])
    expect(answers).toHaveLength(1)
    act(() => {
      answers[0].send('done', { message: 'Here it is', conversationId: 'c1' })
      answers[0].end()
    })
    await waitFor(() => expect(answers).toHaveLength(2))
    expect(answers[1].message).toBe('and the M12 too')
    expect(result.current.queued).toEqual([])
  })

  it('send now stops the streaming turn and sends the queue at once', async () => {
    const { result } = await streaming()
    await act(() => result.current.sendMessage('actually, check M16'))
    act(() => result.current.sendNow())
    await waitFor(() => expect(answers).toHaveLength(2))
    expect(answers[1].message).toBe('actually, check M16')
    await waitFor(() => expect(result.current.turns[1].content).toContain('_(stopped)_'))
  })

  it('Stop holds the queue; the next send takes it along', async () => {
    const { result } = await streaming()
    await act(() => result.current.sendMessage('second'))
    act(() => result.current.stop())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(answers).toHaveLength(1)
    expect(result.current.queued.map(q => q.text)).toEqual(['second'])
    act(() => void result.current.sendMessage('third'))
    await waitFor(() => expect(answers).toHaveLength(2))
    expect(answers[1].message).toBe('second\n\nthird')
  })

  it('edit puts a queued message back in the box; remove drops it', async () => {
    const { result } = await streaming()
    await act(() => result.current.sendMessage('second'))
    await act(() => result.current.sendMessage('third'))
    act(() => result.current.editQueued(result.current.queued[0].id))
    expect(result.current.input).toBe('second')
    act(() => result.current.removeQueued(result.current.queued[0].id))
    expect(result.current.queued).toEqual([])
  })
})
