import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { callsTo, res, routeFetch, stubWide } from '../admin-marketplace/marketplace-kit'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }), useToast: () => ({ showToast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => async () => true, usePrompt: () => async () => null }))
let canWrite = true
vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({ ...(await importOriginal<object>()), useCanWrite: () => canWrite }))

const push = vi.fn()
let search = ''
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/amazon',
  useSearchParams: () => new URLSearchParams(search),
}))

import ChannelProducts from '@/components/admin/channels/ChannelProducts'
import { useExportRowsSnapshot } from '@/components/admin/export/export-rows'

const product = (over: Record<string, unknown>) => ({
  id: 'p1', name: 'Drill', sku: 'DR-1', brand: 'Bosch', category: 'Tools', image: null, active: true, price: 1200, price_to: null, stock: 4, stock_status: 'In Stock',
  options: 0, listed: 1, states: { live: 1 }, reason: null, still: 0, theirs: 0, kept: 0, ...over,
})
const unit = (over: Record<string, unknown>) => ({
  variant_id: 'v1', sub_variant_id: null, option: 'Red', sub_option: null, sku: 'BX-R', price: 100, stock: 3, stock_status: 'In Stock', listed: true, state: 'live', reason: null, still: false, theirs: false, ...over,
})
const rows = [
  product({}),
  product({ id: 'p2', name: 'Box', sku: 'BX', options: 3, listed: 2, price: 100, price_to: 250, states: { live: 1, not_sent: 1 }, still: 1 }),
  product({ id: 'p3', name: 'Saw', sku: 'SW', listed: 1, states: { blocked: 1 }, reason: 'No HSN code' }),
  product({ id: 'p4', name: 'Glue', sku: 'GL', listed: 0, states: {} }),
]
const summary = { products: 1240, chosen: 84, live: 60, problem: 3, waiting: 21, rule: 'list', undecided: 40, connected: true, sends: true, takesOff: true }
const fields = [{ name: 'listed', label: 'On Amazon', type: 'toggle', quick: true, options: [{ value: 'true', label: 'Listed' }, { value: 'false', label: 'Not listed' }] }]
const units = [unit({}), unit({ variant_id: 'v2', option: 'Blue', sub_variant_id: 's1', sub_option: 'Small', sku: 'BX-B-S', state: 'not_sent' }), unit({ variant_id: 'v2', option: 'Blue', sub_variant_id: 's2', sub_option: 'Large', sku: 'BX-B-L', listed: false, state: null, still: true })]

const URL_ = '/api/admin/channels/amazon/products'
const posted = (_u: string, init?: RequestInit) => {
  const b = JSON.parse(String(init!.body))
  if (b.preview) return res({ products: 1240, there: 60, theirs: 2 })
  if (b.action === 'ids') return res({ ids: ['p1', 'p2'], more: 0 })
  if (b.action === 'stock') return res({ ok: true, saved: b.ids?.length ?? 1, products: 1, sent: 'now', problem: null })
  if (b.action === 'send') return res({ ok: true, products: 1, sent: 2, off: 1, still: 0, theirs: 0, failed: 0, problems: [] })
  return res({ ok: true, chosen: 1, changed: 1, batch: '2026-12-26 10:00:00.123456+00' })
}
const api = (over: { summary?: object; post?: (...a: Parameters<typeof posted>) => unknown; rows?: () => typeof rows } = {}) =>
  routeFetch([
    ['/summary', res({ ...summary, ...over.summary })],
    ['/fields', res({ fields })],
    [`${URL_}/p2`, res({ product: rows[1], units })],
    [/\/channels\/\w+\/products/, (u: string, init?: RequestInit) => (init?.method === 'POST' ? (over.post ?? posted)(u, init) : res({ rows: over.rows?.() ?? rows, total: 1240 }))],
  ])
