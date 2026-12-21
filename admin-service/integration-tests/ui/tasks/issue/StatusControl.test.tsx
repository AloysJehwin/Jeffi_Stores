import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { asMember } from '../../_support'
import { card, control, json } from './_fixtures'

const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange, disabled }: any) => (
    <select aria-label={ariaLabel} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import StatusControl, { ResolutionControl } from '@admin/app/(admin)/admin/tasks/_components/issue/StatusControl'

const fetchMock = vi.fn()
const moves = () => fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/move'))

describe('StatusControl', () => {
  beforeEach(() => {
    showToast.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('moves through the workflow and asks before going over a WIP limit, then sends force', async () => {
    fetchMock.mockResolvedValueOnce(json(false, { error: 'Column full', code: 'wip' }, 409)).mockResolvedValueOnce(json(true, { issue: card({ id: 'i1', statusId: 'doing', statusCategory: 'in_progress' }) }))
    const ctl = control()
    render(asMember(<StatusControl ctl={ctl as any} />, ['tasks:write']))
    fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), { target: { value: 'doing' } })
    const dialog = await screen.findByRole('dialog', { name: 'Column is full' })
    expect(JSON.parse(moves()[0][1].body)).toEqual({ statusId: 'doing' })
    expect(moves()[0][0]).toBe('/api/admin/tasks/issues/i1/move')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move anyway' }))
    await waitFor(() => expect(moves()).toHaveLength(2))
    expect(JSON.parse(moves()[1][1].body)).toEqual({ statusId: 'doing', force: true })
    expect(ctl.update).toHaveBeenCalled()
  })

  it('asks how a done issue was resolved and saves a resolution other than done', async () => {
    fetchMock.mockResolvedValue(json(true, { issue: card({ id: 'i1', statusId: 'done', statusCategory: 'done' }) }))
    const ctl = control()
    render(asMember(<StatusControl ctl={ctl as any} />, ['tasks:write']))
    fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), { target: { value: 'done' } })
    const dialog = await screen.findByRole('dialog', { name: 'Resolve the issue' })
    expect(moves()).toHaveLength(0)
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Resolution' }), { target: { value: 'wont_do' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resolve' }))
    await waitFor(() => expect(ctl.patch).toHaveBeenCalledWith({ resolution: 'wont_do' }, { resolution: 'wont_do' }))
    expect(JSON.parse(moves()[0][1].body)).toEqual({ statusId: 'done' })
  })

  it('rolls back and toasts when the workflow refuses; readers see a pill', async () => {
    fetchMock.mockResolvedValue(json(false, { code: 'transition' }))
    const ctl = control()
    const { rerender } = render(asMember(<StatusControl ctl={ctl as any} />, ['tasks:write']))
    fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), { target: { value: 'doing' } })
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('The workflow does not allow this move.', 'error'))
    expect(ctl.update).toHaveBeenCalledTimes(2)
    rerender(asMember(<StatusControl ctl={control({ canWrite: false }) as any} />, ['tasks:read']))
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.getByText('To do')).toBeInTheDocument()
  })
})

describe('ResolutionControl', () => {
  it('shows only on a done issue and patches a new resolution', () => {
    const ctl = control()
    const { rerender } = render(asMember(<ResolutionControl ctl={ctl as any} />, ['tasks:write']))
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    const done = control({ issue: { ...ctl.issue, statusId: 'done', statusCategory: 'done', resolution: 'done' } })
    rerender(asMember(<ResolutionControl ctl={done as any} />, ['tasks:write']))
    fireEvent.change(screen.getByRole('combobox', { name: 'Resolution' }), { target: { value: 'duplicate' } })
    expect(done.patch).toHaveBeenCalledWith({ resolution: 'duplicate' }, { resolution: 'duplicate' })
  })
})
