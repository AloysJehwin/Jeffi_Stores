import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, act, within } from '@testing-library/react'

const m = vi.hoisted(() => ({ push: vi.fn(), toggleTheme: vi.fn(), openAgent: vi.fn() }))
const router = { push: m.push }
const theme = { resolvedTheme: 'light', toggleTheme: m.toggleTheme, mounted: true }
const agent = { enabled: true, openAgent: m.openAgent }

vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/admin' }))
vi.mock('@/contexts/AdminHostContext', () => ({ useAdminHost: () => '' }))
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => theme }))
vi.mock('@/contexts/AdminAgentContext', () => ({ useAdminAgent: () => agent }))
vi.mock('@/lib/shared/admin-path', () => ({ ap: (p: string) => p }))

import AdminSearch, { ADMIN_SEARCH_OPEN, formatCombo } from '@/components/admin/search/AdminSearch'
import type { AdminSearchEntry } from '@/lib/admin/search/types'

Element.prototype.scrollIntoView = () => {}

const RECENT_KEY = 'jeffi.admin.search.recent.a1'

const entries: AdminSearchEntry[] = [
  { id: 'page:/admin/orders', kind: 'page', label: 'Orders', href: '/admin/orders', group: 'Sales' },
  { id: 'page:/admin/products', kind: 'page', label: 'Products', href: '/admin/products', group: 'Catalogue' },
  { id: 'tab:/admin/financial:pl', kind: 'tab', label: 'P&L', href: '/admin/financial?tab=pl', parent: 'Financial', group: 'Finance' },
  { id: 'action:new-product', kind: 'action', label: 'New product', href: '/admin/products/add', shortcut: 'mod+shift+p' },
]

const groups = [{ type: 'products', label: 'Products', items: [{ id: 'p1', label: 'Bolt M8', sublabel: 'SKU-8', href: '/admin/products/p1/view' }] }]

let desktop = true

beforeEach(() => {
  desktop = true
  localStorage.clear()
  m.push.mockClear()
  m.toggleTheme.mockClear()
  m.openAgent.mockClear()
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ groups }) })))
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: desktop && q.includes('1024'), addEventListener() {}, removeEventListener() {} }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const renderIt = () => render(<AdminSearch entries={entries} adminId="a1" />)
const field = () => screen.getAllByRole('combobox')[0] as HTMLInputElement
const listbox = () => screen.queryByRole('listbox')
const focusField = () => act(() => field().focus())
const type = (v: string) => fireEvent.change(document.activeElement as HTMLInputElement, { target: { value: v } })
const key = (k: string, opts: Record<string, unknown> = {}) => fireEvent.keyDown(document.activeElement as HTMLElement, { key: k, ...opts })

