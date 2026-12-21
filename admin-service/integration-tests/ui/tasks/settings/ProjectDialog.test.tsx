import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asMember } from '../../_support'

const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange }: any) => (
    <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import ProjectDialog from '@admin/app/(admin)/admin/tasks/_components/settings/ProjectDialog'

const json = (ok: boolean, body: unknown = {}) => ({ ok, json: async () => body })
const people = [
  { id: 'u1', name: 'Asha' },
  { id: 'u2', name: 'Ravi' },
]
const project = (over: Record<string, unknown> = {}) =>
  ({ id: 'p1', key: 'OPS', name: null, description: null, leadId: null, defaultAssigneeId: null, isDefault: true, archivedAt: null, statuses: [], transitions: {}, components: [], ...over }) as any
const fetchMock = vi.fn()
const body = (i = 0) => JSON.parse(fetchMock.mock.calls[i][1].body)

describe('ProjectDialog', () => {
  beforeEach(() => {
    showToast.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('creates a project with an upper-case key, lead and default assignee', async () => {
    const made = project({ id: 'p2', key: 'WEB', name: 'Web shop', isDefault: false })
    fetchMock.mockResolvedValue(json(true, { project: made }))
    const onSaved = vi.fn()
    render(asMember(<ProjectDialog project="new" people={people} onClose={vi.fn()} onSaved={onSaved} />, ['tasks:write']))
    fireEvent.change(screen.getByRole('textbox', { name: /^Key/ }), { target: { value: 'web-2' } })
    expect(screen.getByRole('textbox', { name: /^Key/ })).toHaveValue('WEB2')
    fireEvent.change(screen.getByRole('textbox', { name: /^Key/ }), { target: { value: 'web' } })
    fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: ' Web shop ' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Lead' }), { target: { value: 'u1' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Default assignee' }), { target: { value: 'u2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(made, true))
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/tasks/projects')
    expect(body()).toEqual({ key: 'WEB', name: 'Web shop', description: null, leadId: 'u1', defaultAssigneeId: 'u2' })
    expect(showToast).toHaveBeenCalledWith('Web shop created', 'success')
  })

  it('refuses a bad key or a missing name before calling the server', () => {
    render(asMember(<ProjectDialog project="new" people={people} onClose={vi.fn()} onSaved={vi.fn()} />, ['tasks:write']))
    fireEvent.change(screen.getByRole('textbox', { name: /^Key/ }), { target: { value: '9' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    expect(screen.getByText('Use 2 to 10 capital letters or digits, starting with a letter.')).toBeInTheDocument()
    expect(screen.getByText('Give the project a name.')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('lets the default project go without a name and keeps its key fixed', async () => {
    fetchMock.mockResolvedValue(json(true, { project: project() }))
    const onSaved = vi.fn()
    render(asMember(<ProjectDialog project={project({ name: 'Ops', leadId: 'u1' })} people={people} onClose={vi.fn()} onSaved={onSaved} />, ['tasks:write']))
    expect(screen.getByRole('textbox', { name: /^Key/ })).toBeDisabled()
    expect(screen.getByText('Leave empty to show Operations in each person\'s language.')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(project(), false))
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/tasks/projects/p1')
    expect(fetchMock.mock.calls[0][1].method).toBe('PATCH')
    expect(body()).toEqual({ name: null, description: null, leadId: 'u1', defaultAssigneeId: null })
  })

  it('shows the server error in a toast', async () => {
    fetchMock.mockResolvedValue(json(false, { error: 'That key is taken' }))
    const onSaved = vi.fn()
    render(asMember(<ProjectDialog project="new" people={people} onClose={vi.fn()} onSaved={onSaved} />, ['tasks:write']))
    fireEvent.change(screen.getByRole('textbox', { name: /^Key/ }), { target: { value: 'OPS' } })
    fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: 'Again' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('That key is taken', 'error'))
    expect(onSaved).not.toHaveBeenCalled()
  })
})
