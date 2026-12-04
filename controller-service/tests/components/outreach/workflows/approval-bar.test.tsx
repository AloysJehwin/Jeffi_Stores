import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

import ApprovalBar, { pendingApproval } from '@controller/components/outreach/workflows/ApprovalBar'

const calls: { url: string; init?: RequestInit }[] = []
let reply: { ok: boolean; body: Record<string, unknown> } = { ok: true, body: { ok: true } }

beforeEach(() => {
  calls.length = 0
  reply = { ok: true, body: { ok: true } }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return { ok: reply.ok, json: async () => reply.body } as Response
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const run = (over: Record<string, unknown> = {}) =>
  ({
    id: 'r1',
    status: 'waiting',
    wait: { event: 'approval.decided', nodeId: 'ok', match: {}, timeoutAt: null },
    context: { trigger: { kind: 'trigger.manual', data: {} }, vars: {}, nodes: { ok: { title: 'Refund for Ravi', details: 'Order JS-1, Rs 499', approvalsNeeded: 1, approvals: [] } } },
    ...over,
  }) as any

describe('pendingApproval', () => {
  it('reads the title, details and count of the approval a run waits on', () => {
    expect(pendingApproval(run())).toEqual({ nodeId: 'ok', title: 'Refund for Ravi', details: 'Order JS-1, Rs 499', needed: 1, given: 0 })
    const two = run({ context: { trigger: { kind: 'x', data: {} }, vars: {}, nodes: { ok: { title: 'T', approvalsNeeded: 2, approvals: [{ by: 'a' }] } } } })
    expect(pendingApproval(two)).toMatchObject({ needed: 2, given: 1, details: '' })
  })

  it('is null for a run that is not parked on an approval', () => {
    expect(pendingApproval(run({ status: 'completed' }))).toBeNull()
    expect(pendingApproval(run({ wait: null }))).toBeNull()
    expect(pendingApproval(run({ wait: { event: 'whatsapp.reply', nodeId: 'ok', match: {}, timeoutAt: null } }))).toBeNull()
  })

  it('falls back to a plain title when the node has not saved one', () => {
    expect(pendingApproval(run({ context: { trigger: { kind: 'x', data: {} }, vars: {}, nodes: {} } }))).toMatchObject({ title: 'Approval needed', needed: 1, given: 0 })
  })
})

describe('ApprovalBar', () => {
  it('shows nothing for a run that waits on nothing', () => {
    const { container } = render(<ApprovalBar run={run({ status: 'running', wait: null })} onDecided={() => {}} />)
    expect(container.firstChild).toBeNull()
  })

  it('shows what needs approval, and how many approvals so far when it needs more than one', () => {
    render(<ApprovalBar run={run({ context: { trigger: { kind: 'x', data: {} }, vars: {}, nodes: { ok: { title: 'Refund for Ravi', details: 'Order JS-1', approvalsNeeded: 2, approvals: [{ by: 'a' }] } } } })} onDecided={() => {}} />)
    expect(screen.getByText('Refund for Ravi')).toBeTruthy()
    expect(screen.getByText('Order JS-1')).toBeTruthy()
    expect(screen.getByText('1 of 2 approvals so far')).toBeTruthy()
  })

  it('approves with a note, then tells its parent to reload', async () => {
    const onDecided = vi.fn()
    render(<ApprovalBar run={run()} onDecided={onDecided} />)
    fireEvent.change(screen.getByLabelText('Note for the decision'), { target: { value: ' within policy ' } })
    fireEvent.click(screen.getByRole('button', { name: /Approve/ }))
    await waitFor(() => expect(onDecided).toHaveBeenCalled())
    expect(calls[0].url).toBe('/api/admin/ecom/outreach/workflows/runs/r1/decision')
    expect(calls[0].init?.method).toBe('POST')
    expect(JSON.parse(calls[0].init!.body as string)).toEqual({ nodeId: 'ok', decision: 'approve', note: 'within policy' })
    await waitFor(() => expect((screen.getByLabelText('Note for the decision') as HTMLInputElement).value).toBe(''))
  })

  it('rejects without a note', async () => {
    const onDecided = vi.fn()
    render(<ApprovalBar run={run()} onDecided={onDecided} />)
    fireEvent.click(screen.getByRole('button', { name: /Reject/ }))
    await waitFor(() => expect(onDecided).toHaveBeenCalled())
    expect(JSON.parse(calls[0].init!.body as string)).toEqual({ nodeId: 'ok', decision: 'reject' })
  })

  it('stays put and does not reload when the decision is refused', async () => {
    reply = { ok: false, body: { error: 'This run is not waiting for that approval' } }
    const onDecided = vi.fn()
    render(<ApprovalBar run={run()} onDecided={onDecided} />)
    fireEvent.click(screen.getByRole('button', { name: /Approve/ }))
    await waitFor(() => expect(calls).toHaveLength(1))
    await waitFor(() => expect((screen.getByRole('button', { name: /Approve/ }) as HTMLButtonElement).disabled).toBe(false))
    expect(onDecided).not.toHaveBeenCalled()
  })
})

describe('ApprovalBar on a waiting dry run (simulate)', () => {
  const dry = () => run({ is_dry: true, wait: { event: 'whatsapp.reply', nodeId: 'n', match: {}, timeoutAt: null } })

  it('shows one button per exit and posts the chosen one with the payload', async () => {
    const onDecided = vi.fn()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return { ok: true, json: async () => ({ nodeId: 'n', label: 'WhatsApp buttons', event: 'whatsapp.reply', ports: ['Yes', 'No', 'timeout'], ok: true }) } as Response
      }),
    )
    render(<ApprovalBar run={dry()} onDecided={onDecided} />)
    expect(await screen.findByRole('group', { name: 'Simulate the event' })).toBeTruthy()
    expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual(['Simulate: Yes', 'Simulate: No', 'Simulate: timeout'])
    fireEvent.change(screen.getByLabelText('Event payload (JSON, optional)'), { target: { value: '{"text":"yes"}' } })
    fireEvent.click(screen.getByRole('button', { name: 'Simulate: Yes' }))
    await waitFor(() => expect(onDecided).toHaveBeenCalled())
    const post = calls.find(c => c.init?.method === 'POST')!
    expect(post.url).toBe('/api/admin/ecom/outreach/workflows/runs/r1/simulate')
    expect(JSON.parse(post.init!.body as string)).toEqual({ nodeId: 'n', port: 'Yes', payload: { text: 'yes' } })
  })

  it('a non-dry run waiting on a reply shows nothing to simulate', () => {
    const { container } = render(<ApprovalBar run={run({ wait: { event: 'whatsapp.reply', nodeId: 'n', match: {}, timeoutAt: null } })} onDecided={() => {}} />)
    expect(container.querySelector('[data-testid="simulate-bar"]')).toBeNull()
  })
})
