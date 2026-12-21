import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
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
  default: ({ ariaLabel, value, options, onChange }: any) => (
    <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import BoardClient from '@admin/app/(admin)/admin/tasks/_components/board/BoardClient'

const status = (id: string, name: string, category: string, wipLimit: number | null = null) => ({ id, key: null, name, category, position: 0, wipLimit, color: null })
const card = (id: string, n: number, statusId: string, over: Record<string, unknown> = {}) => ({
  id,
  key: `OPS-${n}`,
  projectId: 'p1',
  number: n,
  type: 'task',
  title: `Issue ${id}`,
  statusId,
  statusCategory: statusId === 'doing' ? 'in_progress' : statusId,
  priority: 'medium',
  assignee: null,
  parentId: null,
  parentKey: null,
  sprintId: 'sp1',
  rank: n,
  labels: [],
  dueDate: null,
  storyPoints: null,
  subtasks: { total: 0, done: 0 },
  commentCount: 0,
  customer: null,
  autoCreated: false,
  sourceKind: null,
  updatedAt: '2026-06-01T00:00:00Z',
  ...over,
})
const A = card('a', 1, 'todo', { assignee: { id: 'u1', name: 'Asha' } })
const payload = () => ({
  project: { id: 'p1', key: 'OPS', name: null, isDefault: true, archivedAt: null, transitions: { doing: ['done'] }, statuses: [], components: [] },
  sprint: { id: 'sp1', projectId: 'p1', name: 'Sprint 4', goal: 'Ship the new checkout', state: 'active', startDate: '2026-06-08', endDate: '2026-06-20', startedAt: null, completedAt: null },
  columns: [
    { status: status('todo', 'To do', 'todo'), issues: [A, card('b', 2, 'todo')], total: 2 },
    { status: status('doing', 'Doing', 'in_progress', 1), issues: [card('c', 3, 'doing')], total: 1 },
    { status: status('done', 'Done', 'done'), issues: [], total: 0 },
  ],
  people: [{ id: 'u1', name: 'Asha' }],
  epics: [],
})
const json = (ok: boolean, body: unknown = {}) => ({ ok, json: async () => body })
const fetchMock = vi.fn()
let boardRes: () => any
let moveRes: (body: any) => any

const countOf = (name: string) => screen.getByRole('heading', { name }).parentElement!.querySelector('[aria-label]')!.textContent
const moveCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).includes('/move'))

