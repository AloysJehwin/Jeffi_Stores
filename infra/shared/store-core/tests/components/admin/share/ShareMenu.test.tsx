import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
const path = vi.hoisted(() => ({ current: '/admin/orders' }))
vi.mock('next/navigation', async orig => ({ ...(await orig<any>()), usePathname: () => path.current }))
import { toastStub, stubFetch } from '../../team-hub/_setup'
beforeEach(() => {
  ;(globalThis as any).__toast = toastStub
  path.current = '/admin/orders'
  vi.clearAllMocks()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

import ShareMenu from '@/components/admin/share/ShareMenu'
import PageShare from '@/components/admin/share/PageShare'
import { ShareProvider } from '@/components/admin/share/ShareProvider'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

const record = { kind: 'order' as const, id: '11111111-1111-4111-8111-111111111111' }
const channels = [{ id: 'c2', kind: 'group', name: 'Ops', members: [] }]
const members = [{ adminId: 'me', name: 'Me' }, { adminId: 'a3', name: 'Dev Kumar' }]
const routes = (): [string, unknown, number?][] => [
  ['GET /api/admin/team-hub/channels', { channels }],
  ['GET /api/admin/team-hub/members', { members, me: 'me' }],
  ['POST /api/admin/team-hub/share', { channelId: 'c2', message: { id: 'm1' } }, 201],
]
const mount = (scopes: string[], ui = <ShareMenu title="Orders" url="https://a.test/admin/orders?x=1" />) =>
  render(
    <AdminScopesProvider role="staff" scopes={scopes}>
      <ShareProvider teamBase="/api/admin/team-hub">{ui}</ShareProvider>
    </AdminScopesProvider>
  )
const open = () => fireEvent.click(screen.getByRole('button', { name: 'Share' }))

describe('ShareMenu', () => {
  it('renders nothing without a provider', () => {
    const { container } = render(<ShareMenu title="x" />)
    expect(container.firstChild).toBeNull()
  })

  it('copies the link', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    mount([])
    open()
    fireEvent.click(screen.getByRole('button', { name: /Copy link/ }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://a.test/admin/orders?x=1'))
    expect(toastStub.success).toHaveBeenCalledWith('Link copied')
  })

  it('builds the WhatsApp link', () => {
    mount([])
    open()
    const href = screen.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')
    expect(href).toBe(`https://wa.me/?text=${encodeURIComponent('Orders\nhttps://a.test/admin/orders?x=1')}`)
  })

  it('hides Team hub without team_hub:write', () => {
    stubFetch(routes())
    mount(['team_hub:read'])
    open()
    expect(screen.queryByRole('combobox', { name: 'Send to' })).toBeNull()
    expect(screen.getByRole('button', { name: /Copy link/ })).toBeTruthy()
  })

  it('posts a link without a record', async () => {
    const calls = stubFetch(routes())
    mount(['team_hub:write'])
    open()
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/members'))).toBe(true))
    fireEvent.click(screen.getByRole('combobox', { name: 'Send to' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Ops' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(toastStub.success).toHaveBeenCalled())
    expect(calls.at(-1)!.body).toEqual({ link: { url: 'https://a.test/admin/orders?x=1', title: 'Orders' }, channelId: 'c2' })
  })

  it('posts the record when one is given', async () => {
    const calls = stubFetch(routes())
    mount(['team_hub:write'], <ShareMenu title="Order" record={record} url="https://a.test/o/1" />)
    open()
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/members'))).toBe(true))
    fireEvent.click(screen.getByRole('combobox', { name: 'Send to' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Dev Kumar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(toastStub.success).toHaveBeenCalled())
    expect(calls.at(-1)!.body).toEqual({ record, adminId: 'a3' })
  })
})

describe('PageShare', () => {
  it('shows on a list page and hides on edit and new paths', () => {
    stubFetch(routes())
    const { unmount } = mount([], <PageShare title="Orders" />)
    expect(screen.getByRole('button', { name: 'Share' })).toBeTruthy()
    unmount()
    for (const p of ['/admin/products/abc/edit', '/admin/products/new', '/admin/pay/x']) {
      path.current = p
      const r = mount([], <PageShare title="x" />)
      expect(screen.queryByRole('button', { name: 'Share' })).toBeNull()
      r.unmount()
    }
  })
})
