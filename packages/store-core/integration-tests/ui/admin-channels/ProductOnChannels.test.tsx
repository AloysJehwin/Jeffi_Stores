import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import ProductOnChannels from '@/components/admin/channels/ProductOnChannels'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'
import { callsTo, res, routeFetch } from '../admin-marketplace/marketplace-kit'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }), useToast: () => ({ showToast }) }))

const LIST = '/api/admin/channels/products?product=p1'
const product = (more: object = {}) => ({
  id: 'p1', name: 'Drill', sku: 'DR-1', brand: null, category: null, image: null, active: true, price: 100, price_to: null, stock: 3, stock_status: 'In Stock',
  options: 0, listed: 1, states: { live: 1 }, reason: null, still: 0, theirs: 0, kept: 0, ...more,
})
const reach = { connected: true, sends: true, takesOff: true }
const channels = (over: Record<string, object | null> = {}) => ({
  channels: Object.entries({
    amazon: {},
    flipkart: { options: 7, listed: 5, states: { live: 4, problem: 1 }, reason: 'The picture is too small' },
    meta_ads: { listed: 0, states: {} },
    ...over,
  }).map(([channel, more]) => ({ channel, ...reach, product: more && product(more) })),
})
const show = (scopes = ['products:read', 'amazon:write', 'flipkart:read', 'meta_ads:write'], more: object = {}) =>
  render(
    <AdminScopesProvider role="staff" scopes={scopes}>
      <ProductOnChannels productId="p1" active version={0} {...more} />
    </AdminScopesProvider>
  )
const row = (channel: string) => screen.getByRole('switch', { name: `On ${channel}` }).closest('li')!

beforeEach(() => {
  showToast.mockReset()
})

describe('a product on the sales channels', () => {
  it('has a switch for each channel, and what became of it there', async () => {
    routeFetch([[LIST, res(channels())]])
    show()
    expect(await screen.findByRole('switch', { name: 'On Amazon' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('heading', { name: 'Sales channels' })).toBeInTheDocument()
    expect(screen.getByText('A switch works at once, without saving the product.')).toBeInTheDocument()
    expect(row('Amazon')).toHaveTextContent('Live')
    expect(row('Flipkart')).toHaveTextContent('Flipkart5 of 7 optionsLive 4Problem 1The picture is too small')
    // Its options are chosen in the channel's own list.
    expect(within(row('Flipkart')).getByRole('link', { name: '5 of 7 options' })).toHaveAttribute('href', expect.stringMatching(/\/flipkart\?tab=products&search=DR-1$/))
    // Meta doesn't say what it has.
    expect(row('Meta')).toHaveTextContent(/^Meta$/)
    // Who may only look at a channel can't change it there.
    expect(['Amazon', 'Flipkart', 'Meta'].map(c => (screen.getByRole('switch', { name: `On ${c}` }) as HTMLButtonElement).disabled)).toEqual([false, true, false])
  })

  it('goes on a channel with one click, and shows how it stands there then', async () => {
    let listed = 0
    const f = routeFetch([
      [LIST, () => res(channels({ meta_ads: { listed, states: {} } }))],
      ['/api/admin/channels/meta_ads/products', () => ((listed = 1), res({ ok: true, chosen: 1, changed: 1, batch: 'B' }))],
    ])
    show()
    fireEvent.click(await screen.findByRole('switch', { name: 'On Meta' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Drill is chosen for Meta.', 'success', expect.objectContaining({ sub: 'The next push sends what is new.' })))
    expect(screen.getByRole('switch', { name: 'On Meta' })).toHaveAttribute('aria-checked', 'true')
    await waitFor(() => expect(callsTo(f, LIST)).toHaveLength(2))
    expect(JSON.parse(String(callsTo(f, '/api/admin/channels/meta_ads/products')[0][1]!.body))).toEqual({ action: 'choose', listed: true, ids: ['p1'] })
  })

  it('asks before it is taken off where it is on sale, and that is no edit of the product', async () => {
    const f = routeFetch([[LIST, res(channels())], ['/api/admin/channels/amazon/products', res({ ok: true, chosen: 1, changed: 1, batch: 'B' })]])
    const edited = vi.fn()
    render(
      <AdminScopesProvider role="staff" scopes={['products:read', 'amazon:write']}>
        <form onInput={edited} onChange={edited} onSubmit={edited}>
          <ProductOnChannels productId="p1" active version={0} />
        </form>
      </AdminScopesProvider>
    )
    fireEvent.click(await screen.findByRole('switch', { name: 'On Amazon' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Take Drill off Amazon?')
    fireEvent.click(within(dialog).getByRole('checkbox'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('switch', { name: 'On Amazon' })).toHaveAttribute('aria-checked', 'true')
    expect(callsTo(f, '/api/admin/channels/amazon/products')).toHaveLength(0)
    expect(edited).not.toHaveBeenCalled()
  })

  it('is not there for a draft or a digital product, nor for who may see no channel', async () => {
    const f = routeFetch([[LIST, res(channels({ amazon: null, flipkart: null, meta_ads: null }))]])
    const { container, unmount } = show()
    await waitFor(() => expect(container).toBeEmptyDOMElement())
    unmount()
    f.mockClear()
    expect(show(['products:write']).container).toBeEmptyDOMElement()
    expect(f).not.toHaveBeenCalled()
  })

  it('loads only while it shows, and says when it could not', async () => {
    const f = routeFetch([[LIST, res({ error: 'Not now' }, false)]])
    const { rerender } = show(undefined, { active: false })
    await act(async () => {})
    expect(f).not.toHaveBeenCalled()
    rerender(
      <AdminScopesProvider role="staff" scopes={['amazon:read']}>
        <ProductOnChannels productId="p1" active version={0} />
      </AdminScopesProvider>
    )
    expect(await screen.findByText('Not now')).toBeInTheDocument()
  })
})
