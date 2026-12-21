import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { asAdmin, asMember } from '../_support'

const replace = vi.fn()
let sp = new URLSearchParams()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/tasks',
  useSearchParams: () => sp,
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange, placeholder }: any) => (
    <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      {placeholder && <option value="">{placeholder}</option>}
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import BacklogClient from '@admin/app/(admin)/admin/tasks/_components/backlog/BacklogClient'

const card = (id: string, n: number, sprintId: string | null, over: Record<string, unknown> = {}) => ({
  id,
  key: `OPS-${n}`,
  projectId: 'p1',
  number: n,
  type: 'task',
  title: `Issue ${id}`,
  statusId: 'todo',
  statusCategory: 'todo',
  priority: 'medium',
  assignee: null,
  parentId: null,
  parentKey: null,
  sprintId,
  rank: n,
  labels: [],
  dueDate: null,
  storyPoints: 2,
  subtasks: { total: 0, done: 0 },
  commentCount: 0,
  customer: null,
  autoCreated: false,
  sourceKind: null,
  updatedAt: '2026-06-01T00:00:00Z',
  ...over,
})
const sprint = (id: string, name: string, state: string, issues: any[]) => ({ id, projectId: 'p1', name, goal: null, state, startDate: null, endDate: null, startedAt: null, completedAt: null, issues })
const payload = () => ({
  project: { id: 'p1', key: 'OPS', name: null, isDefault: true, archivedAt: null, transitions: {}, components: [], statuses: [{ id: 'todo', key: 'todo', name: null, category: 'todo', position: 0, wipLimit: null, color: null }] },
  sprints: [sprint('sp2', 'Sprint 6', 'planned', []), sprint('sp1', 'Sprint 5', 'active', [card('a', 1, 'sp1', { statusCategory: 'done' }), card('b', 2, 'sp1')])],
  backlog: [card('c', 3, null), card('d', 4, null), card('e', 5, null, { assignee: { id: 'u1', name: 'Asha' } })],
  people: [{ id: 'u1', name: 'Asha' }],
})
const json = (ok: boolean, body: unknown = {}) => ({ ok, json: async () => body })
const fetchMock = vi.fn()
let backlogRes: () => any
let moveRes: () => any
const calls = (part: string) => fetchMock.mock.calls.filter(([u]) => String(u).includes(part))
const region = (name: string) => screen.getByRole('region', { name })

describe('BacklogClient', () => {
  beforeEach(() => {
    sp = new URLSearchParams()
    showToast.mockReset()
    backlogRes = () => json(true, payload())
    moveRes = () => json(true, { issue: card('c', 3, 'sp2') })
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string) => {
      const u = String(url)
      if (u.startsWith('/api/admin/tasks/backlog')) return backlogRes()
      if (u === '/api/admin/tasks/projects') return json(true, { projects: [] })
      if (u.includes('/move')) return moveRes()
      if (u === '/api/admin/tasks/bulk') return json(true, { updated: 3 })
      return json(true, {})
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('lists the active sprint, then planned ones, then the backlog, with their actions', async () => {
    render(asAdmin(<BacklogClient />))
    await screen.findByText('Issue c')
    const names = screen.getAllByRole('region').map(r => r.getAttribute('aria-label'))
    expect(names).toEqual(['Sprint 5', 'Sprint 6', 'Backlog'])
    const active = region('Sprint 5')
    expect(within(active).getByText('Active')).toBeInTheDocument()
    expect(within(active).getByText('2 issues · 4 points')).toBeInTheDocument()
    expect(within(active).getByRole('button', { name: 'Complete sprint' })).toBeEnabled()
    const planned = region('Sprint 6')
    expect(within(planned).getByRole('button', { name: 'Start sprint' })).toBeDisabled()
    expect(within(planned).getByRole('button', { name: 'Delete sprint' })).toBeInTheDocument()
    expect(within(planned).getByText('Plan this sprint: drag issues here from the backlog.')).toBeInTheDocument()
    expect(within(region('Backlog')).getByRole('button', { name: 'Create sprint' })).toBeInTheDocument()
    expect(within(region('Backlog')).getByText('3 issues · 6 points')).toBeInTheDocument()
  })

  it('gives readers the sprints without selection, Move to or sprint actions', async () => {
    render(asMember(<BacklogClient />, ['tasks:read']))
    expect(await screen.findByText('Issue c')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Select OPS-3' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Move OPS-3' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create sprint' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Complete sprint' })).not.toBeInTheDocument()
  })

  it('"Move to" a sprint is optimistic and rolls back when the server refuses', async () => {
    let answer!: (v: unknown) => void
    moveRes = () => new Promise(r => (answer = r))
    render(asMember(<BacklogClient />, ['tasks:write']))
    fireEvent.click(await screen.findByRole('button', { name: 'Move OPS-3' }))
    expect(screen.getByRole('menuitem', { name: 'Top of backlog' })).toBeDisabled()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sprint 6' }))
    await waitFor(() => expect(within(region('Sprint 6')).getByText('Issue c')).toBeInTheDocument())
    expect(calls('/move')[0][0]).toBe('/api/admin/tasks/issues/c/move')
    expect(JSON.parse(calls('/move')[0][1].body)).toEqual({ sprintId: 'sp2', beforeId: null, afterId: null })
    answer(json(false, {}))
    await waitFor(() => expect(within(region('Backlog')).getByText('Issue c')).toBeInTheDocument())
    expect(within(region('Sprint 6')).queryByText('Issue c')).not.toBeInTheDocument()
    expect(showToast).toHaveBeenCalledWith('Could not move the issue.', 'error')
  })

  it('moves to the bottom of the backlog with the last row as its neighbour', async () => {
    moveRes = () => json(true, { issue: card('b', 2, null) })
    render(asAdmin(<BacklogClient />))
    fireEvent.click(await screen.findByRole('button', { name: 'Move OPS-2' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Bottom of backlog' }))
    await waitFor(() => expect(within(region('Backlog')).getByText('Issue b')).toBeInTheDocument())
    expect(JSON.parse(calls('/move')[0][1].body)).toEqual({ sprintId: null, beforeId: 'e', afterId: null })
  })

  it('shift-click selects a range and the bulk bar moves it to a sprint', async () => {
    render(asAdmin(<BacklogClient />))
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select OPS-3' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select OPS-5' }), { shiftKey: true })
    expect(screen.getByRole('checkbox', { name: 'Select OPS-4' })).toBeChecked()
    const bar = screen.getByRole('region', { name: 'Selected issues' })
    expect(bar).toHaveTextContent('3 selected')
    fireEvent.change(within(bar).getByRole('combobox', { name: 'Move to…' }), { target: { value: 'sp1' } })
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('3 issues updated', 'success'))
    expect(JSON.parse(calls('/bulk')[0][1].body)).toEqual({ ids: ['c', 'd', 'e'], action: 'sprint', value: 'sp1' })
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Selected issues' })).not.toBeInTheDocument())
    await waitFor(() => expect(calls('/api/admin/tasks/backlog')).toHaveLength(2))
  })

  it('creates a sprint and deletes an empty planned one after asking', async () => {
    render(asAdmin(<BacklogClient />))
    fireEvent.click(within(await screen.findByRole('region', { name: 'Backlog' })).getByRole('button', { name: 'Create sprint' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Sprint created', 'success'))
    expect(calls('/projects/p1/sprints')[0][1].method).toBe('POST')

    fireEvent.click(within(region('Sprint 6')).getByRole('button', { name: 'Delete sprint' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete Sprint 6?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete sprint' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Sprint deleted', 'success'))
    const del = calls('/sprints/sp2').find(([, i]) => i?.method === 'DELETE')
    expect(del?.[0]).toBe('/api/admin/tasks/sprints/sp2')
  })

  it('opens the complete dialog for the active sprint', async () => {
    render(asAdmin(<BacklogClient />))
    fireEvent.click(within(await screen.findByRole('region', { name: 'Sprint 5' })).getByRole('button', { name: 'Complete sprint' }))
    const dialog = await screen.findByRole('dialog', { name: 'Complete Sprint 5' })
    expect(within(dialog).getByText('issue done')).toBeInTheDocument()
    expect(within(dialog).getByRole('combobox', { name: 'Move open issues to' })).toHaveValue('sp2')
  })

  it('search filters the rows at once and asks the server after a pause', async () => {
    render(asAdmin(<BacklogClient />))
    const box = await screen.findByRole('combobox', { name: 'Search the backlog' })
    fireEvent.change(box, { target: { value: 'OPS-4' } })
    await waitFor(() => expect(screen.queryByText('Issue c')).not.toBeInTheDocument())
    expect(screen.getAllByText('Issue d').length).toBeGreaterThan(0)
    await waitFor(() => expect(calls('/api/admin/tasks/backlog?q=OPS-4')).toHaveLength(1), { timeout: 2000 })
  })

  it('opens an issue through the URL', async () => {
    render(asAdmin(<BacklogClient />))
    fireEvent.click(await screen.findByRole('button', { name: 'Issue d' }))
    expect(replace).toHaveBeenCalledWith('/admin/tasks?issue=OPS-4', { scroll: false })
  })

  it('shows an error with a retry', async () => {
    backlogRes = () => json(false, { error: 'down' })
    render(asAdmin(<BacklogClient />))
    expect(await screen.findByText('Could not load the backlog.')).toBeInTheDocument()
    backlogRes = () => json(true, payload())
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Issue c')).toBeInTheDocument()
  })
})
