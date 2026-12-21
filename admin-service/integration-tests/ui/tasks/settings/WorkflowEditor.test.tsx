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

import WorkflowEditor from '@admin/app/(admin)/admin/tasks/_components/settings/WorkflowEditor'

const json = (ok: boolean, body: unknown = {}) => ({ ok, json: async () => body })
const status = (id: string, category: string, position: number, over: Record<string, unknown> = {}) => ({ id, key: null, name: null, category, position, wipLimit: null, color: null, ...over })
const project = () =>
  ({
    id: 'p1',
    key: 'OPS',
    name: null,
    isDefault: true,
    archivedAt: null,
    statuses: [status('todo', 'todo', 0, { key: 'todo' }), status('doing', 'in_progress', 1, { name: 'Doing' }), status('done', 'done', 2, { key: 'done' })],
    transitions: {},
    components: [],
  }) as any
const fetchMock = vi.fn()
const sent = () => JSON.parse(fetchMock.mock.calls[0][1].body)

describe('WorkflowEditor', () => {
  beforeEach(() => {
    showToast.mockReset()
    fetchMock.mockReset()
    fetchMock.mockResolvedValue(json(true, { project: project() }))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('adds a status and saves the whole workflow', async () => {
    const onSaved = vi.fn()
    render(asMember(<WorkflowEditor project={project()} onSaved={onSaved} />, ['tasks:write']))
    expect(screen.getByRole('button', { name: 'Save workflow' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Add status' }))
    const name = screen.getByRole('textbox', { name: 'Name of status 3' })
    expect(name).toHaveFocus()
    fireEvent.change(name, { target: { value: 'QA' } })
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save workflow' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/tasks/projects/p1/workflow')
    expect(fetchMock.mock.calls[0][1].method).toBe('PUT')
    expect(sent().statuses.map((s: any) => s.id ?? s.tempId)).toEqual(['todo', 'doing', 'new-1', 'done'])
    expect(sent().statuses[2]).toEqual({ tempId: 'new-1', name: 'QA', category: 'in_progress', wipLimit: null, color: null })
    expect(showToast).toHaveBeenCalledWith('Workflow saved', 'success')
  })

  it('blocks saving a new status without a name', () => {
    render(asMember(<WorkflowEditor project={project()} onSaved={vi.fn()} />, ['tasks:write']))
    fireEvent.click(screen.getByRole('button', { name: 'Add status' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save workflow' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Give every new status a name.')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('asks where the issues of a removed status go and sends it along', async () => {
    render(asMember(<WorkflowEditor project={project()} onSaved={vi.fn()} />, ['tasks:write']))
    fireEvent.click(screen.getByRole('button', { name: 'Remove Doing' }))
    expect(screen.getByRole('combobox', { name: 'Move its issues to' })).toHaveValue('todo')
    fireEvent.change(screen.getByRole('combobox', { name: 'Move its issues to' }), { target: { value: 'done' } })
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(screen.queryByRole('textbox', { name: 'Name of status 3' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save workflow' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(sent().moveTo).toEqual({ doing: 'done' })
  })

  it('restricts transitions and discards changes', () => {
    render(asMember(<WorkflowEditor project={project()} onSaved={vi.fn()} />, ['tasks:write']))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Doing may move to any status' }))
    expect(screen.getByRole('checkbox', { name: 'Allow moving from Doing to Done' })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
    expect(screen.getByRole('checkbox', { name: 'Doing may move to any status' })).toBeChecked()
  })

  it('shows the server error in a toast', async () => {
    fetchMock.mockResolvedValue(json(false, { error: 'Statuses with issues need a target' }))
    const onSaved = vi.fn()
    render(asMember(<WorkflowEditor project={project()} onSaved={onSaved} />, ['tasks:write']))
    fireEvent.change(screen.getByRole('textbox', { name: 'Name of status 2' }), { target: { value: 'Building' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save workflow' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Statuses with issues need a target', 'error'))
    expect(onSaved).not.toHaveBeenCalled()
  })
})
