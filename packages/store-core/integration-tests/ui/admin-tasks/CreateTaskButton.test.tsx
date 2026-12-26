import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { ReactNode } from 'react'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => toast }))

import CreateTaskButton from '@/components/admin/tasks/CreateTaskButton'
import { CreateIssueDialog } from '@/components/admin/tasks/CreateIssueDialog'
import ShareMenu from '@/components/admin/share/ShareMenu'
import { ShareProvider } from '@/components/admin/share/ShareProvider'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

const ORDER = '11111111-1111-4111-8111-111111111111'
const projects = [
  { id: 'p2', key: 'SUP', name: 'Support', isDefault: false, archivedAt: null },
  { id: 'p1', key: 'OPS', name: null, isDefault: true, archivedAt: null },
]
const people = [{ id: 'me', name: 'Asha Rao' }, { id: 'a2', name: 'Dev Kumar' }]

let calls: { url: string; method: string; body: any }[] = []
beforeEach(() => {
  calls = []
  vi.clearAllMocks()
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined })
    if (url.includes('/tasks/projects')) return new Response(JSON.stringify({ projects }))
    if (url.includes('/tasks/people')) return new Response(JSON.stringify({ people, me: 'me' }))
    if (method === 'POST') return new Response(JSON.stringify({ issue: { id: 'i7', key: 'OPS-7' } }), { status: 201 })
    return new Response('{}')
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const mount = (ui: ReactNode, { scopes = ['tasks:write'], tasks = true } = {}) =>
  render(
    <AdminScopesProvider role="staff" scopes={scopes}>
      <ShareProvider teamBase="/api/admin/team-hub" tasks={tasks}>
        {ui}
      </ShareProvider>
    </AdminScopesProvider>
  )
const posted = () => calls.find(c => c.method === 'POST' && c.url.endsWith('/api/admin/tasks'))?.body

describe('Create task from a record page', () => {
  it('stays hidden outside the store admin or without tasks:write', () => {
    mount(<CreateTaskButton record={{ kind: 'order', id: ORDER }} title="#1042" />, { tasks: false })
    expect(screen.queryByRole('button', { name: 'Create task' })).toBeNull()
    cleanup()
    mount(<CreateTaskButton record={{ kind: 'order', id: ORDER }} title="#1042" />, { scopes: ['tasks:read'] })
    expect(screen.queryByRole('button', { name: 'Create task' })).toBeNull()
  })

  it('links the order, prefills the title and creates in the default project', async () => {
    mount(<CreateTaskButton record={{ kind: 'order', id: ORDER }} title="#1042" />)
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }))
    expect(await screen.findByRole('dialog')).toBeTruthy()
    expect(screen.getByText('Linked to')).toBeTruthy()
    const title = screen.getByLabelText(/Title/) as HTMLInputElement
    expect(title.value).toBe('Order #1042')
    fireEvent.change(title, { target: { value: 'Order #1042 call the courier' } })
    await waitFor(() => expect(calls.some(c => c.url.includes('/tasks/projects'))).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(posted()).toBeTruthy())
    expect(posted()).toMatchObject({ projectId: 'p1', type: 'task', title: 'Order #1042 call the courier', priority: 'medium', records: [{ kind: 'order', id: ORDER }] })
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('OPS-7 created', expect.anything()))
  })

  it('makes a customer link the issue customer, and the link can be removed', async () => {
    mount(<CreateIssueDialog open onClose={() => {}} prefill={{ title: 'Call back', record: { kind: 'customer', id: 'u1', label: 'Asha' } }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(posted()).toBeTruthy())
    expect(posted().customerId).toBe('u1')
    expect(posted().records).toBeUndefined()
  })

  it('needs a title', async () => {
    mount(<CreateIssueDialog open onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    expect(await screen.findByText('Add a title')).toBeTruthy()
    expect(posted()).toBeUndefined()
  })

  it("puts Cancel and Create straight in the sheet's foot, so on phones they fill its lines, and Assign to me is a finger high", async () => {
    mount(<CreateIssueDialog open onClose={() => {}} prefill={{ title: 'x' }} />)
    for (const name of ['Cancel', 'Create']) expect(screen.getByRole('button', { name }).parentElement).toHaveClass('dialog-footer')
    expect((await screen.findByRole('button', { name: 'Assign to me' })).className).toContain('max-md:min-h-control')
  })

  it('offers assign to me once people load', async () => {
    mount(<CreateIssueDialog open onClose={() => {}} prefill={{ title: 'x' }} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Assign to me' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(posted()?.assigneeId).toBe('me'))
  })

  it('sits beside Share on record pages, and on pages that ask for it', () => {
    mount(<ShareMenu record={{ kind: 'invoice', id: ORDER }} title="INV-9" />)
    expect(screen.getByRole('button', { name: 'Create task' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Share' })).toBeTruthy()
    cleanup()
    mount(<ShareMenu title="Offers" />)
    expect(screen.queryByRole('button', { name: 'Create task' })).toBeNull()
    cleanup()
    mount(<ShareMenu title="Diwali offer" task />)
    expect(screen.getByRole('button', { name: 'Create task' })).toBeTruthy()
  })
})
