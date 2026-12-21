import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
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

import ProjectsSettings from '@admin/app/(admin)/admin/tasks/_components/settings/ProjectsSettings'

const json = (ok: boolean, body: unknown = {}) => ({ ok, json: async () => body })
const project = (id: string, over: Record<string, unknown> = {}) =>
  ({ id, key: id.toUpperCase(), name: null, description: null, leadId: null, defaultAssigneeId: null, isDefault: false, archivedAt: null, statuses: [], transitions: {}, components: [], ...over }) as any
const projects = [
  project('ops', { isDefault: true, leadId: 'u1' }),
  project('web', { name: 'Web', description: 'The storefront', defaultAssigneeId: 'u2' }),
  project('old', { name: 'Old', archivedAt: '2026-01-01T00:00:00Z', leadId: 'gone' }),
]
const people = [
  { id: 'u1', name: 'Asha' },
  { id: 'u2', name: 'Ravi' },
]
const fetchMock = vi.fn()

describe('ProjectsSettings', () => {
  beforeEach(() => {
    showToast.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('lists every project with its lead, default assignee and badges', () => {
    render(asMember(<ProjectsSettings projects={projects} people={people} onChanged={vi.fn()} />, ['tasks:write']))
    const [, ops, web, old] = screen.getAllByRole('row')
    expect(ops).toHaveTextContent('OPS')
    expect(ops).toHaveTextContent('Operations')
    expect(ops).toHaveTextContent('Default')
    expect(ops).toHaveTextContent('Asha')
    expect(web).toHaveTextContent('The storefront')
    expect(web).toHaveTextContent('Ravi')
    expect(old).toHaveTextContent('Archived')
    expect(old).toHaveTextContent('Former team member')
    expect(within(ops).queryByRole('button', { name: /^Archive/ })).toBeNull()
    expect(within(ops).queryByRole('button', { name: /default project/ })).toBeNull()
    expect(within(old).queryByRole('button', { name: /default project/ })).toBeNull()
  })

  it('makes a project the default and archives another', async () => {
    const onChanged = vi.fn()
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => json(true, { project: project('web', JSON.parse(String(init.body))) }))
    render(asMember(<ProjectsSettings projects={projects} people={people} onChanged={onChanged} />, ['tasks:write']))
    fireEvent.click(screen.getByRole('button', { name: 'Make Web the default project' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Web is now the default project', 'success'))
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/tasks/projects/web')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ isDefault: true })
    fireEvent.click(screen.getByRole('button', { name: 'Restore Old' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ archived: false })
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2))
  })

  it('shows a refused change in a toast', async () => {
    fetchMock.mockResolvedValue(json(false, { error: 'The default project cannot be archived' }))
    const onChanged = vi.fn()
    render(asMember(<ProjectsSettings projects={projects} people={people} onChanged={onChanged} />, ['tasks:write']))
    fireEvent.click(screen.getByRole('button', { name: 'Archive Web' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('The default project cannot be archived', 'error'))
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('opens the project form to create or edit', () => {
    render(asMember(<ProjectsSettings projects={projects} people={people} onChanged={vi.fn()} />, ['tasks:write']))
    fireEvent.click(screen.getByRole('button', { name: 'New project' }))
    expect(screen.getByRole('dialog', { name: 'New project' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit Web' }))
    expect(screen.getByRole('dialog', { name: 'Edit Web' })).toBeInTheDocument()
  })
})
