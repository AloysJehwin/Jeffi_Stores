import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { card, control, issue, json } from './_fixtures'

const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange, placeholder }: any) => (
    <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))
vi.mock('@/components/ui/DatePicker', () => ({ default: ({ value, onChange, ...r }: any) => <input type="date" aria-label={r['aria-label']} value={value} onChange={e => onChange(e.target.value)} /> }))
vi.mock('@/components/ui/DateTimePicker', () => ({ default: ({ value, onChange }: any) => <input type="datetime-local" aria-label="When" value={value} onChange={e => onChange(e.target.value)} /> }))

import IssueFields from '@admin/app/(admin)/admin/tasks/_components/issue/IssueFields'
import { ComponentsField, LabelsField, ParentField } from '@admin/app/(admin)/admin/tasks/_components/issue/PickFields'
import WatchersReminders from '@admin/app/(admin)/admin/tasks/_components/issue/WatchersReminders'

const fetchMock = vi.fn()

beforeEach(() => {
  showToast.mockReset()
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url: string, init?: any) => {
    const u = String(url)
    if (u.endsWith('/reminders') && init?.method === 'POST') return json(true, { reminder: { id: 'r2', taskId: 'i1', remindAt: JSON.parse(init.body).remindAt, note: 'Call courier', sentAt: null } })
    if (u.endsWith('/reminders')) return json(true, { reminders: [] })
    if (u.startsWith('/api/admin/tasks/labels')) return json(true, { labels: ['festive', 'fragile'] })
    if (u.startsWith('/api/admin/tasks/search')) return json(true, { issues: [card({ id: 'e1', key: 'OPS-5', type: 'epic', title: 'Diwali' }), card({ id: 'i1', key: 'OPS-1', type: 'task' })] })
    return json(true, {})
  })
  vi.stubGlobal('fetch', fetchMock)
})

describe('IssueFields', () => {
  it('patches only the changed field', async () => {
    const ctl = control()
    render(<IssueFields ctl={ctl as any} />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Assignee' }), { target: { value: 'u2' } })
    expect(ctl.patch).toHaveBeenLastCalledWith({ assigneeId: 'u2' }, { assignee: { id: 'u2', name: 'Ravi' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Priority' }), { target: { value: 'urgent' } })
    expect(ctl.patch).toHaveBeenLastCalledWith({ priority: 'urgent' }, { priority: 'urgent' })
    fireEvent.change(screen.getByRole('combobox', { name: 'Sprint' }), { target: { value: '' } })
    expect(ctl.patch).toHaveBeenLastCalledWith({ sprintId: null }, { sprintId: null })
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-07-01' } })
    expect(ctl.patch).toHaveBeenLastCalledWith({ dueDate: '2026-07-01' }, { dueDate: '2026-07-01', dueAt: null })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Estimate' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Estimate' }), { target: { value: '1d 2h' } })
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Estimate' }), { key: 'Enter' })
    expect(ctl.patch).toHaveBeenLastCalledWith({ estimateMinutes: 600 }, { estimateMinutes: 600 })
    expect(screen.getByRole('progressbar', { name: 'Time logged against the estimate' })).toHaveAttribute('aria-valuenow', '50')
    expect(screen.getByRole('combobox', { name: 'Type' }).querySelectorAll('option')).toHaveLength(4)
  })

  it('shows plain values to readers', () => {
    render(<IssueFields ctl={control({ canWrite: false }) as any} />)
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.getByText('Medium')).toBeInTheDocument()
    expect(screen.getByText('Sprint 4')).toBeInTheDocument()
    expect(screen.getByText('festive')).toBeInTheDocument()
  })
})

describe('PickFields', () => {
  it('adds a new label and removes one', async () => {
    const ctl = control()
    render(<LabelsField ctl={ctl as any} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove label festive' }))
    expect(ctl.patch).toHaveBeenLastCalledWith({ labels: [] }, { labels: [] })
    const box = screen.getByRole('combobox', { name: 'Add a label' })
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: 'gift' } })
    fireEvent.click(await screen.findByRole('option', { name: 'Add label "gift"' }))
    expect(ctl.patch).toHaveBeenLastCalledWith({ labels: ['festive', 'gift'] }, { labels: ['festive', 'gift'] })
  })

  it('adds a component from the project', () => {
    const ctl = control()
    render(<ComponentsField ctl={ctl as any} />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Add a component' }), { target: { value: 'c1' } })
    expect(ctl.patch).toHaveBeenCalledWith({ componentIds: ['c1'] }, { componentIds: ['c1'] })
  })

  it('sets the parent by search, leaving out the issue itself', async () => {
    const ctl = control()
    render(<ParentField ctl={ctl as any} />)
    fireEvent.click(screen.getByRole('button', { name: 'Change parent' }))
    const box = screen.getByRole('combobox', { name: 'Find the parent issue' })
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: 'OPS' } })
    fireEvent.click(await screen.findByRole('option', { name: /OPS-5/ }))
    expect(screen.queryByRole('option', { name: /OPS-1/ })).not.toBeInTheDocument()
    expect(ctl.patch).toHaveBeenCalledWith({ parentId: 'e1' }, { parentId: 'e1', parentKey: 'OPS-5' })
  })
})

describe('WatchersReminders', () => {
  it('lists watchers and sets my reminder', async () => {
    render(<WatchersReminders ctl={control({ issue: issue({ watchers: [{ id: 'u2', name: 'Ravi' }] }) }) as any} />)
    expect(screen.getByText('1 watcher')).toBeInTheDocument()
    expect(await screen.findByText('No reminders.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add a reminder' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), { target: { value: 'Call courier' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set reminder' }))
    expect(await screen.findByText('Call courier')).toBeInTheDocument()
    const body = JSON.parse(fetchMock.mock.calls.find(([, i]) => i?.method === 'POST')![1].body)
    expect(body.note).toBe('Call courier')
    expect(new Date(body.remindAt).getTime()).toBeGreaterThan(Date.now())
  })

  it('refuses a time in the past', async () => {
    render(<WatchersReminders ctl={control() as any} />)
    fireEvent.click(screen.getByRole('button', { name: 'Add a reminder' }))
    fireEvent.change(screen.getByLabelText('When'), { target: { value: '2020-01-01T10:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set reminder' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Pick a time in the future.', 'error'))
  })
})
