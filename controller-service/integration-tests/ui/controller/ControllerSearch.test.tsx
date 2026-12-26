import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, act, within } from '@testing-library/react'

const m = vi.hoisted(() => ({ push: vi.fn(), toggleTheme: vi.fn(), toggleSidebar: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: m.push }) }))
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light', toggleTheme: m.toggleTheme }) }))

import ControllerSearch, { CONTROLLER_SEARCH_OPEN } from '@controller/components/controller/search/ControllerSearch'
import type { AdminSearchEntry } from '@/lib/admin/search/types'

Element.prototype.scrollIntoView = () => {}

const RECENT_KEY = 'jeffi.controller.search.recent.u1'

const entries: AdminSearchEntry[] = [
  { id: 'page:/tenants', kind: 'page', label: 'Stores', href: '/tenants', group: 'Tenants' },
  { id: 'page:/pricing', kind: 'page', label: 'Pricing', href: '/pricing', group: 'Pricing' },
  { id: 'tab:/pricing:ai', kind: 'tab', label: 'AI', href: '/pricing?tab=ai', parent: 'Pricing', group: 'Pricing' },
  { id: 'action:invite-member', kind: 'action', label: 'Invite a team member', href: '/team?invite=1' },
]

const groups = [{ type: 'tenants', label: 'Stores', items: [{ id: 't1', label: 'Acme Audio', sublabel: 'acme · o@acme.test', href: '/tenants/t1' }] }]

let desktop = true
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  desktop = true
  localStorage.clear()
  vi.clearAllMocks()
  fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ groups }) }))
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: desktop && q.includes('1024'), addEventListener() {}, removeEventListener() {} }))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const renderIt = () => render(<ControllerSearch entries={entries} userId="u1" onToggleSidebar={m.toggleSidebar} />)
const field = () => screen.getAllByRole('combobox')[0] as HTMLInputElement
const focusField = () => act(() => field().focus())
const type = (v: string) => fireEvent.change(document.activeElement as HTMLInputElement, { target: { value: v } })
const key = (k: string, opts: Record<string, unknown> = {}) => fireEvent.keyDown(document.activeElement as HTMLElement, { key: k, ...opts })
const records = async () => {
  await act(async () => {
    await new Promise(r => setTimeout(r, 200))
  })
}

