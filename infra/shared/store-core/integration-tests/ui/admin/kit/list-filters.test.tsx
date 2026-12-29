import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, renderHook, within } from '@testing-library/react'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'

const push = vi.fn()
const replace = vi.fn()
let search = ''
let spCache: { s: string; v: URLSearchParams } = { s: '', v: new URLSearchParams() }
const stableSp = () => (spCache.s === search ? spCache.v : (spCache = { s: search, v: new URLSearchParams(search) }).v)
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => stableSp(),
  usePathname: () => '/admin/orders',
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, options, onChange, placeholder }: any) => (
    <select aria-label={placeholder} value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))
vi.mock('@/components/admin/AdminTypeahead', () => ({ default: () => <input aria-label="typeahead" /> }))
vi.mock('@/components/admin/AdvancedFilterPanel', () => ({
  default: ({ mode, open, title }: any) => (mode === 'sheet' ? (open ? <div role="dialog" aria-label={title}>sheet panel</div> : null) : <div>advanced panel</div>),
  chipLabel: (f: any, p: URLSearchParams) => `${f.label}=${p.get(Array.isArray(f.name) ? f.name[0] : f.name)}`,
  fieldIsActive: (f: any, p: URLSearchParams) => !!p.get(Array.isArray(f.name) ? f.name[0] : f.name),
}))
vi.mock('@/components/admin/kit/saved-views', () => ({
  SavedViewsMenu: () => <button>Views menu</button>,
  ShareFilterLink: () => <button>Share link</button>,
}))
vi.mock('@/components/admin/export/ExportButton', () => ({
  ExportButton: () => <button>Export rows</button>,
}))

import { ListFilters, useFilterQuery } from '@/components/admin/kit/list-filters'
import { TabActionsHost } from '@/components/admin/kit/core'
import { DataTable } from '@/components/admin/kit/data-table'

const fields: any[] = [
  { name: 'status', label: 'Status', type: 'select', quick: true, options: [{ value: 'paid', label: 'Paid' }, { value: 'cod', label: 'COD' }] },
  { name: 'city', label: 'City', type: 'text' },
  { name: ['from', 'to'], label: 'Created', type: 'date' },
]

beforeEach(() => {
  search = ''
  push.mockClear()
  replace.mockClear()
  window.matchMedia = ((q: string) => ({ matches: !q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} })) as any
})

