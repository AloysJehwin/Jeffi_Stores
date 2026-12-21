import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { asAdmin, asMember } from '../../_support'
import { issue, json, people, project, sprint } from './_fixtures'

const push = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push }),
  usePathname: () => '/admin/tasks/OPS-1',
  useSearchParams: () => new URLSearchParams(),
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

import IssueDetail from '@admin/app/(admin)/admin/tasks/_components/issue/IssueDetail'
import IssuePage from '@admin/app/(admin)/admin/tasks/_components/issue/IssuePage'

const fetchMock = vi.fn()
let issueRes: () => any
let patchRes: (body: any) => any

describe('IssueDetail', () => {
  beforeEach(() => {
    showToast.mockReset()
    push.mockReset()
    fetchMock.mockReset()
    issueRes = () => json(true, { issue: issue() })
    patchRes = body => json(true, { issue: issue(body) })
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      const u = String(url)
      if (u === '/api/admin/tasks/issues/OPS-1' || u === '/api/admin/tasks/issues/i1') return init?.method === 'PATCH' ? patchRes(JSON.parse(init.body)) : issueRes()
      if (u === '/api/admin/tasks/people') return json(true, { people, me: 'u1' })
      if (u === '/api/admin/tasks/projects/p1') return json(true, { project: project() })
      if (u === '/api/admin/tasks/projects/p1/sprints') return json(true, { sprints: [sprint] })
      if (u.endsWith('/comments')) return json(true, { comments: [] })
      if (u.endsWith('/attachments')) return json(true, { attachments: [] })
      if (u.endsWith('/reminders')) return json(true, { reminders: [] })
      return json(true, {})
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('loads the issue with its details, sections and activity', async () => {
    render(asAdmin(<IssueDetail issueRef="OPS-1" variant="panel" onClose={vi.fn()} />, ['tasks:write']))
    expect(screen.getByLabelText('Loading…')).toHaveAttribute('aria-busy', 'true')
    expect(await screen.findByRole('heading', { name: 'Pack the Diwali orders' })).toBeInTheDocument()
    expect(screen.getByText('Use the gift boxes')).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'Details' })).toBeInTheDocument()
    for (const name of ['Sub-tasks', 'Linked issues', 'Store records', 'Attachments', 'Activity']) expect(screen.getByRole('region', { name })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Status' })).toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'Open full page' })).toHaveAttribute('href', '/admin/tasks/OPS-1')
  })

  it('saves the title optimistically and rolls back with a toast when refused', async () => {
    patchRes = () => json(false, { error: 'Title taken' })
    render(asAdmin(<IssueDetail issueRef="OPS-1" variant="page" />, ['tasks:write']))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Title' }))
    const field = screen.getByRole('textbox', { name: 'Title' })
    fireEvent.change(field, { target: { value: 'Pack every order' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(screen.getByRole('heading', { name: 'Pack every order' })).toBeInTheDocument()
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Title taken', 'error'))
    expect(screen.getByRole('heading', { name: 'Pack the Diwali orders' })).toBeInTheDocument()
    const patch = fetchMock.mock.calls.find(([, i]) => i?.method === 'PATCH')!
    expect(JSON.parse(patch[1].body)).toEqual({ title: 'Pack every order' })
  })

  it('shows the error with a retry, and readers cannot edit', async () => {
    issueRes = () => json(false, { error: 'Issue not found' }, 404)
    const { unmount } = render(asMember(<IssueDetail issueRef="OPS-1" variant="page" />, ['tasks:read']))
    expect(await screen.findByText('Issue not found')).toBeInTheDocument()
    issueRes = () => json(true, { issue: issue() })
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Pack the Diwali orders' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit Title' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete issue' })).not.toBeInTheDocument()
    unmount()
  })
})

describe('IssuePage', () => {
  it('goes back to the list after a delete', async () => {
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      const u = String(url)
      if (u === '/api/admin/tasks/issues/OPS-1') return json(true, { issue: issue() })
      if (u === '/api/admin/tasks/issues/i1' && init?.method === 'DELETE') return json(true, { ok: true })
      return json(true, {})
    })
    vi.stubGlobal('fetch', fetchMock)
    render(asAdmin(<IssuePage issueKey="OPS-1" />, ['tasks:write']))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete issue' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete OPS-1?' })).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/admin/tasks?tab=list'))
  })
})
