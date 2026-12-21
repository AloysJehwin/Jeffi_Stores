import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asAdmin, asMember } from '../../_support'
import { issue, json } from './_fixtures'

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

import IssuePanelHost, { prefillFrom } from '@admin/app/(admin)/admin/tasks/_components/issue/IssuePanelHost'

const ID = '0b6f1c2e-1111-4222-8333-944455556666'
const fetchMock = vi.fn()
const at = (qs: string) => {
  sp = new URLSearchParams(qs)
  window.history.replaceState(null, '', `/admin/tasks?${qs}`)
}

describe('prefillFrom', () => {
  it('keeps known types, trimmed titles and only uuid ids', () => {
    expect(prefillFrom(new URLSearchParams(`create=1&type=bug&title=%20Fix%20it%20&record=order:${ID}&customer=${ID}&project=${ID}`))).toEqual({
      type: 'bug',
      title: 'Fix it',
      record: { kind: 'order', id: ID },
      customerId: ID,
      projectId: ID,
    })
    expect(prefillFrom(new URLSearchParams('type=chore&record=order:42&customer=7&title=%20'))).toEqual({})
  })
})

describe('IssuePanelHost', () => {
  beforeEach(() => {
    replace.mockReset()
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string) => (String(url) === '/api/admin/tasks/issues/OPS-1' ? json(true, { issue: issue() }) : json(true, {})))
    vi.stubGlobal('fetch', fetchMock)
  })

  it('opens ?issue= in the side panel and closes it without leaving the page', async () => {
    at('tab=list&issue=OPS-1')
    render(asAdmin(<IssuePanelHost />, ['tasks:read']))
    const panel = screen.getByRole('dialog', { name: 'Issue OPS-1' })
    expect(panel).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Pack the Diwali orders' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(replace).toHaveBeenCalledWith('/admin/tasks?tab=list', { scroll: false })
  })

  it('opens the create dialog for writers only', async () => {
    at('tab=list&create=1&title=Call%20back')
    const { unmount } = render(asMember(<IssuePanelHost />, ['tasks:read']))
    expect(screen.queryByRole('dialog', { name: 'Create task' })).not.toBeInTheDocument()
    unmount()
    render(asAdmin(<IssuePanelHost />, ['tasks:write']))
    expect(await screen.findByRole('dialog', { name: 'Create task' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: /Issue/ })).not.toBeInTheDocument()
  })

  it('resolves a parent key before opening the dialog', async () => {
    at('create=1&parent=OPS-1')
    render(asAdmin(<IssuePanelHost />, ['tasks:write']))
    expect(await screen.findByRole('dialog', { name: 'Create task' })).toBeInTheDocument()
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => u === '/api/admin/tasks/issues/OPS-1')).toBe(true))
  })
})