describe('ListFilters', () => {
  it('renders the search, quick select, Filters toggle and the saved-view controls', () => {
    render(<ListFilters entity="orders" fields={fields} search={{ placeholder: 'Search orders' }} exportable />)
    expect(screen.getByRole('textbox', { name: 'Search' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Status' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Filters/ }).length).toBeGreaterThan(0)
    expect(screen.getByText('Views menu')).toBeInTheDocument()
    expect(screen.getByText('Share link')).toBeInTheDocument()
    expect(screen.getByText('Export rows')).toBeInTheDocument()
  })

  it('hides views, share and export when turned off', () => {
    render(<ListFilters entity="orders" fields={fields} views={false} share={false} />)
    expect(screen.queryByText('Views menu')).toBeNull()
    expect(screen.queryByText('Share link')).toBeNull()
    expect(screen.queryByText('Export rows')).toBeNull()
  })

  it('a quick select writes its param', () => {
    render(<ListFilters entity="orders" fields={fields} />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), { target: { value: 'cod' } })
    expect(push).toHaveBeenCalledWith('/admin/orders?status=cod')
  })

  it('shows a chip per active filter and removing one drops its params and the page', () => {
    search = 'status=paid&city=Pune&page=3'
    render(<ListFilters entity="orders" fields={fields} />)
    expect(screen.getByText('Status=paid')).toBeInTheDocument()
    expect(screen.getByText('City=Pune')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove City filter' }))
    expect(push).toHaveBeenCalledWith('/admin/orders?status=paid')
  })

  it("on a phone hands the chips to the line of the list's count and sort, and keeps them while the list is empty", () => {
    search = 'status=paid&city=Pune'
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} })) as any
    const page = (rows: { id: string; name: string }[]) => (
      <>
        <ListFilters entity="orders" fields={fields} />
        <DataTable rows={rows} cols={[{ key: 'name', label: 'Name', render: r => r.name }]} rowKey={r => r.id} exportKey="orders" mobileCard={r => <div>{r.name}</div>} />
      </>
    )
    const { rerender } = render(page([{ id: 'o1', name: 'Bravo' }]))
    const line = document.querySelector('[data-phone-chips]') as HTMLElement
    expect(line.textContent).toMatch(/^1 \D+Status=paidCity=Pune$/)
    // The filter bar's own row stays for computers only.
    expect(screen.getAllByText('Status=paid').find(el => !line.contains(el))!.parentElement!.className).toContain('max-md:hidden')
    fireEvent.click(within(line).getByRole('button', { name: 'Remove Status filter' }))
    expect(push).toHaveBeenCalledWith('/admin/orders?city=Pune')

    rerender(page([]))
    expect(document.querySelector('[data-phone-chips]')).toBeNull()
    expect(screen.getByText('Status=paid').parentElement!.className).not.toContain('max-md:hidden')
  })

  it('counts active advanced filters on the Filters button and toggles the panel', () => {
    search = 'city=Pune'
    render(<ListFilters entity="orders" fields={fields} />)
    const toggle = screen.getByRole('button', { name: 'Filters · 1' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('advanced panel')).toBeNull()
    fireEvent.click(toggle)
    expect(screen.getByText('advanced panel')).toBeInTheDocument()
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
  })

  it('opens the filter sheet from the mobile button', () => {
    search = 'city=Pune'
    render(<ListFilters entity="orders" fields={fields} />)
    expect(screen.queryByRole('dialog', { name: 'Filters' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Filters (1)' }))
    expect(screen.getByRole('dialog', { name: 'Filters' })).toBeInTheDocument()
  })

  it('on an overview tab the period owns the date field', () => {
    search = 'from=2026-01-01'
    render(<ListFilters entity="orders" fields={fields} period />)
    expect(screen.queryByText(/^Created=/)).toBeNull()
  })

  // The tools line is `hidden` in the markup (globals.css shows it on phones, 16px above what follows a first child), so
  // space-y-* passes it over.
  it('has its period first on phones, 8px above the search field, or above the cards the shop added', async () => {
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} })) as any
    const { container } = render(
      <TabActionsHost>
        <ListFilters entity="quotations" fields={[{ name: ['from', 'to'], label: 'Created', type: 'date-range' }]} cards="quotations.list.kpis" />
      </TabActionsHost>
    )
    const line = container.querySelector('[data-tab-tools-inline]')!
    expect(line).toHaveTextContent('All time')
    expect(line.previousElementSibling).toBeNull()
    expect(line.nextElementSibling).toHaveAttribute('hidden')
    const css = await postcss([tailwindcss({ content: [{ raw: line.parentElement!.className }], corePlugins: { preflight: false } })]).process('@tailwind utilities', { from: undefined })
    const below: string[] = []
    css.root.walkDecls('margin-bottom', d => {
      const rule = d.parent as postcss.Rule
      if (rule.selector.endsWith('>[data-tab-tools-inline]')) below.push(`${(rule.parent as postcss.AtRule).params}: ${d.value}${d.important ? ' !important' : ''}`)
    })
    expect(below).toEqual(['not all and (min-width: 768px): 0.5rem !important'])
  })

  describe('the period of a list', () => {
    const dated: any[] = [{ name: ['from', 'to'], label: 'Created', type: 'date-range' }]
    const lit = () => screen.getAllByRole('button', { pressed: true }).map(b => b.textContent)

    it('is All time while no dates are picked', () => {
      render(<ListFilters entity="orders" fields={dated} />)
      expect(lit()).toEqual(['All time'])
    })

    it('is the last days a list reads until dates are picked, with no All time to pick', () => {
      const { rerender } = render(<ListFilters entity="inventory.ledger" fields={dated} windowDays={30} />)
      expect(lit()).toEqual(['30 days'])
      expect(screen.getByRole('button', { name: 'Choose period' })).toHaveTextContent('30 days')
      expect(screen.queryByText('All time')).toBeNull()
      rerender(<ListFilters entity="logs.email" fields={dated} windowDays={7} />)
      expect(lit()).toEqual(['7 days'])
    })

    it('is the dates picked, once there are some', () => {
      search = 'from=2025-01-01&to=2025-01-31'
      render(<ListFilters entity="inventory.ledger" fields={dated} windowDays={30} />)
      expect(screen.queryAllByRole('button', { pressed: true })).toHaveLength(0)
      expect(screen.getByRole('button', { name: 'Choose period' })).toHaveTextContent('2025')
      fireEvent.click(screen.getByRole('button', { name: '30 days' }))
      expect(push.mock.calls[0][0]).toMatch(/^\/admin\/orders\?from=\d{4}-\d\d-\d\d&to=\d{4}-\d\d-\d\d$/)
    })
  })

  it('rewrites an old alias param and pins the tab with a replace', () => {
    search = 'old=paid'
    render(<ListFilters entity="orders" fields={fields} tab="all" aliases={[{ param: 'old', to: 'status' }]} />)
    expect(replace).toHaveBeenCalledTimes(1)
    const url = replace.mock.calls[0][0] as string
    expect(url).toContain('status=paid')
    expect(url).toContain('tab=all')
    expect(replace.mock.calls[0][1]).toEqual({ scroll: false })
  })

  it('does not replace the URL when nothing needs rewriting', () => {
    search = 'status=paid&tab=all'
    render(<ListFilters entity="orders" fields={fields} tab="all" />)
    expect(replace).not.toHaveBeenCalled()
  })

  it('leaves the address alone while an editor over the list closes', () => {
    search = 'view=edit&edit=i1'
    render(<ListFilters entity="invoices" fields={fields} tab="list" />)
    expect(replace).not.toHaveBeenCalled()
  })

  it('shows an N selected option for a multi-value quick filter', () => {
    search = 'status=paid|cod'
    render(<ListFilters entity="orders" fields={fields} />)
    expect(screen.getByRole('option', { name: 'Status: 2 selected' })).toBeInTheDocument()
  })
})

describe('useFilterQuery', () => {
  it('builds the canonical query from the URL, omitting what is asked', () => {
    search = 'status=paid&city=Pune&page=2&search=shirt'
    const { result } = renderHook(() => useFilterQuery(fields, { omit: ['city'] }))
    const q = new URLSearchParams(result.current)
    expect(q.get('status')).toBe('paid')
    expect(q.get('city')).toBeNull()
    expect(q.get('page')).toBeNull()
    expect(q.get('search')).toBe('shirt')
  })

  it('leaves the search out when search is false', () => {
    search = 'search=shirt&status=paid'
    const { result } = renderHook(() => useFilterQuery(fields, { search: false }))
    expect(new URLSearchParams(result.current).get('search')).toBeNull()
  })
})