const posts = (fn: ReturnType<typeof routeFetch>) => fn.mock.calls.filter(([, init]) => init?.method === 'POST').map(([, init]) => JSON.parse(String(init!.body)))
const sw = (name: string) => screen.getByRole('switch', { name })
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const dialog = () => within(screen.getByRole('dialog'))
/** The last toast: its text, tone, the line under it and its button. */
const toast = () => {
  const [text, kind, opts] = showToast.mock.lastCall ?? []
  return { text, kind, sub: opts?.sub, action: opts?.action }
}
/** The line a run leaves over the list, found by one of its sentences. */
const runLine = async (text: string) => (await screen.findByText(text)).closest('[role="status"]') as HTMLElement

beforeEach(() => {
  canWrite = true
  search = 'tab=products'
  showToast.mockReset()
  push.mockReset()
  stubWide()
})

describe('ChannelProducts', () => {
  it('shows the four numbers, each a filter of the list, and every product with where it stands', async () => {
    api()
    render(<ChannelProducts channel="amazon" tab="products" />)
    expect(await screen.findByText('Drill')).toBeInTheDocument()
    expect(screen.getByText('84 of 1,240').closest('a')).toHaveAttribute('href', '/admin/amazon?tab=products&listed=true')
    expect(screen.getByText('Waiting to be sent').closest('a')).toHaveAttribute('href', '/admin/amazon?tab=products&state=not_sent%7Cblocked&is_active=true')
    const box = screen.getByText('Box').closest('tr')!
    expect(box).toHaveTextContent('2 of 3 options')
    expect(box).toHaveTextContent('Live 1')
    expect(box).toHaveTextContent('Not sent yet 1')
    expect(box).toHaveTextContent('Still on sale there')
    expect(screen.getByText('Saw').closest('tr')).toHaveTextContent("Can't be sentNo HSN code")
    expect(screen.getByText('Glue').closest('tr')).toHaveTextContent('Not listed')
    expect(sw('Drill on Amazon')).toBeChecked()
    expect(sw('Glue on Amazon')).not.toBeChecked()
  })

  it('counts only what is chosen for a channel that says nothing about its products', async () => {
    api({ summary: { live: 0, problem: 0, waiting: 0 }, rows: () => rows.map(p => ({ ...p, states: {}, reason: null, still: 0 })) as unknown as typeof rows })
    render(<ChannelProducts channel="meta_ads" tab="products" />)
    expect(await screen.findByText('Drill')).toBeInTheDocument()
    expect(screen.getByText('84 of 1,240').closest('a')).toHaveAttribute('href', '/admin/amazon?tab=products&listed=true')
    for (const c of ['Live', 'Problems', 'Waiting to be sent', 'State']) expect(screen.queryByText(c), c).toBeNull()
    expect(sw('Drill on Meta')).toBeChecked()
    expect(button('New products')).toBeInTheDocument()
  })

  it('puts a product on the channel, and sends it at once on wish', async () => {
    let glue = 0
    const fetch = api({
      rows: () => rows.map(p => (p.id === 'p4' ? { ...p, listed: glue } : p)),
      post: (u, init) => {
        glue = 1
        return posted(u, init)
      },
    })
    render(<ChannelProducts channel="amazon" tab="products" />)
    await screen.findByText('Glue')
    fireEvent.click(sw('Glue on Amazon'))
    await waitFor(() => expect(sw('Glue on Amazon')).toBeChecked())
    expect(posts(fetch)).toEqual([{ action: 'choose', listed: true, ids: ['p4'] }])
    expect(toast()).toMatchObject({ text: 'Glue is chosen for Amazon.', kind: 'success', sub: 'The next push sends what is new.', action: { label: 'Send now' } })
    await act(async () => toast().action.onClick())
    expect(posts(fetch)[1]).toEqual({ action: 'send', batch: '2026-12-26 10:00:00.123456+00' })
    expect(toast()).toMatchObject({ text: '2 listings sent to Amazon. 1 listing is off sale there.', kind: 'success' })
  })

  it('asks before something that is there is taken off, and can delete it at Amazon', async () => {
    const fetch = api()
    render(<ChannelProducts channel="amazon" tab="products" />)
    await screen.findByText('Drill')
    fireEvent.click(sw('Drill on Amazon'))
    expect(await screen.findByText('Take Drill off Amazon?')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toHaveTextContent('It is on Amazon now.The stock there goes to 0 with the next stock push. Send now does it at once.')
    fireEvent.click(dialog().getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(posts(fetch)).toEqual([])

    fireEvent.click(sw('Drill on Amazon'))
    fireEvent.click(await screen.findByRole('checkbox', { name: /Also delete the listing at Amazon/ }))
    fireEvent.click(dialog().getByRole('button', { name: 'Take off Amazon' }))
    await waitFor(() => expect(posts(fetch)).toHaveLength(2))
    expect(posts(fetch)).toEqual([
      { action: 'choose', listed: false, ids: ['p1'] },
      { action: 'send', batch: '2026-12-26 10:00:00.123456+00', remove: true },
    ])
    // Not there yet: nothing to ask.
    fireEvent.click(sw('Saw on Amazon'))
    await waitFor(() => expect(posts(fetch)).toHaveLength(3))
    expect(toast()).toMatchObject({ text: 'Saw is taken off Amazon.', sub: undefined, action: undefined })
  })

  it('opens a product to its options, each with its switch', async () => {
    const fetch = api()
    render(<ChannelProducts channel="amazon" tab="products" />)
    fireEvent.click(await screen.findByRole('button', { name: '2 of 3 options' }))
    expect(await screen.findByRole('switch', { name: 'Box, Red on Amazon' })).toBeChecked()
    expect(sw('Box, Blue on Amazon')).toBeChecked()
    expect(sw('Box, Blue, Large on Amazon')).not.toBeChecked()
    fireEvent.click(sw('Box, Blue, Small on Amazon'))
    await waitFor(() => expect(posts(fetch)).toEqual([{ action: 'choose', listed: false, units: [{ productId: 'p2', variantId: 'v2', subVariantId: 's1' }] }]))
    // The options load again with the change.
    await waitFor(() => expect(callsTo(fetch, `${URL_}/p2`).length).toBeGreaterThan(1))
    fireEvent.click(sw('Box, Red on Amazon'))
    expect(await screen.findByText('Take Box, Red off Amazon?')).toBeInTheDocument()
  })

  it('takes everything the filters match off, by the filters and not by the products', async () => {
    search = 'tab=products&listed=true'
    const fetch = api()
    render(<ChannelProducts channel="amazon" tab="products" />)
    await screen.findByText('Drill')
    fireEvent.click(within(screen.getByText('Drill').closest('tr')!).getByRole('checkbox'))
    expect(screen.getByText('1 selected')).toBeInTheDocument()
    fireEvent.click(button('Select all 1,240 that match the filters'))
    expect(screen.getByText('All 1,240 that match the filters are selected')).toBeInTheDocument()
    fireEvent.click(button('Take off Amazon'))
    expect(await screen.findByText('Take 1,240 products off Amazon?')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toHaveTextContent('60 of them are on Amazon now.')
    expect(screen.getByRole('dialog')).toHaveTextContent('2 of them are stored and shipped by Amazon.')
    fireEvent.click(dialog().getByRole('button', { name: 'Take off Amazon' }))
    await waitFor(() => expect(posts(fetch)).toHaveLength(2))
    expect(posts(fetch)).toEqual([
      { action: 'choose', listed: false, preview: true, filter: 'listed=true' },
      { action: 'choose', listed: false, filter: 'listed=true' },
    ])
    await waitFor(() => expect(screen.queryByText(/that match the filters are selected/)).not.toBeInTheDocument())
    // What came of it stays over the list, with the way to send it at once.
    const line = await runLine('1 product is taken off Amazon.')
    expect(line).toHaveTextContent('The stock there goes to 0 with the next stock push.')
    fireEvent.click(within(line).getByRole('button', { name: 'Send now' }))
    expect(await runLine('2 listings sent to Amazon.')).toHaveTextContent('1 listing is off sale there.')
    expect(posts(fetch).slice(2)).toEqual([{ action: 'ids', batch: '2026-12-26 10:00:00.123456+00' }, { action: 'send', ids: ['p1', 'p2'] }])
    expect(showToast).not.toHaveBeenCalled()
  })

  it('sends everything the filters match a part at a time, while the bar waits', async () => {
    const many = Array.from({ length: 120 }, (_, i) => `x${i}`)
    let release = () => {}
    const fetch = api({
      post: (u, init) => {
        const b = JSON.parse(String(init!.body))
        if (b.action === 'ids') return res({ ids: many, more: 0 })
        if (b.action !== 'send') return posted(u, init)
        return new Promise(r => { release = () => r(res({ ok: true, products: b.ids.length, sent: b.ids.length, off: 0, still: 0, theirs: 0, failed: 0, problems: [] })) })
      },
    })
    render(<ChannelProducts channel="amazon" tab="products" />)
    await screen.findByText('Drill')
    fireEvent.click(within(screen.getByText('Drill').closest('tr')!).getByRole('checkbox'))
    fireEvent.click(button('Select all 1,240 that match the filters'))
    fireEvent.click(within(screen.getByText('All 1,240 that match the filters are selected').parentElement!).getByRole('button', { name: 'Send to Amazon' }))
    await waitFor(() => expect(posts(fetch)).toHaveLength(2))
    expect(screen.getByRole('progressbar', { name: 'Sending to Amazon…' })).toHaveAttribute('aria-valuemax', '120')
    expect(screen.getByText('0 of 120')).toBeInTheDocument()
    expect(button('Clear selection')).toBeDisabled()
    for (let part = 0; part < 3; part++) {
      await waitFor(() => expect(posts(fetch)).toHaveLength(2 + part))
      await act(async () => release())
    }
    expect(await screen.findByText('120 listings sent to Amazon.')).toBeInTheDocument()
    expect(posts(fetch)[0]).toEqual({ action: 'ids', filter: '' })
    expect(posts(fetch).slice(1).map(b => b.ids.length)).toEqual([50, 50, 20])
    expect(screen.queryByText(/that match the filters are selected/)).not.toBeInTheDocument()
  })

  it('gives the export the ticked rows, and with "all that match" everything', async () => {
    const Exported = () => <output>{useExportRowsSnapshot('amazon.products').selected?.join() ?? 'everything'}</output>
    api()
    render(<><ChannelProducts channel="amazon" tab="products" /><Exported /></>)
    await screen.findByText('Drill')
    fireEvent.click(within(screen.getByText('Drill').closest('tr')!).getByRole('checkbox'))
    expect(screen.getByRole('status')).toHaveTextContent('p1')
    fireEvent.click(button('Select all 1,240 that match the filters'))
    expect(screen.getByRole('status')).toHaveTextContent('everything')
  })

  it('sends the ticked ones, and says what was refused', async () => {
    const fetch = api({ post: () => res({ ok: true, products: 2, sent: 0, off: 0, still: 0, theirs: 0, failed: 2, problems: [{ sku: 'SW', error: 'No HSN code' }] }) })
    render(<ChannelProducts channel="amazon" tab="products" />)
    await screen.findByText('Saw')
    for (const name of ['Saw', 'Glue']) fireEvent.click(within(screen.getByText(name).closest('tr')!).getByRole('checkbox'))
    fireEvent.click(within(screen.getByText('2 selected').parentElement!).getByRole('button', { name: 'Send to Amazon' }))
    await waitFor(() => expect(posts(fetch)).toEqual([{ action: 'send', ids: ['p3', 'p4'] }]))
    expect(await runLine("2 listings couldn't be sent.")).toHaveTextContent('SW: No HSN code')
    expect(screen.queryByText('2 selected')).not.toBeInTheDocument()
  })

  it('unticks what went and keeps what a refusal left ticked', async () => {
    const sixty = Array.from({ length: 60 }, (_, i) => product({ id: `q${i}`, name: `Item ${i}`, sku: `IT-${i}` }))
    const fetch = api({
      rows: () => sixty,
      post: (_u, init) => {
        const b = JSON.parse(String(init!.body))
        return b.ids.length === 50 ? res({ ok: true, products: 50, sent: 50, off: 0, still: 0, theirs: 0, failed: 0, problems: [] }) : res({ error: 'Amazon is busy.' }, false)
      },
    })
    render(<ChannelProducts channel="amazon" tab="products" />)
    await screen.findByText('Item 59')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all loaded rows' }))
    fireEvent.click(within(screen.getByText('60 selected').parentElement!).getByRole('button', { name: 'Send to Amazon' }))
    await runLine('Stopped after 50 of 60: Amazon is busy.')
    expect(posts(fetch).map(b => b.ids.length)).toEqual([50, 10])
    expect(screen.getByText('10 selected')).toBeInTheDocument()
    const box = (name: string) => within(screen.getByText(name).closest('tr')!).getByRole('checkbox')
    expect(box('Item 49')).not.toBeChecked()
    expect(box('Item 50')).toBeChecked()
  })

  it('keeps the rule for new products behind an icon', async () => {
    const fetch = api({ summary: { rule: 'wait' } })
    render(<ChannelProducts channel="amazon" tab="products" />)
    fireEvent.click(await screen.findByRole('button', { name: 'New products' }))
    expect(dialog().getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.click(dialog().getByRole('switch', { name: 'Choose new products by themselves' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('Switching this on also chooses 40 products nobody has decided about.')
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(posts(fetch)).toEqual([{ action: 'rule', rule: 'list' }]))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('can be used before the account is connected', async () => {
    const fetch = api({ summary: { connected: false, sends: false, takesOff: false, live: 0 } })
    render(<ChannelProducts channel="flipkart" tab="products" />)
    expect(await screen.findByText(/You can choose the products already/)).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('switch', { name: 'Glue on Flipkart' }))
    await waitFor(() => expect(posts(fetch)).toHaveLength(1))
    expect(toast()).toMatchObject({ sub: 'Nothing is sent before the account is connected.', action: undefined })
    expect(screen.queryByRole('button', { name: 'Send to Flipkart' })).not.toBeInTheDocument()
  })

  const stocked = () => [{ ...product({}), listed_stock: 7 }, { ...rows[1], listed_stock: 15 }, { ...rows[2], listed_stock: 0 }, { ...rows[3], listed_stock: null }] as unknown as typeof rows
  const withStock = (stock: string, post = posted) =>
    routeFetch([
      ['/summary', res({ ...summary, stock })],
      ['/fields', res({ fields })],
      [`${URL_}/p2`, res({ product: stocked()[1], units: units.map((u, i) => ({ ...u, listed_stock: i + 3 })) })],
      [/\/channels\/\w+\/products/, (u: string, init?: RequestInit) => (init?.method === 'POST' ? post(u, init) : res({ rows: stocked(), total: 1240 }))],
    ])

  it("types over the channel's own stock number while stock validation is off, for a product or one option", async () => {
    const fetch = withStock('own')
    render(<ChannelProducts channel="amazon" tab="products" />)
    const field = await screen.findByLabelText('Listed stock of Drill')
    expect(field).toHaveValue('7')
    expect(screen.getByText(/Stock validation is off: Amazon shows its own numbers/)).toBeInTheDocument()
    fireEvent.change(field, { target: { value: '25' } })
    fireEvent.blur(field)
    await waitFor(() => expect(posts(fetch)).toEqual([{ action: 'stock', quantity: 25, ids: ['p1'] }]))
    await waitFor(() => expect(toast()).toMatchObject({ text: 'Listed stock saved', kind: 'success', sub: 'Sent to Amazon.' }))
    // What is no number is put back, unsaved.
    const again = await screen.findByLabelText('Listed stock of Drill')
    fireEvent.change(again, { target: { value: '-3' } })
    expect(again).toBeInvalid()
    fireEvent.blur(again)
    expect(again).toHaveValue('7')
    // A product with options gives its sum; each option has a number of its own.
    expect(screen.queryByLabelText('Listed stock of Box')).not.toBeInTheDocument()
    fireEvent.click(button('2 of 3 options'))
    const small = await screen.findByLabelText('Listed stock of Box, Blue, Small')
    expect(small).toHaveValue('4')
    fireEvent.change(small, { target: { value: '0' } })
    fireEvent.blur(small)
    await waitFor(() => expect(posts(fetch).at(-1)).toEqual({ action: 'stock', quantity: 0, units: [{ productId: 'p2', variantId: 'v2', subVariantId: 's1' }] }))
  })

  it('gives all ticked products one number, and keeps the ticks when that is refused', async () => {
    let refuse = true
    const fetch = withStock('own', (u, init) => (refuse ? res({ error: 'Not now' }, false) : posted(u, init)) as ReturnType<typeof posted>)
    render(<ChannelProducts channel="amazon" tab="products" />)
    await screen.findByText('Drill')
    for (const box of screen.getAllByRole('checkbox', { name: 'Select row' }).slice(0, 2)) fireEvent.click(box)
    fireEvent.click(button('Set listed stock'))
    expect(dialog().getByText('Selected products: 2, on Amazon')).toBeInTheDocument()
    expect(dialog().getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.change(dialog().getByLabelText('Listed stock'), { target: { value: '40' } })
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(toast()).toMatchObject({ text: 'Not now', kind: 'error' }))
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    refuse = false
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(posts(fetch).at(-1)).toEqual({ action: 'stock', quantity: 40, ids: ['p1', 'p2'] })
    expect(screen.queryByText('2 selected')).not.toBeInTheDocument()
  })

  it('shows the numbers without a field while stock validation is on', async () => {
    withStock('inventory')
    render(<ChannelProducts channel="amazon" tab="products" />)
    expect(await screen.findByText(/Stock validation is on: the listed stock follows your inventory/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Listed stock of Drill')).not.toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Select row' })[0])
    expect(screen.queryByRole('button', { name: 'Set listed stock' })).not.toBeInTheDocument()
  })

  it('shows somebody without the write scope the list only', async () => {
    canWrite = false
    api()
    render(<ChannelProducts channel="amazon" tab="products" />)
    await screen.findByText('Drill')
    expect(sw('Drill on Amazon')).toBeDisabled()
    expect(screen.queryByRole('checkbox', { name: 'Select row' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New products' })).not.toBeInTheDocument()
  })

  it('is a list of cards on a phone', async () => {
    stubWide(false)
    const fetch = api()
    render(<ChannelProducts channel="amazon" tab="products" />)
    const tick = () => within(screen.getByText('Glue').closest('[data-tick-card]') as HTMLElement).getByRole('checkbox')
    await screen.findByText('Glue')
    fireEvent.click(tick())
    expect(screen.getByText('1 selected')).toBeInTheDocument()
    // While something is picked a tap on a card picks it; its own buttons work again once nothing is.
    fireEvent.click(button('2 of 3 options'))
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    fireEvent.click(button('2 of 3 options'))
    fireEvent.click(tick())
    expect(sw('Drill on Amazon')).toBeChecked()
    fireEvent.click(button('2 of 3 options'))
    expect(await screen.findByRole('switch', { name: 'Box, Red on Amazon' })).toBeInTheDocument()
    const card = screen.getByText('Box').closest('[data-list-card]') as HTMLElement
    fireEvent.click(within(card).getByRole('button', { name: 'Send to Amazon' }))
    await waitFor(() => expect(posts(fetch)).toEqual([{ action: 'send', ids: ['p2'] }]))
  })

  it('says what went wrong when it cannot load, and tries again', async () => {
    let broken = true
    routeFetch([
      ['/summary', () => (broken ? res({ error: 'The list is not available.' }, false) : res(summary))],
      ['/fields', res({ fields })],
      [URL_, res({ rows, total: 4 })],
    ])
    render(<ChannelProducts channel="amazon" tab="products" />)
    expect(await screen.findByText('The list is not available.')).toBeInTheDocument()
    broken = false
    fireEvent.click(button('Try again'))
    expect(await screen.findByText('Drill')).toBeInTheDocument()
  })
})
