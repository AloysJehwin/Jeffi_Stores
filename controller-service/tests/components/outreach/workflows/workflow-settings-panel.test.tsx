import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import WorkflowSettingsPanel from '@controller/components/outreach/workflows/WorkflowSettingsPanel'

afterEach(cleanup)

const workflows = [{ id: 'w1', name: 'This one', status: 'active' }, { id: 'w2', name: 'On failure', status: 'active' }]
const mount = (onSaved = vi.fn()) => render(<WorkflowSettingsPanel workflowId="w1" settings={{}} workflows={workflows} onSaved={onSaved} onClose={() => {}} />)

describe('WorkflowSettingsPanel', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ workflow: { id: 'w1', settings: { retentionDays: 90 } } }) }))
    vi.stubGlobal('fetch', fetchMock)
  })

  it('saves numbers and variables with PATCH and hands the answer back', async () => {
    const onSaved = vi.fn()
    mount(onSaved)
    fireEvent.change(screen.getByLabelText('Keep finished runs (days)'), { target: { value: '90' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add variable' }))
    fireEvent.change(screen.getByLabelText('Variable name 1'), { target: { value: 'CITY' } })
    fireEvent.change(screen.getByLabelText('Variable value 1'), { target: { value: 'Pune' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/admin/ecom/outreach/workflows/w1')
    expect(init.method).toBe('PATCH')
    expect(JSON.parse(init.body as string)).toEqual({
      settings: { retentionDays: 90, errorWorkflowId: null, alertOnFailure: null, maxConcurrentRuns: null, maxRunsPerHour: null, runTimeoutMinutes: null, variables: { CITY: 'Pune' } },
    })
  })

  it('shows the server error on a 400', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ error: 'retentionDays must be 1 to 3650' }) })
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    expect((await screen.findByRole('alert')).textContent).toContain('retentionDays must be 1 to 3650')
  })
})
