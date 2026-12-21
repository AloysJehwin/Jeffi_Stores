import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'

vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange, placeholder, disabled }: any) => (
    <select aria-label={ariaLabel} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.group ? `${o.group}: ${o.label}` : o.label}</option>)}
    </select>
  ),
}))

import ListBulkBar from '@admin/app/(admin)/admin/tasks/_components/list/ListBulkBar'

const status = (id: string, name: string, position: number) => ({ id, key: null, name, category: 'todo', position, wipLimit: null, color: null })
const projects = [
  { id: 'p1', key: 'OPS', name: 'Operations', statuses: [status('s2', 'Doing', 1), status('s1', 'To do', 0)], transitions: {}, components: [] },
  { id: 'p2', key: 'MKT', name: 'Marketing', statuses: [status('s3', 'Draft', 0)], transitions: {}, components: [] },
] as any[]
const sprints = [{ id: 'sp1', projectId: 'p1', name: 'Sprint 4', state: 'active' }, { id: 'sp0', projectId: 'p1', name: 'Old', state: 'closed' }] as any[]
const fetchMock = vi.fn()

const setup = () => {
  const props = { count: 2, projects, sprints, people: [{ id: 'u1', name: 'Asha' }], onRun: vi.fn(), onClear: vi.fn() }
  render(<ListBulkBar {...props} />)
  return props
}
const texts = (el: HTMLElement) => [...el.querySelectorAll('option')].map(o => o.textContent)

describe('ListBulkBar', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ labels: ['fragile'] }) })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('assigns, moves status, priority and sprint for the selection', () => {
    const p = setup()
    expect(screen.getByRole('region', { name: 'Selected issues' })).toHaveTextContent('2 selected')
    fireEvent.change(screen.getByRole('combobox', { name: 'Assign to…' }), { target: { value: 'none' } })
    expect(p.onRun).toHaveBeenLastCalledWith('assign', null)
    fireEvent.change(screen.getByRole('combobox', { name: 'Assign to…' }), { target: { value: 'u1' } })
    expect(p.onRun).toHaveBeenLastCalledWith('assign', 'u1')
    const status = screen.getByRole('combobox', { name: 'Status…' })
    expect(texts(status)).toEqual(['Status…', 'Operations: To do', 'Operations: Doing', 'Marketing: Draft'])
    fireEvent.change(status, { target: { value: 's2' } })
    expect(p.onRun).toHaveBeenLastCalledWith('status', 's2')
    fireEvent.change(screen.getByRole('combobox', { name: 'Priority…' }), { target: { value: 'urgent' } })
    expect(p.onRun).toHaveBeenLastCalledWith('priority', 'urgent')
    const sprint = screen.getByRole('combobox', { name: 'Sprint…' })
    expect(texts(sprint)).toEqual(['Sprint…', 'Backlog', 'Operations: Sprint 4'])
    fireEvent.change(sprint, { target: { value: 'backlog' } })
    expect(p.onRun).toHaveBeenLastCalledWith('sprint', null)
  })

  it('adds and removes labels from the attached search', async () => {
    const p = setup()
    const add = screen.getByRole('combobox', { name: 'Add label…' })
    fireEvent.focus(add)
    fireEvent.change(add, { target: { value: 'gift' } })
    fireEvent.click(await screen.findByRole('option', { name: 'Add label "gift"' }))
    expect(p.onRun).toHaveBeenLastCalledWith('labels_add', ['gift'])
    const remove = screen.getByRole('combobox', { name: 'Remove label…' })
    fireEvent.focus(remove)
    fireEvent.change(remove, { target: { value: 'fra' } })
    fireEvent.click(await screen.findByRole('option', { name: 'fragile' }))
    expect(p.onRun).toHaveBeenLastCalledWith('labels_remove', ['fragile'])
  })

  it('asks before deleting and clears the selection', () => {
    const p = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete 2 issues?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(p.onRun).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    expect(p.onRun).toHaveBeenCalledWith('delete', null)
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(p.onClear).toHaveBeenCalled()
  })
})
