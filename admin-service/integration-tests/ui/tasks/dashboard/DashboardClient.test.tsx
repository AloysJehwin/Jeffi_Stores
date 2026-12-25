import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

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
vi.mock('@/components/ui/DatePicker', () => ({ default: () => null, formatDisplay: (v: string) => v }))

import DashboardClient from '@admin/app/(admin)/admin/tasks/_components/dashboard/DashboardClient'
import DashboardSettingsAction from '@admin/app/(admin)/admin/tasks/_components/dashboard/DashboardSettingsAction'

const json = (ok: boolean, body: unknown = {}) => ({ ok, json: async () => body })
const card = { id: 'i1', key: 'OPS-1', type: 'task', title: 'Pack the order', statusId: 's1', statusCategory: 'todo', priority: 'high', dueDate: null }
const payload = () => ({ assigned: [card], dueSoon: [], overdue: [], createdResolved: [], burndown: null, workload: [], statusPie: [], activity: [] })
const projects = [{ id: 'p1', key: 'OPS', name: null, isDefault: true, archivedAt: null, statuses: [{ id: 's1', key: 'todo', name: null, category: 'todo', position: 0 }], transitions: {}, components: [] }]
const fetchMock = vi.fn()
let prefs: unknown
let dashboardRes: () => any
let patchRes: () => any
const calls = (part: string, method = 'GET') => fetchMock.mock.calls.filter(([u, init]) => String(u).includes(part) && (init?.method ?? 'GET') === method)

describe('DashboardClient', () => {
  beforeEach(() => {
    sp = new URLSearchParams()
    replace.mockReset()
    showToast.mockReset()
    prefs = { dashboard: { gadgets: ['assigned', 'activity'], projectId: null } }
    dashboardRes = () => json(true, payload())
    patchRes = () => json(true, {})
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/admin/tasks/preferences')) return init?.method === 'PATCH' ? patchRes() : json(true, prefs)
      if (url.startsWith('/api/admin/tasks/projects')) return json(true, { projects })
      if (url.startsWith('/api/admin/tasks/dashboard')) return dashboardRes()
      return json(false, {})
    })
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('shows the saved gadgets for all projects over the last 30 days', async () => {
    render(<DashboardClient />)
    expect(await screen.findByRole('button', { name: 'Pack the order' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Assigned to me' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Recent activity' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Workload' })).toBeNull()
    expect(screen.getByText('All projects · last 30 days')).toBeInTheDocument()
    expect(calls('/api/admin/tasks/dashboard')[0][0]).toBe('/api/admin/tasks/dashboard?days=30')
  })

  it('reads the saved period', async () => {
    prefs = { dashboard: { gadgets: ['assigned'], projectId: null, days: 7 } }
    render(<DashboardClient />)
    await waitFor(() => expect(calls('/api/admin/tasks/dashboard')).toHaveLength(1))
    expect(calls('/api/admin/tasks/dashboard')[0][0]).toBe('/api/admin/tasks/dashboard?days=7')
  })

  it('opens an issue in the side panel without scrolling', async () => {
    render(<DashboardClient />)
    fireEvent.click(await screen.findByRole('button', { name: 'Pack the order' }))
    expect(replace).toHaveBeenCalledWith('/admin/tasks?issue=OPS-1', { scroll: false })
  })

  it('saves gadget changes and puts them back when the preferences refuse', async () => {
    patchRes = () => json(false, { error: 'Preferences are read-only' })
    render(<DashboardClient />)
    await screen.findByRole('button', { name: 'Pack the order' })
    fireEvent.click(screen.getByRole('button', { name: 'Customise dashboard' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Workload' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Preferences are read-only', 'error'))
    const [, init] = calls('/api/admin/tasks/preferences', 'PATCH')[0]
    expect(JSON.parse(init.body)).toEqual({ dashboard: { gadgets: ['assigned', 'activity', 'workload'], projectId: null, days: 30 } })
    expect(screen.queryByRole('heading', { name: 'Workload' })).toBeNull()
  })

  it('opens its settings from the page header row phones fold behind "…", shown on the dashboard tab only', async () => {
    sp = new URLSearchParams('tab=dashboard')
    render(
      <>
        <DashboardSettingsAction />
        <DashboardClient />
      </>
    )
    await screen.findByRole('button', { name: 'Pack the order' })
    const [header] = screen.getAllByRole('button', { name: 'Customise dashboard' })
    expect(header).toHaveAttribute('data-fold-always')
    fireEvent.click(header)
    expect(screen.getByRole('dialog', { name: 'Customise dashboard' })).toBeInTheDocument()
  })

  it('has no header row on the other tabs', () => {
    sp = new URLSearchParams('tab=board')
    const { container } = render(<DashboardSettingsAction />)
    expect(container).toBeEmptyDOMElement()
  })

  it('offers a retry when the dashboard fails to load', async () => {
    dashboardRes = () => json(false, { error: 'Down' })
    render(<DashboardClient />)
    expect(await screen.findByText('Could not load the dashboard.')).toBeInTheDocument()
    dashboardRes = () => json(true, payload())
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('button', { name: 'Pack the order' })).toBeInTheDocument()
  })

  it('invites choosing gadgets when every one is hidden', async () => {
    prefs = { dashboard: { gadgets: [] } }
    render(<DashboardClient />)
    expect(await screen.findByText('Every gadget is hidden')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Choose gadgets' }))
    expect(screen.getByRole('dialog', { name: 'Customise dashboard' })).toBeInTheDocument()
  })
})