describe('AdminSearch in the top bar', () => {
  it('is a search field that drops down on focus and closes on blur', () => {
    renderIt()
    expect(field().getAttribute('aria-expanded')).toBe('false')
    expect(listbox()).toBeNull()
    focusField()
    expect(field().getAttribute('aria-expanded')).toBe('true')
    expect(listbox()).toBeTruthy()
    act(() => field().blur())
    expect(listbox()).toBeNull()
  })

  it('shows pages and quick actions before any history', () => {
    renderIt()
    focusField()
    expect(within(screen.getByRole('group', { name: 'Go to' })).getByText('Orders')).toBeTruthy()
    const actions = screen.getByRole('group', { name: 'Quick actions' })
    expect(within(actions).getByText('New product')).toBeTruthy()
    expect(within(actions).getByText('Switch to dark mode')).toBeTruthy()
  })

  it('focuses the field on Ctrl+K, "/" and the open event, but not "/" inside another input', () => {
    renderIt()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(document.activeElement).toBe(field())
    act(() => field().blur())

    const other = document.createElement('input')
    document.body.appendChild(other)
    fireEvent.keyDown(other, { key: '/' })
    expect(document.activeElement).not.toBe(field())
    other.remove()
    fireEvent.keyDown(document.body, { key: '/' })
    expect(document.activeElement).toBe(field())
    act(() => field().blur())

    act(() => {
      window.dispatchEvent(new Event(ADMIN_SEARCH_OPEN))
    })
    expect(document.activeElement).toBe(field())
  })

  it('predicts as you type and opens the highlighted result with Enter', () => {
    renderIt()
    focusField()
    type('p&l')
    expect(screen.getByRole('option', { name: /P&L/ }).getAttribute('aria-selected')).toBe('true')
    key('Enter')
    expect(m.push).toHaveBeenCalledWith('/admin/financial?tab=pl')
    expect(listbox()).toBeNull()
    expect(field().value).toBe('')
  })

  it('completes the top prediction inline and accepts it with Tab', () => {
    const { container } = renderIt()
    focusField()
    type('Prod')
    const ghost = container.querySelector('[aria-hidden] .text-foreground-muted')
    expect(ghost?.textContent).toBe('ucts')
    key('Tab')
    expect(field().value).toBe('Products')
  })

  it('accepts the prediction with ArrowRight at the end of the text', () => {
    renderIt()
    focusField()
    type('ord')
    field().setSelectionRange(3, 3)
    key('ArrowRight')
    expect(field().value).toBe('Orders')
  })

  it('moves the selection with the arrow keys', () => {
    renderIt()
    focusField()
    const opts = () => screen.getAllByRole('option')
    expect(opts()[0].getAttribute('aria-selected')).toBe('true')
    key('ArrowDown')
    expect(opts()[1].getAttribute('aria-selected')).toBe('true')
    key('ArrowUp')
    expect(opts()[0].getAttribute('aria-selected')).toBe('true')
  })

  it('clears the text on the first Escape and closes on the second', () => {
    renderIt()
    focusField()
    type('orders')
    key('Escape')
    expect(field().value).toBe('')
    expect(listbox()).toBeTruthy()
    key('Escape')
    expect(listbox()).toBeNull()
  })

  it('shows records after the debounce, remembers the pick and lists it as history', async () => {
    renderIt()
    focusField()
    type('bolt')
    const hit = await screen.findByText('Bolt M8')
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(String((fetch as any).mock.calls[0][0])).toBe('/api/admin/search?q=bolt')
    expect(within(screen.getByRole('group', { name: 'Products' })).getByText('Bolt M8')).toBeTruthy()
    fireEvent.click(hit)
    expect(m.push).toHaveBeenCalledWith('/admin/products/p1/view')
    expect(JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')[0]).toMatchObject({ id: 'entity:products:p1', kind: 'entity', type: 'products' })

    focusField()
    const recent = screen.getByRole('group', { name: 'Recent' })
    expect(within(recent).getByText('Bolt M8')).toBeTruthy()
    fireEvent.click(within(recent).getByRole('button', { name: 'Clear' }))
    expect(screen.queryByRole('group', { name: 'Recent' })).toBeNull()
    expect(localStorage.getItem(RECENT_KEY)).toBeNull()
  })

  it('does not fetch records for a single character', async () => {
    renderIt()
    focusField()
    type('b')
    await new Promise(r => setTimeout(r, 250))
    expect(fetch).not.toHaveBeenCalled()
  })

  it('runs commands and hands the query to the AI agent', () => {
    renderIt()
    focusField()
    fireEvent.click(screen.getByRole('option', { name: /Switch to dark mode/ }))
    expect(m.toggleTheme).toHaveBeenCalledTimes(1)
    focusField()
    type('bolt')
    fireEvent.click(screen.getByRole('option', { name: /Ask the AI agent/ }))
    expect(m.openAgent).toHaveBeenCalledWith({ prompt: 'bolt' })
  })
})

describe('AdminSearch on mobile', () => {
  it('turns the top bar into the search field and closes from the back button', () => {
    desktop = false
    renderIt()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(screen.getAllByRole('combobox')).toHaveLength(2)
    expect(listbox()).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close search' }))
    expect(screen.getAllByRole('combobox')).toHaveLength(1)
    expect(listbox()).toBeNull()
  })

  it('opens from the search icon and clears the text', () => {
    desktop = false
    renderIt()
    fireEvent.click(screen.getByRole('button', { name: 'Search the admin' }))
    const mobile = screen.getAllByRole('combobox')[1] as HTMLInputElement
    fireEvent.change(mobile, { target: { value: 'orders' } })
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(mobile.value).toBe('')
  })
})

describe('AdminSearch, what the phone shows', () => {
  it('completes in the size of the typed text, which globals.css sets to 16px in a field', () => {
    desktop = false
    renderIt()
    fireEvent.click(screen.getByRole('button', { name: 'Search the admin' }))
    const input = screen.getAllByRole('combobox')[1]
    fireEvent.change(input, { target: { value: 'Prod' } })
    const ghost = input.parentElement!.querySelector('div[aria-hidden]')!
    expect(ghost.textContent).toBe('Products')
    expect(ghost.classList.contains('max-md:text-[16px]')).toBe(true)
  })

  it('names the counter sales and requests for quotation it found', async () => {
    const items = [{ id: 'r1', label: 'No 1', href: '/admin/x' }]
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ groups: [{ type: 'cash_sales', label: '-', items }, { type: 'business_rfqs', label: '-', items }] }) })))
    renderIt()
    focusField()
    type('no 1')
    expect(await screen.findByRole('group', { name: 'Cash sales' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Business RFQs' })).toBeTruthy()
  })
})

describe('formatCombo', () => {
  it('formats for Mac and others', () => {
    expect(formatCombo('mod+shift+p', true)).toEqual(['⌘', '⇧', 'P'])
    expect(formatCombo('mod+shift+p', false)).toEqual(['Ctrl', 'Shift', 'P'])
    expect(formatCombo('alt+k', true)).toEqual(['⌥', 'K'])
  })
})
