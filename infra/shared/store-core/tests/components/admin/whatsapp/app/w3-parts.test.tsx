import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

// The smaller pieces of the in-chat actions, each on its own.

const h = vi.hoisted(() => ({ agent: null as any, scope: true }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useHasScope: () => h.scope, useCanWrite: () => true }))
vi.mock('@/contexts/AdminAgentContext', () => ({
  useAdminAgent: () => {
    if (!h.agent) throw new Error('useAdminAgent must be used within an AdminAgentProvider')
    return h.agent
  },
}))

import SellTools from '@/components/admin/whatsapp/app/info/orders/SellTools'
import { ActBtn, Note, Panel } from '@/components/admin/whatsapp/app/info/orders/ui'
import AskAiBridge, { AI_PREFIX, aiContext } from '@/components/admin/whatsapp/app/thread/composer/AskAiBridge'
import LinksTab from '@/components/admin/whatsapp/app/thread/picker/LinksTab'
import StockDetail from '@/components/admin/whatsapp/app/thread/picker/StockDetail'

const fetchMock = vi.fn()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))

beforeEach(() => {
  h.agent = null
  h.scope = true
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

describe('order panel kit', () => {
  it('renders a titled panel, a note and a busy-aware button', () => {
    const click = vi.fn()
    render(
      <Panel title="Sell">
        <Note tone="warn">Careful</Note>
        <ActBtn onClick={click}>Go</ActBtn>
        <ActBtn busy label="Wait">Wait</ActBtn>
      </Panel>
    )
    expect(screen.getByText('Sell')).toBeTruthy()
    expect(screen.getByText('Careful')).toBeTruthy()
    fireEvent.click(screen.getByText('Go'))
    expect(click).toHaveBeenCalled()
  })
})

describe('SellTools', () => {
  it('asks to save the customer first when the chat has none', () => {
    render(<SellTools chat={{ id: 's1' } as any} ctx={{ customer: null, orders: [], window: { open: true } } as any} reload={vi.fn()} />)
    expect(screen.getByText(/Save the customer first/)).toBeTruthy()
  })

  it('previews the last order before anything is created', async () => {
    fetchMock.mockImplementation(() => json({ lines: [{ productId: 'p1', variantId: null, name: 'Hammer', qty: 1, unitPrice: 250, lineTotal: 250 }], skipped: [], total: 250, orderNumber: '0999' }))
    render(<SellTools chat={{ id: 's1' } as any} ctx={{ customer: { id: 'u1' }, orders: [], window: { open: true }, capabilities: {} } as any} reload={vi.fn()} />)
    fireEvent.click(screen.getByText('Reorder last order'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ action: 'reorder_preview' })
    expect(await screen.findByText(/Hammer/)).toBeTruthy()
  })

  it('names the pack that is sold, and sends it with the order', async () => {
    const box = { unit: 'box', display_label: 'Box of 10', dimension: 'count' }
    fetchMock.mockImplementation(() => json({ lines: [{ productId: 'p1', variantId: null, name: 'Hammer', qty: 2, unitPrice: 1000, lineTotal: 2000, unit: box }], skipped: [], total: 2000, orderNumber: '0999' }))
    render(<SellTools chat={{ id: 's1' } as any} ctx={{ customer: { id: 'u1' }, orders: [], window: { open: true }, capabilities: {} } as any} reload={vi.fn()} />)
    fireEvent.click(screen.getByText('Reorder last order'))
    expect((await screen.findByText(/Hammer/)).textContent).toBe('Hammer × 2 Box of 10')
    fireEvent.click(screen.getByText(/^Create unpaid order/))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({ action: 'create', items: [{ productId: 'p1', qty: 2, unit: 'box' }] })
  })
})

describe('AskAiBridge', () => {
  it('matches the @AI prefix and builds the chat context', () => {
    expect(AI_PREFIX.test('@AI what did they order?')).toBe(true)
    expect(AI_PREFIX.test('@aiden')).toBe(false)
    expect(aiContext('u1')).toEqual({ path: '/admin/whatsapp', section: 'whatsapp', entity: { kind: 'customer', id: 'u1' } })
    expect(aiContext(null)).toEqual({ path: '/admin/whatsapp', section: 'whatsapp' })
  })

  it('hands the composer the assistant when it is on and allowed', async () => {
    const openAgent = vi.fn()
    h.agent = { enabled: true, openAgent }
    const onAi = vi.fn()
    render(<AskAiBridge onAi={onAi} />)
    await waitFor(() => expect(onAi).toHaveBeenCalledWith(expect.objectContaining({ ask: expect.any(Function) })))
    const ai = onAi.mock.calls.find(([a]) => a)![0]
    ai.ask('hi', aiContext('u1'))
    expect(openAgent).toHaveBeenCalledWith({ prompt: 'hi', context: aiContext('u1') })
  })

  it('stays off without agent:write, and without a provider', async () => {
    h.agent = { enabled: true, openAgent: vi.fn() }
    h.scope = false
    const onAi = vi.fn()
    render(<AskAiBridge onAi={onAi} />)
    await waitFor(() => expect(onAi).toHaveBeenCalledWith(null))
    cleanup()
    h.agent = null
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onAi2 = vi.fn()
    render(<AskAiBridge onAi={onAi2} />)
    expect(onAi2).toHaveBeenCalledWith(null)
    quiet.mockRestore()
  })
})

describe('LinksTab', () => {
  it('lists offers and collections and sends one', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === 'POST' ? json({ message: { id: 'm1' } }) : json({ links: [{ kind: 'offer', id: 'o1', title: 'Diwali', subtitle: 'Sale' }, { kind: 'collection', id: 'c1', title: 'Hand Tools', subtitle: null }] })
    )
    const onSent = vi.fn()
    render(<LinksTab chatId="s1" canWrite onSent={onSent} onWindowClosed={vi.fn()} />)
    fireEvent.click(await screen.findByLabelText('Send link to Diwali'))
    await waitFor(() => expect(onSent).toHaveBeenCalledWith([{ id: 'm1' }]))
    const post = fetchMock.mock.calls.find(([, i]) => i?.method === 'POST')!
    expect(JSON.parse(post[1].body)).toEqual({ kind: 'offer', id: 'o1' })
  })

  it('read-only: no send buttons; window closed is reported', async () => {
    fetchMock.mockImplementation(() => json({ links: [{ kind: 'offer', id: 'o1', title: 'Diwali', subtitle: null }] }))
    render(<LinksTab chatId="s1" canWrite={false} onSent={vi.fn()} onWindowClosed={vi.fn()} />)
    expect(await screen.findByText('Diwali')).toBeTruthy()
    expect(screen.queryByLabelText('Send link to Diwali')).toBeNull()
    cleanup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === 'POST' ? json({ error: 'closed', code: 'window_closed' }, 409) : json({ links: [{ kind: 'offer', id: 'o1', title: 'Diwali', subtitle: null }] })
    )
    const closed = vi.fn()
    render(<LinksTab chatId="s1" canWrite onSent={vi.fn()} onWindowClosed={closed} />)
    fireEvent.click(await screen.findByLabelText('Send link to Diwali'))
    await waitFor(() => expect(closed).toHaveBeenCalled())
  })
})

