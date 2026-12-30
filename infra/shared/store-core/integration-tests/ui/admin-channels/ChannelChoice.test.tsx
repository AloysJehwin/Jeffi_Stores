import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NewProductsDialog, useChannelChoice, type Picked, type Standing } from '@/components/admin/channels/ChannelChoice'
import { RunLine } from '@/components/admin/kit/bulk-run'
import type { ProductChannel } from '@/lib/channels/product-channels'
import { res, routeFetch } from '../admin-marketplace/marketplace-kit'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }), useToast: () => ({ showToast }) }))
vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({ ...(await importOriginal<object>()), useCanWrite: () => true }))

const ALL = { connected: true, sends: true, takesOff: true }
/** Myntra takes a stock push and no listings, AJIO files only. */
const REACH: Record<string, typeof ALL> = { amazon: ALL, flipkart: ALL, myntra: { ...ALL, sends: false }, ajio: { connected: true, sends: false, takesOff: false }, gmc: ALL, meta_ads: ALL }
const NONE = { connected: false, sends: false, takesOff: false }

const done = vi.fn()
const changed = vi.fn()
type Many = Exclude<Picked, { units: unknown }>
function Harness({ channel, reach = REACH[channel], what = { ids: ['p1'] }, listed, known, count = 1 }: { channel: ProductChannel; reach?: typeof ALL; what?: Picked; listed: boolean; known?: Standing; count?: number }) {
  const c = useChannelChoice(channel, reach, changed)
  return (
    <>
      <button type="button" onClick={() => void c.choose(what, listed, known).then(done)}>
        choose
      </button>
      <button type="button" onClick={() => void c.send(what).then(done)}>
        send
      </button>
      <button type="button" onClick={() => void c.chooseMany(what as Many, listed, count).then(done)}>
        choose many
      </button>
      <button type="button" onClick={() => void c.sendMany(what as Many).then(done)}>
        send many
      </button>
      <RunLine run={c.run} />
      {c.dialog}
    </>
  )
}

const chosen = { ok: true, chosen: 1, changed: 1, batch: 'B' }
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const toast = () => {
  const [text, kind, opts] = showToast.mock.lastCall ?? []
  return { text, kind, sub: opts?.sub, action: opts?.action?.label }
}
const posts = (fetch: ReturnType<typeof routeFetch>) => fetch.mock.calls.map(([, init]) => JSON.parse(String(init!.body)))