describe('ControllerSearch in the top bar', () => {
  it('drops down on focus with pages and quick actions, and closes on blur', () => {
    renderIt()
    expect(field().getAttribute('aria-label')).toBe('Search the controller')
    expect(screen.queryByRole('listbox')).toBeNull()
    focusField()
    expect(within(screen.getByRole('group', { name: 'Go to' })).getByText('Stores')).toBeTruthy()
    const actions = screen.getByRole('group', { name: 'Quick actions' })
    expect(within(actions).getByText('Invite a team member')).toBeTruthy()
    expect(within(actions).getByText('Switch to dark mode')).toBeTruthy()
    act(() => field().blur())
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('focuses on Ctrl+K, "/" and the open event', () => {
    renderIt()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(document.activeElement).toBe(field())
    act(() => field().blur())
    fireEvent.keyDown(document.body, { key: '/' })
    expect(document.activeElement).toBe(field())
    act(() => field().blur())
    act(() => {
      window.dispatchEvent(new Event(CONTROLLER_SEARCH_OPEN))
    })
    expect(document.activeElement).toBe(field())
  })

  it('predicts pages and tabs as you type and opens the pick with Enter', () => {
    renderIt()
    focusField()
    type('ai')
    expect(screen.getByRole('option', { name: /AI/ }).getAttribute('aria-selected')).toBe('true')
    key('Enter')
    expect(m.push).toHaveBeenCalledWith('/pricing?tab=ai')
    expect(field().value).toBe('')
  })

  it('completes the top prediction inline and accepts it with Tab', () => {
    const { container } = renderIt()
    focusField()
    type('Pric')
    expect(container.querySelector('[aria-hidden] .text-foreground-muted')?.textContent).toBe('ing')
    key('Tab')
    expect(field().value).toBe('Pricing')
  })

  it('accepts the inline prediction with the arrow that points forward in right-to-left text', () => {
    const real = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) =>
      new Proxy(real(el, pseudo), {
        get: (s, k) => {
          if (k === 'direction') return 'rtl'
          const v = Reflect.get(s, k)
          return typeof v === 'function' ? v.bind(s) : v
        },
      }))
    renderIt()
    focusField()
    type('Pric')
    key('ArrowRight')
    expect(field().value).toBe('Pric')
    key('ArrowLeft')
    expect(field().value).toBe('Pricing')
    vi.restoreAllMocks()
  })

  it('searches records after a pause and opens a hit', async () => {
    renderIt()
    focusField()
    type('acme')
    await records()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/controller/search?q=acme')
    const group = screen.getByRole('group', { name: 'Stores' })
    expect(within(group).getByText('Acme Audio')).toBeTruthy()
    expect(within(group).getByText('acme · o@acme.test')).toBeTruthy()
    fireEvent.click(within(group).getByRole('option'))
    expect(m.push).toHaveBeenCalledWith('/tenants/t1')
  })

  it('does not search for a single character and reuses a cached query', async () => {
    renderIt()
    focusField()
    type('a')
    await records()
    expect(fetchMock).not.toHaveBeenCalled()
    type('acme')
    await records()
    type('ac')
    await records()
    type('acme')
    await records()
    expect(fetchMock.mock.calls.filter(c => c[0].endsWith('q=acme'))).toHaveLength(1)
  })

  it('remembers picks per member and shows them first on focus', async () => {
    const { unmount } = renderIt()
    focusField()
    type('acme')
    await records()
    fireEvent.click(within(screen.getByRole('group', { name: 'Stores' })).getByRole('option'))
    expect(JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')[0]).toMatchObject({ id: 'entity:tenants:t1', label: 'Acme Audio', type: 'tenants' })
    unmount()
    renderIt()
    focusField()
    const recent = screen.getByRole('group', { name: 'Recent' })
    expect(within(recent).getByText('Acme Audio')).toBeTruthy()
    expect(within(recent).getByText('Store')).toBeTruthy()
    fireEvent.click(within(recent).getByRole('button', { name: 'Clear' }))
    expect(localStorage.getItem(RECENT_KEY)).toBeNull()
  })

  it('keeps each member’s history separate', () => {
    localStorage.setItem('jeffi.controller.search.recent.other', JSON.stringify([{ id: 'page:/pricing', kind: 'page', label: 'Pricing', href: '/pricing' }]))
    renderIt()
    focusField()
    expect(screen.queryByRole('group', { name: 'Recent' })).toBeNull()
  })

  it('drops recents for pages the member can no longer open', () => {
    localStorage.setItem(RECENT_KEY, JSON.stringify([{ id: 'page:/billing', kind: 'page', label: 'Billing', href: '/billing' }, { id: 'entity:support:c1', kind: 'entity', type: 'support', label: 'Hi', href: '/support?c=c1' }]))
    renderIt()
    focusField()
    expect(screen.queryByRole('group', { name: 'Recent' })).toBeNull()
  })

  it('runs commands', () => {
    renderIt()
    focusField()
    fireEvent.click(screen.getByRole('option', { name: /Switch to dark mode/ }))
    expect(m.toggleTheme).toHaveBeenCalled()
    focusField()
    fireEvent.click(screen.getByRole('option', { name: /Collapse or expand sidebar/ }))
    expect(m.toggleSidebar).toHaveBeenCalled()
  })

  it('moves with the arrows, clears on the first Escape and closes on the second', () => {
    renderIt()
    focusField()
    const opts = () => screen.getAllByRole('option')
    key('ArrowDown')
    expect(opts()[1].getAttribute('aria-selected')).toBe('true')
    key('ArrowUp')
    expect(opts()[0].getAttribute('aria-selected')).toBe('true')
    type('pri')
    key('Escape')
    expect(field().value).toBe('')
    expect(screen.queryByRole('listbox')).toBeTruthy()
    key('Escape')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('says when nothing matches, after saying it is searching', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ groups: [] }) })
    renderIt()
    focusField()
    type('zzzzq')
    expect(screen.getByText('Searching…')).toBeTruthy()
    await records()
    expect(screen.getByText('Nothing matches “zzzzq”')).toBeTruthy()
  })

  it('opens a new tab on Ctrl+Enter and remembers the pick', () => {
    const open = vi.fn()
    vi.stubGlobal('open', open)
    renderIt()
    focusField()
    type('stores')
    key('Enter', { ctrlKey: true })
    expect(open).toHaveBeenCalledWith('/tenants', '_blank', 'noopener')
    expect(m.push).not.toHaveBeenCalled()
    expect(JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')[0].id).toBe('page:/tenants')
  })

  it('turns into a full-screen field on mobile', () => {
    desktop = false
    renderIt()
    fireEvent.click(screen.getByRole('button', { name: 'Search the controller' }))
    const input = screen.getAllByRole('combobox')[screen.getAllByRole('combobox').length - 1] as HTMLInputElement
    fireEvent.change(input, { target: { value: 'pricing' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(m.push).toHaveBeenCalledWith('/pricing')
    expect(screen.queryByRole('button', { name: 'Close search' })).toBeNull()
  })
})
