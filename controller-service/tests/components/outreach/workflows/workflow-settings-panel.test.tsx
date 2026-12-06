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
      settings: { retentionDays: 90, errorWorkflowId: null, alertOnFailure: null, maxConcurrentRuns: null, maxRunsPerHour: null, runTimeoutMinutes: null, variables: { CITY: 'Pune' }, testNumbers: null },
    })
  })

  it('saves the test numbers and refuses a bad one', async () => {
    mount()
    const box = screen.getByLabelText('Test numbers')
    fireEvent.change(box, { target: { value: '+919876543210, +14155550123\n+919876543210' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string).settings.testNumbers).toEqual(['+919876543210', '+14155550123'])
    fireEvent.change(box, { target: { value: '12345' } })
    expect((await screen.findAllByRole('alert'))[0].textContent).toContain('12345')
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shows the server error on a 400', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ error: 'retentionDays must be 1 to 3650' }) })
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    expect((await screen.findByRole('alert')).textContent).toContain('retentionDays must be 1 to 3650')
  })

  it('resets a saved test number after a confirmation and shows the summary', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ result: { phone: '+919876543210', contacts: 1, runs: 4, sitesDeleted: 1, recordings: 0, images: 0, suppressionLifted: true } }) })
    render(<WorkflowSettingsPanel workflowId="w1" settings={{ testNumbers: ['+919876543210'] }} workflows={workflows} onSaved={vi.fn()} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Reset history for +919876543210' }))
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Erase everything' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/admin/ecom/outreach/workflows/w1/test-numbers/reset')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({ phone: '+919876543210' })
    expect((await screen.findByText(/1 lead and 4 runs erased/)).textContent).toContain('Showcase site: deleted')
  })

  it('shows the server error when the reset is refused', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ error: 'A call to this contact is live.' }) })
    mount()
    fireEvent.change(screen.getByLabelText('Another test number'), { target: { value: '+14155550123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reset history for this number' }))
    fireEvent.click(screen.getByRole('button', { name: 'Erase everything' }))
    expect((await screen.findByRole('alert')).textContent).toContain('A call to this contact is live.')
    expect(JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string)).toEqual({ phone: '+14155550123' })
  })
})
