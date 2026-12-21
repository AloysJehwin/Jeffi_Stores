import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asMember } from '../_support'

const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange }: any) => (
    <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))
vi.mock('@/components/ui/DatePicker', () => ({
  default: ({ value, onChange, 'aria-label': label }: any) => <input aria-label={label} value={value} onChange={e => onChange(e.target.value)} />,
  formatDisplay: (v: string) => v,
}))

import { CompleteSprintDialog, SprintFormDialog } from '@admin/app/(admin)/admin/tasks/_components/backlog/SprintDialogs'

const sprint = (over: Record<string, unknown> = {}) =>
  ({ id: 'sp1', projectId: 'p1', name: 'Sprint 5', goal: null, state: 'planned', startDate: null, endDate: null, startedAt: null, completedAt: null, ...over }) as any
const res = (status: number, body: unknown = {}) => ({ ok: status < 300, status, json: async () => body })
const fetchMock = vi.fn()
const call = (i: number) => ({ url: fetchMock.mock.calls[i][0], method: fetchMock.mock.calls[i][1].method, body: JSON.parse(fetchMock.mock.calls[i][1].body) })

describe('SprintDialogs', () => {
  afterEach(() => vi.useRealTimers())
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 5, 15, 12))
    showToast.mockReset()
    fetchMock.mockReset()
    fetchMock.mockResolvedValue(res(200, {}))
    vi.stubGlobal('fetch', fetchMock)
  })

  it('start: defaults to today plus two weeks and starts the sprint', async () => {
    const onDone = vi.fn()
    render(asMember(<SprintFormDialog mode="start" sprint={sprint()} onClose={vi.fn()} onDone={onDone} />, ['tasks:write']))
    expect(screen.getByRole('dialog', { name: 'Start sprint' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /^Sprint name/ })).toHaveValue('Sprint 5')
    expect(screen.getByRole('textbox', { name: 'Start date' })).toHaveValue('2026-06-15')
    expect(screen.getByRole('textbox', { name: 'End date' })).toHaveValue('2026-06-29')
    fireEvent.change(screen.getByRole('textbox', { name: 'Sprint goal' }), { target: { value: 'Ship checkout' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(call(0)).toEqual({ url: '/api/admin/tasks/sprints/sp1/start', method: 'POST', body: { startDate: '2026-06-15', endDate: '2026-06-29', goal: 'Ship checkout' } })
    expect(showToast).toHaveBeenCalledWith('Sprint 5 started', 'success')
  })

  it('start: a renamed sprint is saved first; a 409 says another sprint is active', async () => {
    fetchMock.mockResolvedValueOnce(res(200, {})).mockResolvedValueOnce(res(409, { error: 'conflict' }))
    const onDone = vi.fn()
    render(asMember(<SprintFormDialog mode="start" sprint={sprint()} onClose={vi.fn()} onDone={onDone} />, ['tasks:write']))
    fireEvent.change(screen.getByRole('textbox', { name: /^Sprint name/ }), { target: { value: 'Launch week' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Another sprint is already active in this project.', 'error'))
    expect(call(0)).toEqual({ url: '/api/admin/tasks/sprints/sp1', method: 'PATCH', body: { name: 'Launch week' } })
    expect(call(1).url).toBe('/api/admin/tasks/sprints/sp1/start')
    expect(onDone).not.toHaveBeenCalled()
  })

  it('edit: checks the name and the dates, then saves', async () => {
    const onDone = vi.fn()
    render(asMember(<SprintFormDialog mode="edit" sprint={sprint({ goal: 'Old goal', startDate: '2026-06-10', endDate: '2026-06-24' })} onClose={vi.fn()} onDone={onDone} />, ['tasks:write']))
    expect(screen.getByRole('dialog', { name: 'Edit sprint' })).toBeInTheDocument()
    const save = screen.getByRole('button', { name: 'Save' })
    fireEvent.change(screen.getByRole('textbox', { name: /^Sprint name/ }), { target: { value: ' ' } })
    expect(screen.getByText('Give the sprint a name.')).toBeInTheDocument()
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByRole('textbox', { name: /^Sprint name/ }), { target: { value: 'Sprint 5b' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'End date' }), { target: { value: '2026-06-01' } })
    expect(screen.getByText('The end date must be on or after the start date.')).toBeInTheDocument()
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByRole('textbox', { name: 'End date' }), { target: { value: '2026-06-30' } })
    fireEvent.click(save)
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(call(0)).toEqual({ url: '/api/admin/tasks/sprints/sp1', method: 'PATCH', body: { name: 'Sprint 5b', goal: 'Old goal', startDate: '2026-06-10', endDate: '2026-06-30' } })
    expect(showToast).toHaveBeenCalledWith('Sprint saved', 'success')
  })

  it('complete: shows done and open counts and sends the open issues where chosen', async () => {
    fetchMock.mockResolvedValue(res(200, { moved: 2 }))
    const onDone = vi.fn()
    const issues = [{ id: '1', statusCategory: 'done' }, { id: '2', statusCategory: 'todo' }, { id: '3', statusCategory: 'in_progress' }] as any[]
    render(asMember(<CompleteSprintDialog sprint={sprint({ state: 'active' })} issues={issues} planned={[sprint({ id: 'sp2', name: 'Sprint 6' })]} onClose={vi.fn()} onDone={onDone} />, ['tasks:write']))
    expect(screen.getByRole('dialog', { name: 'Complete Sprint 5' })).toBeInTheDocument()
    expect(screen.getByText('issue done').previousSibling).toHaveTextContent('1')
    expect(screen.getByText('issues still open').previousSibling).toHaveTextContent('2')
    const where = screen.getByRole('combobox', { name: 'Move open issues to' })
    expect(where).toHaveValue('sp2')
    expect([...where.querySelectorAll('option')].map(o => o.textContent)).toEqual(['Backlog', 'Sprint 6', 'A new sprint'])
    fireEvent.change(where, { target: { value: 'new' } })
    fireEvent.click(screen.getByRole('button', { name: 'Complete sprint' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(call(0)).toEqual({ url: '/api/admin/tasks/sprints/sp1/complete', method: 'POST', body: { moveTo: 'new' } })
    expect(showToast).toHaveBeenCalledWith('Sprint completed. 2 open issues moved.', 'success')
  })

  it('complete: nothing to move when every issue is done', () => {
    render(asMember(<CompleteSprintDialog sprint={sprint({ state: 'active' })} issues={[{ id: '1', statusCategory: 'done' }] as any[]} planned={[]} onClose={vi.fn()} onDone={vi.fn()} />, ['tasks:write']))
    expect(screen.getByText('Every issue in this sprint is done.')).toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })
})
