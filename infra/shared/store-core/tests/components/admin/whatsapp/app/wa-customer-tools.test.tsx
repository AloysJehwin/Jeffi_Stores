import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { chat, json } from './fixtures'

const FULL = ['customers:read', 'customers:write', 'whatsapp:write', 'orders:read', 'financial:read', 'coupons:write']
let scopes = FULL
vi.mock('@/contexts/AdminScopesContext', () => ({
  useHasScope: (s: string) => scopes.includes(s),
  useCanWrite: (s: string) => scopes.includes(s.endsWith(':write') ? s : `${s}:write`),
  useCanUseAi: (s: string) => scopes.includes(s.endsWith(':write') ? s : `${s}:write`),
}))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))

import WaCustomerTools from '@/components/admin/whatsapp/app/info/WaCustomerTools'
import CustomerRecord from '@/components/admin/whatsapp/app/info/customer/CustomerRecord'
import CustomerDues from '@/components/admin/whatsapp/app/info/customer/CustomerDues'
import CustomerRewards from '@/components/admin/whatsapp/app/info/customer/CustomerRewards'
import { registerComposer } from '@/components/admin/whatsapp/app/composer-bridge'

const c = chat({ id: 's-1' })
const CTX = { customer: { id: 'u-1', name: 'Asha' }, window: { open: true, expiresAt: null } }
const DUES = {
  customerId: 'u-1',
  orders: [
    { id: 'o1', number: '1001', date: '2026-01-02T00:00:00Z', total: 1500, due: 500, ageDays: 20, bucket: 'd0_30', overdue: false },
    { id: 'o2', number: '1002', date: '2025-09-01T00:00:00Z', total: 300, due: 300, ageDays: 90, bucket: 'd60_plus', overdue: true },
  ],
  totalDue: 800,
  credit: { limit: 5000, used: 800, available: 4200, overLimit: false },
  paymentLinks: true,
}
const REWARDS = { loyalty: { points: 240, tier: 'Silver', pointValue: 0.5, minRedeemPoints: 100 }, referralUrl: 'https://s/r/ASHA', gameUrl: 'https://s' }

const fetchMock = vi.fn()
let ctx: any
let dues: any
let rewards: any
let postStatus = 200
let postData: any = {}
const reads = (url: string) => {
  if (url.endsWith('/context')) return ctx
  if (url.endsWith('/statement')) return dues
  if (url.endsWith('/rewards')) return rewards
  if (url.endsWith('/tags')) return { tags: [{ id: 't1', tag: 'vip' }] }
  if (url.includes('/tasks')) return { tasks: [{ id: 'k1', title: 'Call back', due_date: null, priority: 'high', status: 'pending' }] }
  if (url.endsWith('/notes')) return { notes: [{ id: 'n1', body: 'Prefers brass', title: null, adminUsername: 'Priya', createdAt: '2026-01-02T00:00:00Z' }] }
  if (url.endsWith('/health')) return { health: { score: 82, churn_risk: 'healthy' } }
  if (url.endsWith('/ai-summary')) return { summary: 'Regular buyer of hooks.', generatedAt: '2026-01-02T00:00:00Z' }
  if (url.includes('/conversations')) return { items: [{ id: 'i1', channel: 'email', direction: 'inbound', at: '2026-01-02T00:00:00Z', subject: 'Invoice', body: 'Please resend' }] }
  return {}
}
const posts = () => fetchMock.mock.calls.filter(([, i]) => i?.method && i.method !== 'GET').map(([u, i]) => [u, i.method, i.body ? JSON.parse(i.body) : undefined])

beforeEach(() => {
  scopes = FULL
  ctx = CTX
  dues = DUES
  rewards = REWARDS
  postStatus = 200
  postData = { code: 'OFFER-ABCD' }
  fetchMock.mockImplementation((url: string, init?: RequestInit) => (init?.method && init.method !== 'GET' ? json(postData, postStatus) : json(reads(url))))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  vi.clearAllMocks()
})

const open = (title: string) => fireEvent.click(screen.getByRole('button', { name: new RegExp(title) }))

