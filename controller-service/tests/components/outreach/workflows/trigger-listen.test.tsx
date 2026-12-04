import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
let canWrite = true

import TriggerListen from '@controller/components/outreach/workflows/TriggerListen'

const calls: { url: string; method: string }[] = []
let state: Record<string, unknown>

const idle = { listening: false, until: null, sample: null, url: 'https://x/hook', testUrl: 'https://x/hook/test' }

beforeEach(() => {
  calls.length = 0
  canWrite = true
  state = { ...idle }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      calls.push({ url, method })
      if (method === 'POST') state = { ...state, listening: true, until: '2026-12-05T10:02:00.000Z' }
      if (method === 'DELETE') state = { ...state, listening: false, until: null }
      return { ok: true, json: async () => state } as Response
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('TriggerListen', () => {
  it('shows nothing for a trigger that has no test call, and fetches nothing', () => {
    const { container } = render(<TriggerListen workflowId="w1" nodeType="trigger.manual" />)
    expect(container.innerHTML).toBe('')
    expect(calls).toEqual([])
  })

  it('shows the test URL and starts listening on click', async () => {
    render(<TriggerListen workflowId="w1" nodeType="trigger.webhook" />)
    expect(await screen.findByText('https://x/hook/test')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Listen for a test call' }))
    expect(await screen.findByRole('status')).toBeTruthy()
    expect(calls.some(c => c.method === 'POST' && c.url.endsWith('/w1/listen'))).toBe(true)
    fireEvent.click(await screen.findByRole('button', { name: 'Stop listening' }))
    await waitFor(() => expect(calls.some(c => c.method === 'DELETE')).toBe(true))
  })

  it('polls while listening and shows the captured sample', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    state = { ...idle, listening: true, until: '2026-12-05T10:02:00.000Z' }
    render(<TriggerListen workflowId="w1" nodeType="trigger.webhook" />)
    await screen.findByRole('status')
    state = { ...idle, sample: { body: { order: 7 }, headers: {}, at: '2026-12-05T10:00:30.000Z' } }
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100)
    })
    expect(await screen.findByTestId('trigger-sample')).toBeTruthy()
    expect(screen.getByText(/"order": 7/)).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('offers no listen button to someone who cannot write', async () => {
    canWrite = false
    render(<TriggerListen workflowId="w1" nodeType="trigger.webhook" />)
    await screen.findByText('https://x/hook/test')
    expect(screen.queryByRole('button', { name: 'Listen for a test call' })).toBeNull()
  })
})