beforeEach(() => {
  for (const m of [showToast, done, changed]) m.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('putting products on a channel', () => {
  it.each([
    ['amazon', 'The next push sends what is new.', 'Send now'],
    ['gmc', 'The next push sends what is new.', 'Send now'],
    ['flipkart', 'Nothing is sent until you press Send.', 'Send now'],
    ['myntra', 'The next export in the tab Listings has what is new.', undefined],
    ['ajio', 'The next export in the tab Listings has what is new.', undefined],
  ] as const)('%s: says when it goes there', async (channel, sub, action) => {
    routeFetch([['/products', res(chosen)]])
    render(<Harness channel={channel} listed known={{ name: 'Drill', there: 0, theirs: 0 }} />)
    press('choose')
    await waitFor(() => expect(done).toHaveBeenCalledWith(true))
    expect(toast()).toMatchObject({ kind: 'success', sub, action })
    expect(changed).toHaveBeenCalled()
  })

  it('says that nothing goes there without an account, and when nothing changed', async () => {
    routeFetch([['/products', res(chosen)]])
    const { unmount } = render(<Harness channel="amazon" reach={NONE} listed />)
    press('choose')
    await waitFor(() => expect(done).toHaveBeenCalled())
    expect(toast()).toEqual({ text: '1 product is chosen for Amazon.', kind: 'success', sub: 'Nothing is sent before the account is connected.', action: undefined })
    unmount()
    routeFetch([['/products', res({ ...chosen, changed: 0 })]])
    render(<Harness channel="amazon" listed />)
    press('choose')
    await waitFor(() => expect(toast().text).toBe('Nothing changed.'))
  })

  it('shows what the server refused, and changes nothing', async () => {
    routeFetch([['/products', res({ error: 'You may not do that.' }, false)]])
    render(<Harness channel="amazon" listed />)
    press('choose')
    await waitFor(() => expect(done).toHaveBeenCalledWith(false))
    expect(toast()).toMatchObject({ text: 'You may not do that.', kind: 'error' })
    expect(changed).not.toHaveBeenCalled()
  })
})

describe('taking products off a channel', () => {
  it.each([
    ['amazon', 'The stock there goes to 0 with the next stock push. Send now does it at once.', true],
    ['flipkart', 'With the next stock push the stock there goes to 0 and the listing is switched off. Send now does it at once.', false],
    ['myntra', 'The stock there goes to 0 with the next stock push. Send now does it at once.', false],
    ['ajio', 'The next stock file sets the stock there to 0.', false],
    ['gmc', 'With the next push the offers there are taken down. Send now does it at once.', false],
  ] as const)('%s: asks first, and says what happens there', async (channel, what, deletes) => {
    const fetch = routeFetch([['/products', res(chosen)]])
    render(<Harness channel={channel} listed={false} known={{ name: 'Drill', there: 1, theirs: 0 }} />)
    press('choose')
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent(what)
    if (channel === 'ajio') expect(dialog).not.toHaveTextContent('Send now')
    expect(!!within(dialog).queryByRole('checkbox')).toBe(deletes)
    expect(fetch).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: /^Take off/ }))
    await waitFor(() => expect(done).toHaveBeenCalledWith(true))
    expect(posts(fetch)).toEqual([{ action: 'choose', listed: false, ids: ['p1'] }])
    expect(toast().action).toBe(channel === 'ajio' ? undefined : 'Send now')
  })

  it('tells what Amazon stores and ships itself, which stays there', async () => {
    routeFetch([['/products', res(chosen)]])
    const { unmount } = render(<Harness channel="amazon" listed={false} known={{ name: 'Drill', there: 1, theirs: 1 }} />)
    press('choose')
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("Amazon stores and ships it, so its stock there can't be set to 0 from here.")
    // Nothing of it is ours to set to 0 or to delete.
    expect(dialog).not.toHaveTextContent('goes to 0')
    expect(within(dialog).queryByRole('checkbox')).toBeNull()
    unmount()
    render(<Harness channel="amazon" listed={false} known={{ name: 'Gloves', there: 3, theirs: 2 }} />)
    press('choose')
    expect(await screen.findByRole('dialog')).toHaveTextContent("2 options are stored and shipped by Amazon. Their stock there can't be set to 0 from here.")
  })

  it('does nothing when the question is closed', async () => {
    const fetch = routeFetch([['/products', res(chosen)]])
    render(<Harness channel="flipkart" listed={false} known={{ name: 'Drill', there: 1, theirs: 0 }} />)
    press('choose')
    await screen.findByRole('dialog')
    press('Cancel')
    await waitFor(() => expect(done).toHaveBeenCalledWith(false))
    expect(fetch).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Meta says nothing about what it has, so the way to take it down at once is offered every time', async () => {
    routeFetch([['/products', (_u: string, init?: RequestInit) => (String(init!.body).includes('preview') ? res({ products: 3, there: 0, theirs: 0 }) : res({ ...chosen, changed: 3 }))]])
    render(<Harness channel="meta_ads" listed={false} what={{ filter: '' }} />)
    press('choose')
    await waitFor(() => expect(toast()).toMatchObject({ text: '3 products are taken off Meta.', action: 'Send now' }))
  })
})

describe('sending at once', () => {
  it('a big batch goes on after the answer', async () => {
    routeFetch([['/products', res({ ok: true, started: true, products: 1240 })]])
    render(<Harness channel="amazon" listed what={{ filter: 'brand_id=b1' }} />)
    press('send')
    await waitFor(() => expect(toast()).toMatchObject({ kind: 'info', text: '1,240 products are being sent. The change history shows the result.' }))
  })

  it('tells what went and what did not, or that the channel has it already', async () => {
    routeFetch([['/products', res({ ok: true, products: 3, sent: 2, off: 0, still: 0, theirs: 0, failed: 1, problems: [{ sku: 'SW', error: 'No HSN code' }] })]])
    const { unmount } = render(<Harness channel="flipkart" listed />)
    press('send')
    await waitFor(() => expect(toast()).toMatchObject({ kind: 'warning', text: '2 listings sent to Flipkart.', sub: "1 couldn't be sent. SW: No HSN code" }))
    unmount()
    routeFetch([['/products', res({ ok: true, products: 1, sent: 0, off: 0, still: 0, theirs: 1, failed: 0, problems: [] })]])
    render(<Harness channel="amazon" listed />)
    press('send')
    await waitFor(() => expect(toast()).toMatchObject({ kind: 'success', text: 'Amazon has everything already.', sub: "1 of them is stored and shipped by Amazon. Its stock there can't be set to 0 from here." }))
  })

  it('says that it is under way when the channel takes its time', async () => {
    vi.useFakeTimers()
    let answer = (_: unknown) => {}
    vi.stubGlobal('fetch', vi.fn(() => new Promise(r => { answer = r })))
    render(<Harness channel="amazon" listed />)
    press('send')
    expect(showToast).not.toHaveBeenCalled()
    await act(async () => { vi.advanceTimersByTime(900) })
    expect(toast()).toMatchObject({ kind: 'info', text: 'Sending to Amazon…' })
    vi.useRealTimers()
    await act(async () => answer(res({ ok: true, products: 1, sent: 1, off: 0, theirs: 0, failed: 0, problems: [] })))
    await waitFor(() => expect(toast().text).toBe('1 listing sent to Amazon.'))
  })
})

