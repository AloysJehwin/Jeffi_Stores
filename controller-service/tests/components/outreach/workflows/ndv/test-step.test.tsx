import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))

import TestStep from '@controller/components/outreach/workflows/ndv/TestStep'

const NODE = { id: 'n1', type: 'whatsapp.text', config: { text: 'Hi' }, position: { x: 0, y: 0 } } as any
const calls: { url: string; init?: RequestInit }[] = []
let reply: { ok: boolean; body: Record<string, unknown> }

beforeEach(() => {
  canWrite = true
  calls.length = 0
  reply = { ok: true, body: { port: 'ok', output: { dry: true, wouldSend: { text: 'Hi' } }, logs: [{ level: 'info', kind: 'node', message: 'rendered' }] } }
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

describe('TestStep', () => {
  it('tests the node against the picked run and shows the exit, output and logs', async () => {
    render(<TestStep workflowId="w1" node={NODE} runId="r1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Test step' }))
    expect(await screen.findByText(/wouldSend/)).toBeTruthy()
    expect(calls[0].url).toBe('/api/admin/ecom/outreach/workflows/w1/nodes/n1/test')
    expect(JSON.parse(calls[0].init!.body as string)).toEqual({ runId: 'r1' })
    expect(screen.getByText('ok')).toBeTruthy()
    expect(screen.getByText('rendered')).toBeTruthy()
  })

  it('sends the input item when no run is picked, and the run when one is', async () => {
    render(<TestStep workflowId="w1" node={NODE} runId={null} input={{ phone: '+919000000012', google_rating: 4.6 }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Test step' }))
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(JSON.parse(calls[0].init!.body as string)).toEqual({ input: { phone: '+919000000012', google_rating: 4.6 } })
    cleanup()
    render(<TestStep workflowId="w1" node={NODE} runId="r9" input={{ phone: 'x' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Test step' }))
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(JSON.parse(calls[1].init!.body as string)).toEqual({ runId: 'r9' })
  })

  it('sends edited JSON as the scope, and refuses JSON that is not an object', async () => {
    render(<TestStep workflowId="w1" node={NODE} runId={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit the input' }))
    const box = screen.getByLabelText('Input scope (JSON)')
    fireEvent.change(box, { target: { value: '[1]' } })
    fireEvent.click(screen.getByRole('button', { name: 'Test step' }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(calls).toHaveLength(0)
    fireEvent.change(box, { target: { value: '{"input":{"text":"yes"}}' } })
    fireEvent.click(screen.getByRole('button', { name: 'Test step' }))
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(JSON.parse(calls[0].init!.body as string)).toEqual({ scope: { input: { text: 'yes' } } })
  })

  it('pins the output with its exit', async () => {
    const onPin = vi.fn()
    render(<TestStep workflowId="w1" node={NODE} runId="r1" onPin={onPin} />)
    fireEvent.click(screen.getByRole('button', { name: 'Test step' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Pin this output' }))
    expect(onPin).toHaveBeenCalledWith({ dry: true, wouldSend: { text: 'Hi' } }, 'ok')
  })

  it('shows the can-not-test-alone answer without a pin button, and an error from the route', async () => {
    reply = { ok: true, body: { port: null, output: {}, logs: [], unavailable: "Can't test this node alone" } }
    render(<TestStep workflowId="w1" node={NODE} runId="r1" onPin={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Test step' }))
    expect(await screen.findByText("Can't test this node alone")).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Pin this output' })).toBeNull()
    reply = { ok: false, body: { error: 'Node not found in the draft' } }
    fireEvent.click(screen.getByRole('button', { name: 'Test step' }))
    expect(await screen.findByRole('alert')).toBeTruthy()
  })

  it('is off without write access or when disabled', () => {
    canWrite = false
    render(<TestStep workflowId="w1" node={NODE} runId="r1" />)
    expect((screen.getByRole('button', { name: 'Test step' }) as HTMLButtonElement).disabled).toBe(true)
    cleanup()
    canWrite = true
    render(<TestStep workflowId="w1" node={NODE} runId="r1" disabled />)
    expect((screen.getByRole('button', { name: 'Test step' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