describe('StockDetail', () => {
  const base = { productId: 'p1', variantId: null, name: 'Hook', price: 100, sku: null, score: 1, imageUrl: null, url: null, stockStatus: 'Out of Stock' } as any
  const props = { canWrite: true, pending: new Set<string>(), picked: new Set<string>(), onToggle: vi.fn(), onNotify: vi.fn(), busyKey: null }

  it('an out-of-stock product without variants offers "Notify when back"', () => {
    const onNotify = vi.fn()
    render(<StockDetail {...props} onNotify={onNotify} m={{ ...base, inStock: false, variants: [] }} />)
    fireEvent.click(screen.getByLabelText('Notify when Hook is back in stock'))
    expect(onNotify).toHaveBeenCalledWith('p1', null)
  })

  it('in-stock variants are pickable, out-of-stock ones notify, waiting ones say so', () => {
    const onToggle = vi.fn()
    const m = { ...base, inStock: true, variants: [{ variantId: 'v1', name: '2 in', sku: null, price: 90, inStock: true }, { variantId: 'v2', name: '3 in', sku: null, price: 95, inStock: false }] }
    render(<StockDetail {...props} onToggle={onToggle} m={m} pending={new Set(['p1:v2'])} />)
    fireEvent.click(screen.getByText('2 in'))
    expect(onToggle).toHaveBeenCalledWith(expect.objectContaining({ variantId: 'v1', name: 'Hook (2 in)', price: 90 }))
    expect(screen.getByText('Will be told')).toBeTruthy()
  })

  it('read-only: no notify button', () => {
    render(<StockDetail {...props} canWrite={false} m={{ ...base, inStock: false, variants: [] }} />)
    expect(screen.queryByLabelText('Notify when Hook is back in stock')).toBeNull()
  })
})