describe('WaCustomerTools', () => {
  it('says to save the contact when there is no matched customer, and shows nothing else', async () => {
    ctx = { customer: null, window: { open: true } }
    render(<WaCustomerTools chat={c} onChatChange={vi.fn()} />)
    expect(await screen.findByText('Save this contact as a customer to see their record')).toBeTruthy()
    expect(screen.queryByText('Customer record')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shows the three sections for the matched customer', async () => {
    render(<WaCustomerTools chat={c} onChatChange={vi.fn()} />)
    expect(await screen.findByText('Customer record')).toBeTruthy()
    expect(screen.getByText('Dues & credit')).toBeTruthy()
    expect(screen.getByText('Coupons & rewards')).toBeTruthy()
  })
})

describe('CustomerRecord', () => {
  it('shows health, summary, tags, tasks, notes and the timeline with a link to the full record', async () => {
    render(<CustomerRecord customerId="u-1" />)
    open('Customer record')
    expect(await screen.findByText('Healthy')).toBeTruthy()
    expect(screen.getByText(/Regular buyer of hooks/)).toBeTruthy()
    expect(screen.getByText('vip')).toBeTruthy()
    expect(screen.getByText('Call back')).toBeTruthy()
    expect(screen.getByText('Prefers brass')).toBeTruthy()
    expect(screen.getByText(/Customer: Invoice · Please resend/)).toBeTruthy()
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/conversations?limit=15'))).toBe(true)
    expect((screen.getByText(/Full record/).closest('a') as HTMLAnchorElement).getAttribute('href')).toContain('/admin/customers/u-1')
  })

  it('edits: tag, task, note, complete a task, remove a tag, refresh the AI summary, recompute health', async () => {
    render(<CustomerRecord customerId="u-1" />)
    open('Customer record')
    await screen.findByText('vip')
    fireEvent.change(screen.getByLabelText('New tag'), { target: { value: 'wholesale' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Add' })[0])
    fireEvent.change(screen.getByLabelText('New task'), { target: { value: 'Send price list' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Add' })[1])
    fireEvent.change(screen.getByLabelText('New note'), { target: { value: 'Likes email' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }))
    fireEvent.click(screen.getByLabelText('Complete task Call back'))
    fireEvent.click(screen.getByLabelText('Remove tag vip'))
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }))
    fireEvent.click(screen.getByRole('button', { name: /Recompute/ }))
    await waitFor(() => expect(posts()).toHaveLength(7))
    expect(posts()).toEqual(
      expect.arrayContaining([
        ['/api/admin/customers/u-1/tags', 'POST', { tag: 'wholesale' }],
        ['/api/admin/customers/u-1/tasks', 'POST', { title: 'Send price list' }],
        ['/api/admin/customers/u-1/notes', 'POST', { body: 'Likes email' }],
        ['/api/admin/customers/u-1/tasks/k1', 'PATCH', { status: 'completed' }],
        ['/api/admin/customers/u-1/tags?tag=vip', 'DELETE', undefined],
        ['/api/admin/customers/u-1/ai-summary', 'POST', undefined],
        ['/api/admin/customers/u-1/health', 'POST', undefined],
      ])
    )
  })

  it('keeps what was typed when a save fails', async () => {
    postStatus = 403
    postData = { error: 'Insufficient permissions' }
    render(<CustomerRecord customerId="u-1" />)
    open('Customer record')
    await screen.findByText('vip')
    fireEvent.change(screen.getByLabelText('New tag'), { target: { value: 'x' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Add' })[0])
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Insufficient permissions'))
    expect((screen.getByLabelText('New tag') as HTMLInputElement).value).toBe('x')
  })

  it('read-only: no edit controls', async () => {
    scopes = ['customers:read']
    render(<CustomerRecord customerId="u-1" />)
    open('Customer record')
    await screen.findByText('vip')
    for (const l of ['New tag', 'New task', 'New note', 'Remove tag vip', 'Complete task Call back']) expect(screen.queryByLabelText(l)).toBeNull()
    expect(screen.queryByRole('button', { name: /Refresh/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Recompute/ })).toBeNull()
  })

  it('renders nothing without customers:read', () => {
    scopes = []
    const { container } = render(<CustomerRecord customerId="u-1" />)
    expect(container.innerHTML).toBe('')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('CustomerDues', () => {
  it('lists unpaid orders with age, the total, the credit, and sends the statement', async () => {
    render(<CustomerDues chatId="s-1" windowOpen />)
    open('Dues & credit')
    expect(await screen.findByText('#1001')).toBeTruthy()
    expect(screen.getByText('Overdue')).toBeTruthy()
    expect(screen.getByText('₹800')).toBeTruthy()
    expect(screen.getByText(/Credit limit ₹5,000 · used ₹800 · available ₹4,200/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Send statement/ }))
    await waitFor(() => expect(posts()).toEqual([['/api/admin/whatsapp/chats/s-1/statement', 'POST', undefined]]))
    expect(toast.success).toHaveBeenCalledWith('Statement sent')
  })

  it('says so when the window is closed (409 from the server, or known up front)', async () => {
    postStatus = 409
    postData = { error: 'closed', code: 'window_closed' }
    render(<CustomerDues chatId="s-1" windowOpen />)
    open('Dues & credit')
    await screen.findByText('#1001')
    fireEvent.click(screen.getByRole('button', { name: /Send statement/ }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/24-hour window is closed/)
    cleanup()
    render(<CustomerDues chatId="s-1" windowOpen={false} />)
    open('Dues & credit')
    await screen.findByText('#1001')
    expect((screen.getByRole('button', { name: /Send statement/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('has no send button when read-only; says nothing due; needs orders:read and financial:read', async () => {
    scopes = ['orders:read', 'financial:read']
    render(<CustomerDues chatId="s-1" windowOpen />)
    open('Dues & credit')
    await screen.findByText('#1001')
    expect(screen.queryByRole('button', { name: /Send statement/ })).toBeNull()
    cleanup()
    scopes = FULL
    dues = { ...DUES, orders: [], totalDue: 0, credit: null }
    render(<CustomerDues chatId="s-1" windowOpen />)
    open('Dues & credit')
    expect(await screen.findByText('Nothing due.')).toBeTruthy()
    cleanup()
    scopes = ['orders:read', 'customers:read']
    const { container } = render(<CustomerDues chatId="s-1" windowOpen />)
    expect(container.innerHTML).toBe('')
  })
})

describe('CustomerRewards', () => {
  const fill = vi.fn(() => undefined)
  beforeEach(() => {
    registerComposer('s-1', fill)
  })

  it('prefills the message box with the balance and the links (never sends)', async () => {
    render(<CustomerRewards chatId="s-1" windowOpen />)
    open('Coupons & rewards')
    expect(await screen.findByText(/240 points · Silver/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Send balance' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send referral link' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send rewards game link' }))
    expect(fill.mock.calls.map(x => (x as unknown as string[])[0])).toEqual([
      expect.stringContaining('240 reward points (worth ₹120)'),
      'Share this link with your friends: https://s/r/ASHA',
      'Play our rewards game and win a prize: https://s',
    ])
    expect(posts()).toEqual([])
  })

  it('hides each feature that is off for the store', async () => {
    rewards = { loyalty: null, referralUrl: null, gameUrl: null }
    scopes = ['customers:read', 'whatsapp:write']
    render(<CustomerRewards chatId="s-1" windowOpen />)
    open('Coupons & rewards')
    expect(await screen.findByText(/No rewards programs are on/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Send balance' })).toBeNull()
  })

  it('creates nothing until the confirm row is confirmed, then posts the coupon', async () => {
    render(<CustomerRewards chatId="s-1" windowOpen />)
    open('Coupons & rewards')
    await screen.findByText(/240 points/)
    fireEvent.change(screen.getByLabelText('Discount value'), { target: { value: '15' } })
    fireEvent.change(screen.getByLabelText('Minimum order'), { target: { value: '500' } })
    fireEvent.change(screen.getByLabelText('Valid days'), { target: { value: '7' } })
    fireEvent.click(screen.getByRole('button', { name: /Create & send/ }))
    expect(screen.getByText(/Create a single-use code for 15% off on orders above ₹500, valid 7 days/)).toBeTruthy()
    expect(posts()).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(posts()).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: /Create & send/ }))
    fireEvent.click(screen.getByRole('button', { name: /Confirm & send/ }))
    await waitFor(() => expect(posts()).toEqual([['/api/admin/whatsapp/chats/s-1/coupon', 'POST', { discountType: 'percentage', value: 15, minOrder: 500, validDays: 7 }]]))
    expect(await screen.findByText(/Sent code OFFER-ABCD/)).toBeTruthy()
  })

  it('refuses bad numbers, reports a closed window, and hides the form without coupons:write', async () => {
    postStatus = 409
    postData = { error: 'closed', code: 'window_closed' }
    render(<CustomerRewards chatId="s-1" windowOpen />)
    open('Coupons & rewards')
    await screen.findByText(/240 points/)
    fireEvent.change(screen.getByLabelText('Discount value'), { target: { value: '150' } })
    expect((screen.getByRole('button', { name: /Create & send/ }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Discount value'), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: /Create & send/ }))
    fireEvent.click(screen.getByRole('button', { name: /Confirm & send/ }))
    expect((await screen.findAllByRole('alert'))[0].textContent).toMatch(/24-hour window is closed/)
    cleanup()
    scopes = ['customers:read', 'whatsapp:write']
    render(<CustomerRewards chatId="s-1" windowOpen />)
    open('Coupons & rewards')
    await screen.findByText(/240 points/)
    expect(screen.queryByLabelText('Discount value')).toBeNull()
  })

  it('tells staff when the chat is not open to prefill', async () => {
    registerComposer('other', fill)()
    cleanup()
    render(<CustomerRewards chatId="not-open" windowOpen />)
    open('Coupons & rewards')
    await screen.findByText(/240 points/)
    fireEvent.click(screen.getByRole('button', { name: 'Send balance' }))
    expect(toast.error).toHaveBeenCalledWith('Open this chat to write the message')
  })
})
