import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'

import CallTranscript from '@controller/components/outreach/runs/CallTranscript'

const CALL = '11111111-1111-4111-8111-111111111111'
const urls: string[] = []
const line = (id: string, call: string, data: Record<string, unknown>, message = '', level = 'info') =>
  ({ id, run_id: 'r1', seq: 1, node_id: 'n', level, kind: 'call', message, data: { call, callId: CALL, at: `2026-12-02T06:00:0${id}Z`, ...data }, duration_ms: null, created_at: '2026-12-02T06:00:00Z' }) as any

beforeEach(() => {
  urls.length = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    urls.push(url)
    return { ok: true, status: 200, json: async () => ({ call: { summary: 'Wanted a callback', outcome: 'callback' }, recordingUrl: 'https://signed.example/rec.mp3' }) } as Response
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('CallTranscript', () => {
  it('shows the turns, where a failed call broke, and the recording', async () => {
    render(
      <CallTranscript
        callId={CALL}
        live={false}
        lines={[
          line('1', 'turn', { role: 'agent', text: 'Namaste', offsetS: 1 }),
          line('2', 'turn', { role: 'caller', text: 'Who is this?', offsetS: 4 }),
          line('3', 'activity', { offsetS: 6 }, '[0:06] Language model error: overloaded', 'error'),
          line('4', 'ended', { status: 'failed', hangupBy: 'system', endReason: 'llm_error', durationS: 8 }, 'Call failed after 0:08', 'error'),
        ]}
      />
    )
    expect(screen.getByText('Namaste')).toBeTruthy()
    expect(screen.getByText('Who is this?')).toBeTruthy()
    expect(screen.getByText('Failed')).toBeTruthy()
    expect(screen.getByText('Failed here')).toBeTruthy()
    expect(screen.getByText(/Language model error: overloaded/)).toBeTruthy()
    expect(screen.getByText(/Ended by the system · llm_error/)).toBeTruthy()
    await waitFor(() => expect(screen.getByLabelText('Call recording').getAttribute('src')).toBe('https://signed.example/rec.mp3'))
    expect(urls[0]).toBe(`/api/admin/ecom/outreach/calls/${CALL}`)
    expect(screen.getByText('Wanted a callback')).toBeTruthy()
  })

  it('marks a running call as live', async () => {
    render(<CallTranscript callId={CALL} live lines={[line('1', 'ringing', {}, 'Ringing')]} />)
    expect(screen.getByText('In progress')).toBeTruthy()
    expect(screen.getByText('Listening for more…')).toBeTruthy()
    expect(screen.queryByText('Failed here')).toBeNull()
    await waitFor(() => expect(urls.length).toBe(1))
  })
})
