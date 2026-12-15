import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const push = vi.fn()
let sp = new URLSearchParams()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), useSearchParams: () => sp }))

const toastResult = vi.fn()
vi.mock('@/components/admin/kit', () => ({ useActionToast: () => ({ result: toastResult }) }))
vi.mock('@/components/admin/channels/ChannelPanels', () => ({
  ChannelAlerts: ({ channel }: any) => <div>alerts:{channel}</div>,
  JobRuns: ({ channel }: any) => <div>jobs:{channel}</div>,
}))
const apiMock = vi.fn()
vi.mock('@/components/admin/channels/ui', () => ({
  api: (...a: any[]) => apiMock(...a),
  Tabs: ({ tabs, value, onChange }: any) => (
    <div>
      {tabs.map((t: any) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}>
          {t.label}
          {t.count ? ` (${t.count})` : ''}
        </button>
      ))}
    </div>
  ),
}))
vi.mock('@/components/admin/social/Calendar', () => ({ default: () => <div>calendar-tab</div> }))
vi.mock('@/components/admin/social/Composer', () => ({
  default: ({ networks, goAccounts, onCreated }: any) => (
    <div>
      composer-tab:{networks?.length ?? 'null'}
      <button onClick={goAccounts}>go-accounts</button>
      <button onClick={onCreated}>created</button>
    </div>
  ),
}))
vi.mock('@/components/admin/social/Approvals', () => ({ default: ({ posts }: any) => <div>approvals-tab:{posts?.length}</div> }))
vi.mock('@/components/admin/social/Inbox', () => ({ default: () => <div>inbox-tab</div> }))
vi.mock('@/components/admin/social/Insights', () => ({ default: () => <div>insights-tab</div> }))
vi.mock('@/components/admin/social/Accounts', () => ({ default: ({ autoPick }: any) => <div>accounts-tab:{autoPick ?? '-'}</div> }))
vi.mock('@/components/admin/social/Library', () => ({ default: () => <div>library-tab</div> }))
vi.mock('@/components/admin/social/Recurring', () => ({ default: () => <div>recurring-tab</div> }))
vi.mock('@/components/admin/social/Catalog', () => ({ default: () => <div>catalog-tab</div> }))
vi.mock('@/components/admin/social/Creators', () => ({ default: () => <div>creators-tab</div> }))
vi.mock('@/components/admin/social/promotions-context', () => ({ PromotionsProvider: ({ children }: any) => <>{children}</>, usePromotions: () => ({ byPost: {}, reload: () => {} }) }))

import SocialPostsClient from '@/components/admin/social/SocialPostsClient'

const networks = [
  { network: 'facebook', status: 'pending' },
  { network: 'x', status: 'connected' },
]
const posts = [
  { id: 'p1', approval_status: 'pending', status: 'draft' },
  { id: 'p2', approval_status: 'pending', status: 'draft', group_id: 'g' },
  { id: 'p3', approval_status: 'pending', status: 'draft', group_id: 'g' },
  { id: 'p4', approval_status: 'pending', status: 'cancelled' },
]

