import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { asAdmin, asMember } from '../../_support'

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
vi.mock('@/components/admin/kit/list-filters', async orig => ({ ...(await orig<any>()), ListFilters: () => <div>filters</div> }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange, placeholder }: any) => (
    <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import AdminTasksClient from '@admin/app/(admin)/admin/tasks/AdminTasksClient'

const status = (id: string, name: string, category: string) => ({ id, key: null, name, category, position: 0, wipLimit: null, color: null })
const projects = [{ id: 'p1', key: 'OPS', name: null, isDefault: true, archivedAt: null, statuses: [status('s1', 'Waiting', 'todo'), status('s2', 'Packing', 'in_progress')], transitions: {}, components: [] }]
const row = (id: string, key: string, title: string, over: Record<string, unknown> = {}) => ({ id, key, type: 'task', title, statusId: 's1', statusCategory: 'todo', projectId: 'p1', priority: 'medium', status: 'pending', due_date: null, assigned_to: null, assigned_username: null, ...over })
const tasks = [row('t1', 'OPS-1', 'Call back customer', { statusId: 's2', statusCategory: 'in_progress', assigned_to: 'u1', assigned_username: 'Asha' }), row('t2', 'OPS-2', 'Send brochure'), row('t3', 'OPS-3', 'Old chore')]
const json = (ok: boolean, body: unknown = {}) => ({ ok, status: ok ? 200 : 400, json: async () => body })
const fetchMock = vi.fn()
let bulkRes: (body: any) => any
const listCalls = () => fetchMock.mock.calls.filter(([u]) => /^\/api\/admin\/tasks\?/.test(String(u)))
const bulkCalls = () => fetchMock.mock.calls.filter(([u]) => String(u) === '/api/admin/tasks/bulk')

describe('AdminTasksClient', () => {
  afterEach(() => vi.useRealTimers())
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 5, 15, 12))
    sp = new URLSearchParams('tab=list')
    window.history.replaceState(null, '', '/admin/tasks?tab=list')
    replace.mockReset()
    showToast.mockReset()
    vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
    bulkRes = body => json(true, { updated: body.ids.length })
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      const u = String(url)
      if (u === '/api/admin/tasks/projects') return json(true, { projects })
      if (u === '/api/admin/tasks/projects/p1/sprints') return json(true, { sprints: [{ id: 'sp1', projectId: 'p1', name: 'Sprint 4', state: 'active' }] })
      if (u === '/api/admin/tasks/people') return json(true, { people: [{ id: 'u1', name: 'Asha' }], me: 'u1' })
      if (u === '/api/admin/tasks/bulk') return bulkRes(JSON.parse(init.body))
      return json(true, { tasks, total: 3, totalPages: 1 })
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('lists issues with the workflow status and asks for every task by default', async () => {
    render(asAdmin(<AdminTasksClient />, ['tasks:read']))
    await screen.findAllByText('Call back customer')
    const table = screen.getByRole('table')
    expect(within(table).getByText('Call back customer')).toBeInTheDocument()
    await waitFor(() => expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Packing'))
    expect(screen.getByText('3 issues')).toBeInTheDocument()
    const url = String(listCalls()[0][0])
    expect(url).toContain('scope=all')
    expect(url).toContain('status=all')
    expect(url).toContain('page=1')
  })

  it('opens a row in the side panel without leaving the list', async () => {
    render(asAdmin(<AdminTasksClient />, ['tasks:read']))
    await screen.findAllByText('Send brochure')
    fireEvent.click(within(screen.getByRole('table')).getByText('Send brochure'))
    expect(replace).toHaveBeenCalledWith('/admin/tasks?tab=list&issue=OPS-2', { scroll: false })
  })

  it('reloads when the panel closes', async () => {
    sp = new URLSearchParams('tab=list&issue=OPS-1')
    const { rerender } = render(asAdmin(<AdminTasksClient />, ['tasks:read']))
    await screen.findByRole('table')
    expect(listCalls()).toHaveLength(1)
    sp = new URLSearchParams('tab=list')
    rerender(asAdmin(<AdminTasksClient />, ['tasks:read']))
    await waitFor(() => expect(listCalls()).toHaveLength(2))
  })

  it('bulk-changes the status of selected issues, then reloads', async () => {
    render(asAdmin(<AdminTasksClient />, ['tasks:write']))
    await screen.findAllByText('Call back customer')
    const table = screen.getByRole('table')
    fireEvent.click(within(table).getByRole('checkbox', { name: 'Select OPS-1' }))
    fireEvent.click(within(table).getByRole('checkbox', { name: 'Select OPS-3' }), { shiftKey: true })
    const bar = screen.getByRole('region', { name: 'Selected issues' })
    expect(bar).toHaveTextContent('3 selected')
    await waitFor(() => expect(within(bar).getByRole('combobox', { name: 'Status…' }).querySelectorAll('option').length).toBe(3))
    fireEvent.change(within(bar).getByRole('combobox', { name: 'Status…' }), { target: { value: 's2' } })
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('3 issues updated', 'success'))
    expect(JSON.parse(bulkCalls()[0][1].body)).toEqual({ ids: ['t1', 't2', 't3'], action: 'status', value: 's2' })
    await waitFor(() => expect(listCalls()).toHaveLength(2))
    expect(screen.queryByRole('region', { name: 'Selected issues' })).not.toBeInTheDocument()
  })

  it('says when only some issues changed', async () => {
    bulkRes = () => json(true, { updated: 1 })
    render(asAdmin(<AdminTasksClient />, ['tasks:write']))
    await screen.findAllByText('Call back customer')
    const table = screen.getByRole('table')
    fireEvent.click(within(table).getByRole('checkbox', { name: 'Select all shown issues' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Priority…' }), { target: { value: 'high' } })
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('1 of 3 updated. The others are in another project or their workflow does not allow it.', 'info'))
  })

  it('gives readers no selection', async () => {
    render(asMember(<AdminTasksClient />, ['tasks:read']))
    await screen.findAllByText('Call back customer')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it('an empty search offers to clear it', async () => {
    sp = new URLSearchParams('tab=list&search=zzz')
    fetchMock.mockImplementation(async (url: string) => (/^\/api\/admin\/tasks\?/.test(String(url)) ? json(true, { tasks: [], total: 0 }) : json(true, {})))
    render(asAdmin(<AdminTasksClient />))
    expect(await screen.findByText('No issues match "zzz".')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(replace).toHaveBeenCalledWith(expect.not.stringContaining('search='), { scroll: false })
  })
})
