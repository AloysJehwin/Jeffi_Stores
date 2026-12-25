import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const push = vi.fn()
const scopes = vi.hoisted(() => ({ canWrite: false }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams() }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => scopes.canWrite }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  scopes.canWrite = false
  push.mockClear()
})

import ExecutionPage from '@controller/components/outreach/executions/ExecutionPage'

describe('ExecutionPage', () => {
  const execution = {
    id: 'x1', workflowId: 'w1', workflowName: 'Intro', version: 1, mode: 'test', status: 'failed', source: { kind: 'rows' }, total: 1, started: 0, counts: { running: 0, waiting: 0, completed: 0, failed: 0, cancelled: 0 },
    scheduledAt: null, repeat: null, createdBy: null, createdAt: '2026-12-02T10:00:00Z', startedAt: null, finishedAt: null, error: 'Workflow not published', skippedCount: 1, skipped: [{ row: 1, reason: 'not_test_number', label: 'Acme' }],
  }

  it('shows the execution with its error and skipped subjects, and Close returns to the list', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ execution, runs: [{ id: 'r1', workflow_id: 'w1', version_id: 'v1', status: 'failed', started_at: '2026-12-02T10:00:00Z', outcome: null, error: null, subject: { type: 'contact', id: 'c1', label: 'Acme' } }] }) }) as Response))
    render(<ExecutionPage executionId="x1" />)
    expect(await screen.findByText('1 could not start')).toBeTruthy()
    expect(screen.getByText("Not one of the program's test numbers", { exact: false })).toBeTruthy()
    expect(screen.getByText('Workflow not published')).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Open run' })[0].getAttribute('href')).toBe('/workflows/runs/r1')
    fireEvent.click(screen.getByRole('button', { name: 'Close execution' }))
    expect(push).toHaveBeenCalledWith('/workflows?tab=executions')
  })

  it('Delete asks once, deletes the execution and returns to the list', async () => {
    scopes.canWrite = true
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => ({ ok: true, json: async () => (init?.method === 'DELETE' ? { ok: true, runs: 1, occurrences: 0 } : { execution, runs: [] }) }) as Response)
    vi.stubGlobal('fetch', fetchMock)
    render(<ExecutionPage executionId="x1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete execution' }))
    expect(fetchMock.mock.calls.some(c => c[1]?.method === 'DELETE')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Delete it and its runs' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/workflows?tab=executions'))
    const del = fetchMock.mock.calls.find(c => c[1]?.method === 'DELETE')
    expect(del?.[0]).toBe('/api/admin/ecom/outreach/executions/x1')
  })
})
