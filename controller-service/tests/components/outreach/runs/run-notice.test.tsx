import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

import RunNotice, { runNotice } from '@controller/components/outreach/runs/RunNotice'

const calls: { url: string; init?: RequestInit }[] = []
let reply: { ok: boolean; status: number; body: unknown } = { ok: true, status: 200, body: { status: 'waiting' } }
const NOW = Date.parse('2026-12-05T15:10:00Z')
const step = (over: Record<string, unknown> = {}) => ({ id: 's1', run_id: 'r1', node_id: 'call', node_type: 'call.place', status: 'ok', port: null, input: null, output: null, error: null, started_at: '2026-12-05T15:07:58Z', finished_at: '2026-12-05T15:07:59Z', seq: 1, attempt: 1, ...over }) as any
const held = (reason: string, heldBy?: Record<string, unknown>) => step({ status: 'blocked', output: { reason, until: '2026-12-06T04:00:00.000Z', ...(heldBy ? { heldBy } : {}) } })
const waiting = { status: 'waiting', wait: null, wake_at: '2026-12-06T04:00:00.000Z', current_node_id: 'call' } as any
const labelOf = (id: string) => (id === 'call' ? 'First call' : id)

beforeEach(() => {
  calls.length = 0
  reply = { ok: true, status: 200, body: { status: 'waiting' } }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    return { ok: reply.ok, status: reply.status, json: async () => reply.body } as Response
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('runNotice', () => {
  it('reads a held step, its holder and the next try; overdue once the wake time is 2 minutes gone', () => {
    const by = { kind: 'agent_run', id: 'a1', what: 'showcase-offer@v2', since: '2026-11-30T11:38:50Z' }
    expect(runNotice(waiting, [step({ node_id: 'start', node_type: 'trigger.manual' }), held('phone_busy', by)], NOW)).toEqual({ kind: 'held', nodeId: 'call', reason: 'phone_busy', heldBy: by, nextTry: waiting.wake_at, overdue: false })
    expect(runNotice({ ...waiting, wake_at: '2026-12-05T15:00:00Z' }, [held('outside_window')], NOW)).toMatchObject({ kind: 'held', overdue: true })
  })

  it('reads a pause, a dry call and a run with nothing to say', () => {
    expect(runNotice(waiting, [step({ node_id: 'wait', node_type: 'delay' })], NOW)).toEqual({ kind: 'paused', nextTry: waiting.wake_at, overdue: false })
    expect(runNotice({ ...waiting, is_dry: true, wait: { event: 'call.ended', nodeId: 'call', match: {} } }, [step({ status: 'waiting' })], NOW)).toEqual({ kind: 'dryCall', nodeId: 'call' })
    expect(runNotice({ ...waiting, wait: { event: 'call.ended', nodeId: 'call', match: { callId: 'k1' } } }, [step({ status: 'waiting', output: { callId: 'k1' } })], NOW)).toBeNull()
    expect(runNotice({ ...waiting, status: 'completed' }, [step({ output: { callId: 'k1', answered: true } })], NOW)).toBeNull()
  })

  it('reads why a finished run placed no call', () => {
    expect(runNotice({ ...waiting, status: 'cancelled' }, [held('outside_window')], NOW)).toEqual({ kind: 'endedHeld', nodeId: 'call', reason: 'outside_window' })
    expect(runNotice({ ...waiting, status: 'completed' }, [step({ port: 'failed', output: { error: 'not_test_number' } })], NOW)).toEqual({ kind: 'noCall', nodeId: 'call', reason: 'not_test_number' })
    expect(runNotice({ ...waiting, status: 'failed' }, [step({ status: 'error', error: 'agent_not_found' })], NOW)).toEqual({ kind: 'noCall', nodeId: 'call', reason: 'agent_not_found' })
  })
})

describe('RunNotice', () => {
  it('says in plain words why the call is held, by whom, and when it tries again', () => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW)
    render(<RunNotice runId="r1" run={waiting} steps={[held('phone_busy', { kind: 'agent_run', id: 'a1', what: 'showcase-offer@v2', since: '2026-11-30T11:38:50Z' })]} labelOf={labelOf} onChanged={() => {}} />)
    expect(screen.getByText('First call has not run yet.')).toBeTruthy()
    expect(screen.getByText(/The number is busy/)).toBeTruthy()
    expect(screen.getByText(/Held by an earlier AI conversation \(showcase-offer@v2\)/)).toBeTruthy()
    expect(screen.getByText(/It tries again on its own at/)).toBeTruthy()
    expect(screen.queryByText(/a local dev server moves only test runs/)).toBeNull()
    vi.restoreAllMocks()
  })

  it('tells an overdue hold that nothing will pick it up, and tries again on the button', async () => {
    const onChanged = vi.fn()
    render(<RunNotice runId="r1" run={{ ...waiting, wake_at: '2026-12-01T00:00:00Z' }} steps={[held('outside_window')]} labelOf={labelOf} onChanged={onChanged} />)
    expect(screen.getByText(/outside the calling window/)).toBeTruthy()
    expect(screen.getByText(/a local dev server moves only test runs/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again now' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(calls[0].url).toBe('/api/admin/ecom/outreach/workflows/runs/r1')
    expect(calls[0].init?.method).toBe('POST')
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ action: 'continue' })
  })

  it('shows the refusal when it cannot try again', async () => {
    reply = { ok: false, status: 409, body: { error: 'This run is not held or paused, or it is moving right now' } }
    const onChanged = vi.fn()
    render(<RunNotice runId="r1" run={waiting} steps={[held('daily_cap')]} labelOf={labelOf} onChanged={onChanged} />)
    fireEvent.click(screen.getByRole('button', { name: 'Try again now' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('not held or paused'))
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('explains a call that was never placed, masking a number in an unknown reason', () => {
    const { rerender } = render(<RunNotice runId="r1" run={{ ...waiting, status: 'completed' }} steps={[step({ port: 'failed', output: { error: 'not_test_number: +919876543210 is not a test number' } })]} labelOf={labelOf} onChanged={() => {}} />)
    expect(screen.getByText('First call placed no call.')).toBeTruthy()
    expect(screen.getByText(/only calls the allowed test numbers/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Try again now' })).toBeNull()
    rerender(<RunNotice runId="r1" run={{ ...waiting, status: 'completed' }} steps={[step({ port: 'failed', output: { error: 'carrier said 9876543210 is barred' } })]} labelOf={labelOf} onChanged={() => {}} />)
    expect(screen.getByText(/Reason: carrier said/)).toBeTruthy()
    expect(screen.queryByText(/9876543210/)).toBeNull()
  })

  it('tells a dry run that no call was placed', () => {
    render(<RunNotice runId="r1" run={{ ...waiting, is_dry: true, wait: { event: 'call.ended', nodeId: 'call', match: {} } }} steps={[step({ status: 'waiting' })]} labelOf={labelOf} onChanged={() => {}} />)
    expect(screen.getByText(/Dry run: First call placed no call/)).toBeTruthy()
  })

  it('closes with "×" and stays closed for that hold, which comes back once held for another reason', () => {
    localStorage.clear()
    const { rerender } = render(<RunNotice runId="r1" run={waiting} steps={[held('phone_busy')]} labelOf={labelOf} onChanged={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('status')).toBeNull()
    rerender(<RunNotice runId="r1" run={{ ...waiting }} steps={[held('phone_busy')]} labelOf={labelOf} onChanged={() => {}} />)
    expect(screen.queryByRole('status')).toBeNull()
    rerender(<RunNotice runId="r1" run={waiting} steps={[held('outside_window')]} labelOf={labelOf} onChanged={() => {}} />)
    expect(screen.getByText(/outside the calling window/)).toBeTruthy()
    localStorage.clear()
  })

  it('brings a closed hold back once its time has passed and nothing picked the run up', () => {
    localStorage.clear()
    const now = vi.spyOn(Date, 'now').mockReturnValue(NOW)
    try {
      const { rerender } = render(<RunNotice runId="r1" run={waiting} steps={[held('phone_busy')]} labelOf={labelOf} onChanged={() => {}} />)
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
      expect(screen.queryByRole('status')).toBeNull()
      now.mockReturnValue(Date.parse(waiting.wake_at) + 3 * 60_000)
      rerender(<RunNotice runId="r1" run={{ ...waiting }} steps={[held('phone_busy')]} labelOf={labelOf} onChanged={() => {}} />)
      expect(screen.getByText(/a local dev server moves only test runs/)).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Try again now' })).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
      rerender(<RunNotice runId="r1" run={{ ...waiting }} steps={[held('phone_busy')]} labelOf={labelOf} onChanged={() => {}} />)
      expect(screen.queryByRole('status')).toBeNull()
    } finally {
      now.mockRestore()
      localStorage.clear()
    }
  })

  it('shows only its first line on a phone until tapped, then the reason and Try again now', () => {
    const real = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    try {
      render(<RunNotice runId="r1" run={waiting} steps={[held('phone_busy')]} labelOf={labelOf} onChanged={() => {}} />)
      const head = screen.getByRole('button', { name: 'First call has not run yet.' })
      expect(head.getAttribute('aria-expanded')).toBe('false')
      expect(head.querySelector('.line-clamp-2')).toBeTruthy()
      expect(screen.queryByText(/The number is busy/)).toBeNull()
      expect(screen.queryByRole('button', { name: 'Try again now' })).toBeNull()
      fireEvent.click(head)
      expect(screen.getByText(/The number is busy/)).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Try again now' })).toBeTruthy()
    } finally {
      window.matchMedia = real
    }
  })
})