describe('many at once', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`)
  /** Sends answer for their part; `ids` names the products. */
  const server = (named: string[], more = 0, over: (b: any) => unknown = () => undefined) =>
    routeFetch([
      [
        '/products',
        (_u: string, init?: RequestInit) => {
          const b = JSON.parse(String(init!.body))
          const own = over(b)
          if (own) return own
          if (b.preview) return res({ products: 30, there: 12, theirs: 0 })
          if (b.action === 'ids') return res({ ids: named, more })
          if (b.action === 'send') return res({ ok: true, products: b.ids.length, sent: b.remove ? 0 : b.ids.length, off: b.remove ? b.ids.length : 0, still: 0, theirs: 0, failed: 0, problems: [] })
          return res({ ...chosen, changed: 30 })
        },
      ],
    ])
  const line = () => screen.getByRole('status')

  it('sends what the filters match in parts of 50, and adds up what came of it in a line', async () => {
    const fetch = server(ids(120))
    render(<Harness channel="amazon" listed what={{ filter: 'brand_id=b1' }} />)
    press('send many')
    await waitFor(() => expect(done).toHaveBeenCalledWith({ whole: true, done: 120 }))
    const sent = posts(fetch)
    expect(sent[0]).toEqual({ action: 'ids', filter: 'brand_id=b1' })
    expect(sent.slice(1).map(b => b.ids.length)).toEqual([50, 50, 20])
    expect(sent.slice(1).flatMap(b => b.ids)).toEqual(ids(120))
    expect(line()).toHaveTextContent('120 listings sent to Amazon.')
    expect(changed).toHaveBeenCalled()
    expect(showToast).not.toHaveBeenCalled()
  })

  it('shows how far it has come, and stops after the part that runs', async () => {
    let release = () => {}
    const fetch = server(ids(120), 0, b =>
      b.action === 'send' ? new Promise(r => { release = () => r(res({ ok: true, products: 50, sent: 50, off: 0, theirs: 0, failed: 0, problems: [] })) }) : undefined
    )
    render(<Harness channel="amazon" listed what={{ filter: '' }} />)
    press('send many')
    await waitFor(() => expect(posts(fetch)).toHaveLength(2))
    expect(line()).toHaveTextContent('Sending to Amazon…0 of 120')
    press('Stop')
    expect(screen.getByRole('button', { name: 'Stopping…' })).toBeDisabled()
    await act(async () => release())
    await waitFor(() => expect(done).toHaveBeenCalledWith({ whole: false, done: 50 }))
    expect(posts(fetch)).toHaveLength(2)
    expect(line()).toHaveTextContent('50 listings sent to Amazon.Stopped after 50 of 120.')
  })

  it('ends where a part is refused, with what went before it and what could not go', async () => {
    let parts = 0
    server(ids(70), 0, b =>
      b.action !== 'send' ? undefined
      : ++parts === 1 ? res({ ok: true, products: 50, sent: 48, off: 0, theirs: 0, failed: 2, problems: [{ sku: 'SW', error: 'No HSN code' }, { sku: 'GL', error: 'No price' }] })
      : res({ error: 'Amazon is busy.' }, false)
    )
    render(<Harness channel="amazon" listed what={{ filter: '' }} />)
    press('send many')
    await waitFor(() => expect(done).toHaveBeenCalledWith({ whole: false, done: 50 }))
    for (const text of ['48 listings sent to Amazon.', "2 listings couldn't be sent.", 'SW: No HSN code', 'GL: No price', 'Stopped after 50 of 70: Amazon is busy.']) expect(line()).toHaveTextContent(text)
  })

  it('leaves more than one run takes to the server, as before', async () => {
    const fetch = server(['p1'], 6000, b => (b.action === 'send' ? res({ ok: true, started: true, products: 6001 }) : undefined))
    render(<Harness channel="amazon" listed what={{ filter: 'brand_id=b1' }} />)
    press('send many')
    await waitFor(() => expect(done).toHaveBeenCalledWith({ whole: true, done: 6001 }))
    expect(posts(fetch)).toEqual([{ action: 'ids', filter: 'brand_id=b1' }, { action: 'send', filter: 'brand_id=b1' }])
    expect(line()).toHaveTextContent('6,001 products are being sent. The change history shows the result.')
  })

  it('puts many on, says how many wait for their brand, and sends them on wish', async () => {
    const fetch = server(['p1', 'p2'], 0, b => (b.action === 'choose' ? res({ ...chosen, changed: 30, held: 4 }) : undefined))
    render(<Harness channel="amazon" listed what={{ filter: 'brand_id=b1' }} count={30} />)
    press('choose many')
    await waitFor(() => expect(done).toHaveBeenCalledWith(true))
    expect(posts(fetch)).toEqual([{ action: 'choose', listed: true, filter: 'brand_id=b1' }])
    for (const text of ['30 products are chosen for Amazon.', "4 of them have a brand Amazon hasn't approved, so they aren't sent there.", 'The next push sends what is new.']) expect(line()).toHaveTextContent(text)
    expect(changed).toHaveBeenCalledWith('B')
    fireEvent.click(within(line()).getByRole('button', { name: 'Send now' }))
    await waitFor(() => expect(line()).toHaveTextContent('2 listings sent to Amazon.'))
    expect(posts(fetch).slice(1)).toEqual([{ action: 'ids', batch: 'B' }, { action: 'send', ids: ['p1', 'p2'] }])
  })

  it('takes many off after the question, and deletes them at Amazon on wish', async () => {
    const fetch = server(['p1', 'p2'])
    render(<Harness channel="amazon" listed={false} what={{ filter: 'listed=true' }} count={30} />)
    press('choose many')
    fireEvent.click(await screen.findByRole('checkbox', { name: /Also delete the listing at Amazon/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Take off/ }))
    await waitFor(() => expect(done).toHaveBeenCalledWith(true))
    expect(posts(fetch)).toEqual([
      { action: 'choose', listed: false, preview: true, filter: 'listed=true' },
      { action: 'choose', listed: false, filter: 'listed=true' },
      { action: 'ids', batch: 'B' },
      { action: 'send', ids: ['p1', 'p2'], remove: true },
    ])
    expect(line()).toHaveTextContent('2 listings are off sale there.')
  })

  it('does nothing when the question is closed, and says what was refused', async () => {
    const fetch = server([], 0, b => (b.action === 'choose' && !b.preview ? res({ error: 'You may not do that.' }, false) : undefined))
    const { unmount } = render(<Harness channel="flipkart" listed={false} what={{ filter: '' }} count={30} />)
    press('choose many')
    await screen.findByRole('dialog')
    press('Cancel')
    await waitFor(() => expect(done).toHaveBeenCalledWith(false))
    expect(posts(fetch)).toHaveLength(1)
    expect(screen.queryByRole('status')).toBeNull()
    unmount()
    render(<Harness channel="flipkart" listed what={{ filter: '' }} count={30} />)
    press('choose many')
    await waitFor(() => expect(done).toHaveBeenLastCalledWith(false))
    expect(line()).toHaveTextContent('You may not do that.')
  })
})

describe('the rule for new products', () => {
  it('waits on wish, and says what stays', async () => {
    const fetch = routeFetch([['/products', res({ ok: true, rule: 'wait' })]])
    const onClose = vi.fn()
    render(<NewProductsDialog channel="ajio" reach={REACH.ajio} rule="list" undecided={12} onClose={onClose} onSaved={changed} />)
    expect(screen.getByRole('dialog')).toHaveTextContent('Products you add to the store are chosen for AJIO by themselves. The next export in the tab Listings has what is new.')
    fireEvent.click(screen.getByRole('switch', { name: 'Choose new products by themselves' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('Products you add to the store wait until you choose them. What is chosen today stays chosen.')
    press('Save')
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(posts(fetch)).toEqual([{ action: 'rule', rule: 'wait' }])
    expect(changed).toHaveBeenCalled()
  })
})