describe('BoardClient', () => {
  afterEach(() => vi.useRealTimers())
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 5, 15, 12))
    sp = new URLSearchParams('view=board')
    replace.mockReset()
    showToast.mockReset()
    boardRes = () => json(true, payload())
    moveRes = () => json(true, {})
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      const u = String(url)
      if (u.startsWith('/api/admin/tasks/preferences')) return json(true, init?.method === 'PATCH' ? {} : { preferences: { board: { swimlane: 'none', quickFilters: [] } } })
      if (u.startsWith('/api/admin/tasks/projects')) return json(true, { projects: [{ id: 'p1', key: 'OPS', name: null, isDefault: true, archivedAt: null }] })
      if (u.startsWith('/api/admin/tasks/board')) return boardRes()
      if (u.includes('/move')) return moveRes(JSON.parse(init.body))
      return json(true, {})
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('shows the sprint, the workflow columns with counts and WIP, and the cards', async () => {
    render(asAdmin(<BoardClient />))
    expect(await screen.findByText('Sprint 4')).toBeInTheDocument()
    expect(screen.getByText('5 days left')).toBeInTheDocument()
    expect(screen.getByText('Ship the new checkout')).toBeInTheDocument()
    expect(countOf('To do')).toBe('2')
    expect(countOf('Doing')).toBe('1')
    expect(screen.getByLabelText('1 of 1 allowed in this column')).toHaveTextContent('1 / 1')
    expect(screen.getByText('Issue a')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([u]) => String(u) === '/api/admin/tasks/board')).toBe(true)
  })

  it('gives readers the board without Move to or quick create', async () => {
    render(asMember(<BoardClient />, ['tasks:read']))
    expect(await screen.findByText('Issue a')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Move OPS-1' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create issue' })).not.toBeInTheDocument()
  })

  it('moves optimistically through the "Move to" menu and rolls back when the workflow refuses', async () => {
    let answer!: (v: unknown) => void
    moveRes = () => new Promise(r => (answer = r))
    render(asMember(<BoardClient />, ['tasks:write']))
    fireEvent.click(await screen.findByRole('button', { name: 'Move OPS-1' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Done' }))
    await waitFor(() => expect(countOf('Done')).toBe('1'))
    expect(countOf('To do')).toBe('1')
    expect(moveCalls()[0][0]).toBe('/api/admin/tasks/issues/a/move')
    expect(JSON.parse(moveCalls()[0][1].body)).toEqual({ statusId: 'done', beforeId: null, afterId: null })
    answer(json(false, { error: 'Not allowed', code: 'transition' }))
    await waitFor(() => expect(countOf('Done')).toBe('0'))
    expect(countOf('To do')).toBe('2')
    expect(showToast).toHaveBeenCalledWith('The workflow does not allow this move.', 'error')
  })

  it('rolls back and shows the server message on any other failure', async () => {
    moveRes = () => json(false, { error: 'Issue is locked' })
    render(asAdmin(<BoardClient />))
    fireEvent.click(await screen.findByRole('button', { name: 'Move OPS-2' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Top of column' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Issue is locked', 'error'))
    expect(JSON.parse(moveCalls()[0][1].body)).toEqual({ statusId: 'todo', beforeId: null, afterId: 'a' })
    expect(countOf('To do')).toBe('2')
  })

  it('asks before moving into a full column, then sends force', async () => {
    moveRes = body => json(true, { issue: { ...A, statusId: body.statusId, statusCategory: 'in_progress', title: 'Issue a moved' } })
    render(asAdmin(<BoardClient />))
    fireEvent.click(await screen.findByRole('button', { name: 'Move OPS-1' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Doing' }))
    const dialog = await screen.findByRole('dialog', { name: 'Column is full' })
    expect(dialog).toHaveTextContent('Doing already holds its limit of 1 issues.')
    expect(moveCalls()).toHaveLength(0)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move anyway' }))
    expect(await screen.findByText('Issue a moved')).toBeInTheDocument()
    expect(JSON.parse(moveCalls()[0][1].body)).toEqual({ statusId: 'doing', beforeId: null, afterId: 'c', force: true })
    expect(countOf('Doing')).toBe('2')
  })

  it('disables statuses the workflow does not allow and marks the current one', async () => {
    render(asAdmin(<BoardClient />))
    fireEvent.click(await screen.findByRole('button', { name: 'Move OPS-3' }))
    expect(screen.getByRole('menuitem', { name: 'To do' })).toBeDisabled()
    expect(screen.getByRole('menuitem', { name: 'Doing' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('menuitem', { name: 'Done' })).toBeEnabled()
  })

  it('opens the issue panel through the URL, keeping the other params', async () => {
    render(asAdmin(<BoardClient />))
    fireEvent.click(await screen.findByText('Issue b'))
    expect(replace).toHaveBeenCalledWith('/admin/tasks?view=board&issue=OPS-2', { scroll: false })
  })

  it('quick filters: "Only my issues" asks the server, the type filter works on loaded cards', async () => {
    render(asAdmin(<BoardClient />))
    fireEvent.click(await screen.findByRole('button', { name: 'Only my issues' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u) === '/api/admin/tasks/board?mine=1')).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Show issues for Asha' }))
    await waitFor(() => expect(screen.queryByText('Issue b')).not.toBeInTheDocument())
    expect(screen.getByText('Issue a')).toBeInTheDocument()
  })

  it('swimlanes by assignee, saved to the preferences', async () => {
    render(asAdmin(<BoardClient />))
    fireEvent.click(await screen.findByRole('button', { name: 'Filters and display' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Swimlanes' })).getByRole('button', { name: 'Assignee' }))
    expect(await screen.findByRole('button', { name: /Asha/, expanded: true })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Unassigned/, expanded: true })).toBeInTheDocument()
    await waitFor(
      () => {
        const patch = fetchMock.mock.calls.find(([u, i]) => String(u) === '/api/admin/tasks/preferences' && i?.method === 'PATCH')
        expect(patch && JSON.parse(patch[1].body)).toEqual({ board: { swimlane: 'assignee', projectId: null, quickFilters: [] } })
      },
      { timeout: 2000 }
    )
  })

  it('shows an error with a retry when the board cannot load', async () => {
    boardRes = () => json(false, { error: 'down' })
    render(asAdmin(<BoardClient />))
    expect(await screen.findByText('Could not load the board.')).toBeInTheDocument()
    boardRes = () => json(true, payload())
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Issue a')).toBeInTheDocument()
  })

  it('an empty project offers to create the first issue', async () => {
    boardRes = () => json(true, { ...payload(), sprint: null, columns: payload().columns.map(c => ({ ...c, issues: [], total: 0 })) })
    render(asAdmin(<BoardClient />))
    expect(await screen.findByText('No issues in this project yet')).toBeInTheDocument()
    expect(screen.getByText('No active sprint: showing open issues and those done in the last 14 days.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create issue' })).toBeInTheDocument()
  })
})