describe('SocialPostsClient', () => {
  beforeEach(() => {
    sp = new URLSearchParams()
    window.history.replaceState(null, '', '/admin/social-posts')
    apiMock.mockImplementation(async (url: string) =>
      url.includes('networks') ? { ok: true, data: { networks } } : { ok: true, data: { posts } }
    )
  })

  it('loads networks and posts and shows the calendar with the tab strip', async () => {
    render(<SocialPostsClient canWrite canApprove />)
    expect(screen.getByText('calendar-tab')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Accounts (1)' })).toBeInTheDocument())
    expect(apiMock).toHaveBeenCalledWith('/api/admin/social/networks')
    expect(apiMock).toHaveBeenCalledWith('/api/admin/social-posts')
    expect(screen.getByRole('tab', { name: 'Compose' })).toBeInTheDocument()
    // p1 + group g (counted once); the cancelled one is excluded.
    expect(screen.getByRole('tab', { name: 'Approvals (2)' })).toBeInTheDocument()
  })

  it('hides Compose without write and Approvals without approve rights or waiting posts', async () => {
    apiMock.mockImplementation(async (url: string) => (url.includes('networks') ? { ok: true, data: { networks: [] } } : { ok: true, data: { posts: [] } }))
    render(<SocialPostsClient canWrite={false} canApprove={false} />)
    await waitFor(() => expect(apiMock).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('tab', { name: 'Compose' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: /Approvals/ })).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Inbox' })).toBeInTheDocument()
  })

  it('treats a failed load as empty lists', async () => {
    apiMock.mockResolvedValue({ ok: false })
    render(<SocialPostsClient canWrite canApprove />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Compose' }))
    await waitFor(() => expect(screen.getByText('composer-tab:0')).toBeInTheDocument())
  })

  it('switching tab pushes the URL; the composer can jump to Accounts', async () => {
    render(<SocialPostsClient canWrite canApprove />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Compose' }))
    expect(push).toHaveBeenCalledWith('/admin/social-posts?tab=compose', { scroll: false })
    fireEvent.click(screen.getByText('go-accounts'))
    expect(screen.getByText(/accounts-tab/)).toBeInTheDocument()
    expect(push).toHaveBeenLastCalledWith('/admin/social-posts?tab=accounts', { scroll: false })
  })

  it('reloads both lists when the composer reports a created post', async () => {
    render(<SocialPostsClient canWrite canApprove />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Compose' }))
    await waitFor(() => expect(apiMock).toHaveBeenCalledTimes(2))
    fireEvent.click(screen.getByText('created'))
    await waitFor(() => expect(apiMock).toHaveBeenCalledTimes(4))
  })

  it('shows the Recurring tab', async () => {
    render(<SocialPostsClient canWrite canApprove />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Recurring' }))
    expect(screen.getByText('recurring-tab')).toBeInTheDocument()
  })

  it('on ecom drops the catalog, creators and alerts tabs and pushes the controller path', async () => {
    render(<SocialPostsClient canWrite canApprove surface={{ kind: 'ecom', services: [] }} />)
    await waitFor(() => expect(apiMock).toHaveBeenCalled())
    for (const name of ['Catalog', 'Creators', 'Alerts and history']) expect(screen.queryByRole('tab', { name })).not.toBeInTheDocument()
    fireEvent.click(await screen.findByRole('tab', { name: 'Recurring' }))
    expect(push).toHaveBeenLastCalledWith(expect.stringMatching(/^\/marketing\/social\?/), { scroll: false })
  })

  it('renders the alerts tab with channel panels', async () => {
    sp = new URLSearchParams('tab=alerts')
    render(<SocialPostsClient canWrite canApprove />)
    expect(screen.getByText('alerts:social')).toBeInTheDocument()
    expect(screen.getByText('jobs:social')).toBeInTheDocument()
    await waitFor(() => expect(apiMock).toHaveBeenCalled())
  })

  it('a network sign-in lands on Accounts, names the network and opens its picker', async () => {
    sp = new URLSearchParams('tab=accounts&connected=1&pick=1&network=gbp')
    render(<SocialPostsClient canWrite canApprove />)
    await waitFor(() => expect(screen.getByText('accounts-tab:gbp')).toBeInTheDocument())
    expect(toastResult).toHaveBeenCalledWith({ ok: true, text: 'Business Profile connected. Choose where to post.' })
  })

  it('a network sign-in with its one target chosen just says it connected', async () => {
    sp = new URLSearchParams('tab=accounts&connected=1&network=youtube')
    render(<SocialPostsClient canWrite canApprove />)
    await waitFor(() => expect(toastResult).toHaveBeenCalledWith({ ok: true, text: 'YouTube connected.' }))
    expect(screen.getByText('accounts-tab:-')).toBeInTheDocument()
  })

  it('leaves a Meta sign-in to the Configure dialog', async () => {
    toastResult.mockClear()
    for (const q of ['connected=meta&pick=1', 'connected=0&provider=meta&error=bad_state']) {
      sp = new URLSearchParams(q)
      const { unmount } = render(<SocialPostsClient canWrite canApprove />)
      await waitFor(() => expect(screen.getByText('accounts-tab:-')).toBeInTheDocument())
      unmount()
    }
    expect(toastResult).not.toHaveBeenCalled()
  })

  it('an OAuth callback failure names the network and the mapped error', async () => {
    sp = new URLSearchParams('connected=0&network=gbp&error=bad_state')
    render(<SocialPostsClient canWrite canApprove />)
    await waitFor(() =>
      expect(toastResult).toHaveBeenCalledWith({ ok: false, text: 'Could not connect Business Profile. The sign-in link expired. Try again.' })
    )
    expect(screen.getByText(/accounts-tab/)).toBeInTheDocument()
  })
})
