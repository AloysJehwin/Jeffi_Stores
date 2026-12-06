import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))

import BranchLanes from '@controller/components/outreach/runs/BranchLanes'
import BulkBar from '@controller/components/outreach/runs/BulkBar'
import InboxEvents from '@controller/components/outreach/runs/InboxEvents'
import RunAnnotation from '@controller/components/outreach/runs/RunAnnotation'
import RunExtras from '@controller/components/outreach/runs/RunExtras'
import RunMetaTable from '@controller/components/outreach/runs/RunMetaTable'
import StepData from '@controller/components/outreach/runs/StepData'
import TopFailures from '@controller/components/outreach/runs/TopFailures'

const calls: { url: string; init?: RequestInit }[] = []
let extras: any
const group = { workflowId: 'w1', workflowName: 'Intro', nodeId: 'wa', nodeType: 'message.whatsapp', code: 'wa_send_failed', count: 12, lastAt: '2026-12-03T10:00:00Z' }

beforeEach(() => {
  canWrite = true
  calls.length = 0
  extras = { annotation: null, meta: { order: 'A-1' }, events: [{ id: '1', kind: 'whatsapp.reply', status: 'delivered', attempts: 1, created_at: '2026-12-03T10:00:00Z', delivered_at: null, data: { text: 'hi' } }], branches: [{ id: 'b1', parent_branch_id: null, fork_node_id: 'p', exit: 'a', node_id: 'm', status: 'running', created_at: '2026-12-03T10:00:00Z', finished_at: null, steps: [{ node_id: 'wa', status: 'ok' }] }] }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    const body = url.includes('/runs/bulk')
      ? JSON.parse(String(init?.body)).confirm ? { count: 3, capped: false, done: 3, failed: [] } : { count: 3, capped: false }
      : url.includes('top-failures') ? { since: '2026-12-03T00:00:00Z', groups: [group] }
      : url.endsWith('/annotation') ? { annotation: { note: 'n', tags: ['vip'], by: 'a', at: 'x' } }
      : extras
    return { ok: true, json: async () => body } as Response
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('BulkBar', () => {
  it('counts first, then runs only after the inline confirm', async () => {
    render(<BulkBar filters={{ status: 'failed', workflowId: 'w1' }} meta={{ key: 'order', value: 'A-1' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Re-run on latest version' }))
    expect(await screen.findByText(/3 runs will be/)).toBeTruthy()
    expect(calls).toHaveLength(1)
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ filters: { status: 'failed', workflowId: 'w1', meta: { key: 'order', value: 'A-1' } }, action: { kind: 'rerun', version: 'latest' }, confirm: false })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm 3' }))
    expect(await screen.findByText(/3 of 3 runs done/)).toBeTruthy()
    expect(JSON.parse(String(calls[1].init?.body)).confirm).toBe(true)
  })

  it('goes back without acting, and is hidden without the write scope', async () => {
    render(<BulkBar filters={{}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel open runs' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
    expect(screen.getByRole('button', { name: 'Cancel open runs' })).toBeTruthy()
    expect(calls).toHaveLength(1)
    cleanup()
    canWrite = false
    render(<BulkBar filters={{}} />)
    expect(screen.queryByTestId('bulk-bar')).toBeNull()
  })
})

describe('TopFailures', () => {
  it('lists the groups for a period, each with Re-run all on its node and code', async () => {
    const onFilter = vi.fn()
    render(<TopFailures onFilter={onFilter} />)
    expect(await screen.findByText(/wa_send_failed/)).toBeTruthy()
    expect(calls[0].url).toContain('top-failures?period=24h')
    fireEvent.click(screen.getByRole('button', { name: '7 days' }))
    await waitFor(() => expect(calls.some(c => c.url.includes('period=7d'))).toBe(true))
    fireEvent.click(await screen.findByRole('button', { name: 'Re-run all' }))
    await screen.findByText(/3 runs will be/)
    const body = JSON.parse(String(calls[calls.length - 1].init?.body))
    expect(body.filters).toMatchObject({ workflowId: 'w1', status: 'failed', failedNode: 'wa', errorCode: 'wa_send_failed', dry: '0' })
    fireEvent.click(screen.getByRole('button', { name: /wa_send_failed/ }))
    expect(onFilter).toHaveBeenCalledWith(group)
  })
})

describe('RunAnnotation', () => {
  it('saves the note and tags', async () => {
    const onSaved = vi.fn()
    render(<RunAnnotation runId="r1" annotation={null} onSaved={onSaved} />)
    fireEvent.change(screen.getByLabelText('Run note'), { target: { value: 'n' } })
    fireEvent.change(screen.getByLabelText('Run tags'), { target: { value: 'VIP, vip, refund' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(calls[0].init?.method).toBe('PUT')
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ note: 'n', tags: ['vip', 'refund'] })
  })

  it('is read-only without the write scope and absent when there is nothing to show', () => {
    canWrite = false
    const { container } = render(<RunAnnotation runId="r1" annotation={null} />)
    expect(container.textContent).toBe('')
    cleanup()
    render(<RunAnnotation runId="r1" annotation={{ note: 'call back', tags: ['vip'], by: 'a', at: 'x' }} />)
    expect(screen.getByText('call back')).toBeTruthy()
    expect(screen.queryByLabelText('Run note')).toBeNull()
  })
})

describe('small views', () => {
  it('shows meta, inbox events and branch lanes', () => {
    render(
      <>
        <RunMetaTable meta={{ order: 'A-1' }} />
        <InboxEvents events={extras.events} />
        <BranchLanes branches={extras.branches} labelOf={id => `node ${id}`} />
      </>,
    )
    expect(screen.getByText('A-1')).toBeTruthy()
    expect(screen.getByText('whatsapp.reply')).toBeTruthy()
    expect(screen.getByText('node p', { exact: false })).toBeTruthy()
    expect(screen.getByLabelText('1 steps')).toBeTruthy()
  })

  it('renders nothing for no meta or branches, and says when no events reached the run', () => {
    const { container } = render(<><RunMetaTable meta={{}} /><BranchLanes branches={[]} /></>)
    expect(container.textContent).toBe('')
    cleanup()
    render(<InboxEvents events={[]} />)
    expect(screen.getByText('No events reached this run.')).toBeTruthy()
  })

  it('shows a step input and output read-only', () => {
    const steps = [{ id: 's1', run_id: 'r1', node_id: 'a', node_type: 'x', status: 'ok', port: 'out', input: { to: 'x' }, output: { sent: true }, error: null, started_at: '', finished_at: null, seq: 1, attempt: 1 }] as any
    render(<StepData steps={steps} labelOf={id => `Step ${id}`} />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Step' }))
    expect(screen.getByRole('option', { name: '1. Step a' })).toBeTruthy()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.getByText('sent')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Input' }))
    expect(screen.getByText('to')).toBeTruthy()
  })
})

describe('RunExtras', () => {
  it('loads the run extras and shows meta, events and branches', async () => {
    render(<RunExtras runId="r1" />)
    expect(await screen.findByText('Events')).toBeTruthy()
    expect(calls[0].url).toBe('/api/admin/ecom/outreach/workflows/runs/r1/extras')
    expect(screen.getByText('Run data')).toBeTruthy()
    expect(screen.getByText('Parallel branches')).toBeTruthy()
  })

  it('polls while the run is open and stops when it closes', async () => {
    vi.useFakeTimers()
    try {
      const { rerender } = render(<RunExtras runId="r1" open />)
      await vi.advanceTimersByTimeAsync(0)
      const first = calls.length
      await vi.advanceTimersByTimeAsync(4100)
      expect(calls.length).toBeGreaterThan(first)
      rerender(<RunExtras runId="r1" open={false} />)
      await vi.advanceTimersByTimeAsync(0)
      const closed = calls.length
      await vi.advanceTimersByTimeAsync(9000)
      expect(calls.length).toBe(closed)
    } finally {
      vi.useRealTimers()
    }
  })
})
