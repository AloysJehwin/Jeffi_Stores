import { useState } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'

const push = vi.fn()
let search = ''
let spCache: { s: string; v: URLSearchParams } = { s: '', v: new URLSearchParams() }
const stableSp = () => (spCache.s === search ? spCache.v : (spCache = { s: search, v: new URLSearchParams(search) }).v)
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => stableSp(),
  usePathname: () => '/admin/things',
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, options, onChange, placeholder }: any) => (
    <select aria-label={placeholder} value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))
let confirmResult = true
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => () => Promise.resolve(confirmResult) }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
vi.mock('@/components/admin/RowActions', () => ({
  default: ({ actions }: any) => (
    <div>
      {actions.map((a: any) => <button key={a.key} onClick={a.onSelect}>{a.label}</button>)}
    </div>
  ),
}))

vi.mock('@/components/admin/AdminTypeahead', () => ({
  default: ({ onSelect }: any) => <button onClick={() => onSelect({ id: '7', label: 'Steel box', href: '/admin/products?search=Steel' })}>suggestion</button>,
}))

import { DataTable, DataToolbar, type DataCol } from '@/components/admin/kit/data-table'
import { Card } from '@/components/admin/kit/card'
import { SelectionBar } from '@/components/admin/kit/selection-bar'
import { useExportRowsSnapshot } from '@/components/admin/export/export-rows'

type R = { id: string; name: string; qty: number }
const rows: R[] = [
  { id: '1', name: 'Bravo', qty: 5 },
  { id: '2', name: 'Alpha', qty: 20 },
  { id: '3', name: 'Charlie', qty: 1 },
]
const cols: DataCol<R>[] = [
  { key: 'name', label: 'Name', render: r => r.name, sort: r => r.name },
  { key: 'qty', label: 'Qty', render: r => String(r.qty), sort: r => r.qty, num: true },
]
const names = () => screen.getAllByRole('row').slice(1).map(r => within(r).getAllByRole('cell')[0].textContent)

function media(matches: boolean) {
  window.matchMedia = ((q: string) => ({ matches, media: q, addEventListener() {}, removeEventListener() {} })) as any
}

beforeEach(() => {
  search = ''
  push.mockClear()
  confirmResult = true
  media(true)
})

describe('DataTable (client mode)', () => {
  it('renders rows and headers', () => {
    render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} />)
    expect(screen.getByRole('columnheader', { name: 'Name' })).toBeInTheDocument()
    expect(names()).toEqual(['Bravo', 'Alpha', 'Charlie'])
  })

  it('writes the sort to the URL on a header click and sorts in memory from ?sort', () => {
    const { rerender } = render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} />)
    fireEvent.click(screen.getByRole('columnheader', { name: 'Name' }))
    expect(push).toHaveBeenCalledWith('/admin/things?sort=name&dir=asc', { scroll: false })
    search = 'sort=name&dir=asc'
    rerender(<DataTable rows={rows} cols={cols} rowKey={r => r.id} />)
    expect(names()).toEqual(['Alpha', 'Bravo', 'Charlie'])
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'ascending')
    search = 'sort=qty&dir=desc'
    rerender(<DataTable rows={rows} cols={cols} rowKey={r => r.id} />)
    expect(names()).toEqual(['Alpha', 'Bravo', 'Charlie'])
    expect(screen.getByRole('columnheader', { name: 'Qty' })).toHaveAttribute('aria-sort', 'descending')
  })

  it('filters rows with the search box', () => {
    render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} search={{ placeholder: 'Find', match: r => r.name }} />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'alp' } })
    expect(names()).toEqual(['Alpha'])
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'zzz' } })
    expect(screen.getByText('Nothing here yet.')).toBeInTheDocument()
  })

  it('shows the loading skeleton, an error and a custom empty state', () => {
    const { rerender } = render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} loading />)
    expect(screen.queryByRole('table')).toBeNull()
    rerender(<DataTable rows={rows} cols={cols} rowKey={r => r.id} error="Server down" />)
    expect(screen.getByText('Could not load this')).toBeInTheDocument()
    expect(screen.getByText('Server down')).toBeInTheDocument()
    rerender(<DataTable rows={[]} cols={cols} rowKey={r => r.id} empty={{ title: 'No things', body: 'Add one' }} />)
    expect(screen.getByText('No things')).toBeInTheDocument()
    expect(screen.getByText('Add one')).toBeInTheDocument()
    rerender(<DataTable rows={[]} cols={cols} rowKey={r => r.id} empty="Plain empty" />)
    expect(screen.getByText('Plain empty')).toBeInTheDocument()
  })

  it('calls onRowClick but not from the row action cell', () => {
    const onRowClick = vi.fn()
    const act = vi.fn()
    render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} onRowClick={onRowClick} rowActions={r => [{ key: 'x', label: `Act ${r.name}`, onSelect: act }]} />)
    fireEvent.click(screen.getByText('Alpha'))
    expect(onRowClick).toHaveBeenCalledWith(rows[1])
    fireEvent.click(screen.getByRole('button', { name: 'Act Alpha' }))
    expect(act).toHaveBeenCalledTimes(1)
    expect(onRowClick).toHaveBeenCalledTimes(1)
  })

  it('hides rows the caller removed', () => {
    render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} hide={r => r.id === '2'} />)
    expect(names()).toEqual(['Bravo', 'Charlie'])
  })

  it('pages an embedded list with the arrows', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: String(i), name: `N${i}`, qty: i }))
    render(<DataTable rows={many} cols={cols} rowKey={r => r.id} paged pageSize={5} noun="things" />)
    expect(names()).toEqual(['N0', 'N1', 'N2', 'N3', 'N4'])
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(names()).toEqual(['N5', 'N6', 'N7', 'N8', 'N9'])
    expect(screen.getByText(/things/)).toBeInTheDocument()
  })

  it('reveals more rows with Load more', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ id: String(i), name: `N${i}`, qty: i }))
    render(<DataTable rows={many} cols={cols} rowKey={r => r.id} pageSize={10} noun="things" />)
    expect(names()).toHaveLength(10)
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(names()).toHaveLength(20)
  })

  it('renders the mobile card layout when the viewport is narrow', () => {
    media(false)
    render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} mobileCard={r => <article>{`card ${r.name}`}</article>} />)
    expect(screen.getByText('card Alpha')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it("puts a tick box beside its own phone cards when rows can be ticked, and none beside a list's own", () => {
    media(false)
    const onChange = vi.fn()
    const { unmount } = render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} autoCards selectable selection={{ selected: new Set(['2']), onChange }} />)
    const boxes = screen.getAllByRole('checkbox', { name: 'Select row' })
    expect(boxes.map(b => (b as HTMLInputElement).checked)).toEqual([false, true, false])
    fireEvent.click(boxes[0])
    expect([...onChange.mock.calls[0][0]].sort()).toEqual(['1', '2'])
    unmount()
    render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} selectable mobileCard={r => <article>{`card ${r.name}`}</article>} />)
    expect(screen.getByText('card Alpha')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('tickCards puts a tick box beside a list\'s own phone cards too', () => {
    media(false)
    const onChange = vi.fn()
    render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} selectable tickCards selection={{ selected: new Set(), onChange }} mobileCard={r => <article>{`card ${r.name}`}</article>} />)
    expect(screen.getByText('card Alpha')).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Select row' })[2])
    expect([...onChange.mock.calls[0][0]]).toEqual(['3'])
  })

  // globals.css turns list cards in a card into rows with a line under all but the last.
  it('in a card its phone cards are rows: from the edge of the title, with no gap between them', async () => {
    media(false)
    render(
      <Card title="Items" flush>
        <DataTable bare rows={rows} cols={cols} rowKey={r => r.id} mobileCard={r => <article data-list-card="">{`card ${r.name}`}</article>} />
      </Card>
    )
    const list = screen.getByText('card Bravo').parentElement!
    expect(list.lastElementChild).toHaveTextContent('card Charlie')
    expect(list.closest('[data-flush]')).not.toBeNull()
    const css = await postcss([tailwindcss({ content: [{ raw: list.className }], corePlugins: { preflight: false } })]).process('@tailwind utilities', { from: undefined })
    const found: string[] = []
    css.root.walkDecls(/^(padding-left|margin-top)$/, d => {
      const { selector } = d.parent as postcss.Rule
      if (selector.startsWith('[data-')) found.push(`${selector.split(' ')[0]}${selector.endsWith('>[data-list-card]') ? ' row' : ''} ${d.prop}: ${d.value}`)
    })
    expect(found.sort()).toEqual(['[data-card] row margin-top: 0px', '[data-flush] padding-left: 1rem'])
  })
})

describe('DataTable selection and bulk actions', () => {
  it('selects rows and runs a confirmed bulk action, then clears the selection', async () => {
    const onRun = vi.fn().mockResolvedValue(undefined)
    render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} selectable bulkActions={[{ key: 'del', label: 'Delete', danger: true, confirm: 'Delete these?', onRun }]} />)
    expect(screen.queryByText(/selected/)).toBeNull()
    const boxes = screen.getAllByRole('checkbox', { name: 'Select row' })
    fireEvent.click(boxes[0])
    fireEvent.click(boxes[2])
    expect(screen.getByText(/2 selected/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await vi.waitFor(() => expect(onRun).toHaveBeenCalledWith([rows[0], rows[2]]))
    await vi.waitFor(() => expect(screen.queryByText(/selected/)).toBeNull())
  })

  it('does not run the action when the confirmation is declined', async () => {
    confirmResult = false
    const onRun = vi.fn()
    render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} selectable bulkActions={[{ key: 'del', label: 'Delete', confirm: 'Sure?', onRun }]} />)
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Select row' })[0])
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await Promise.resolve()
    await Promise.resolve()
    expect(onRun).not.toHaveBeenCalled()
    expect(screen.getByText(/1 selected/)).toBeInTheDocument()
  })

  it('select-all toggles every loaded row and Clear selection resets', () => {
    render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} selectable bulkActions={[{ key: 'a', label: 'Act', onRun: () => {} }]} />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all loaded rows' }))
    expect(screen.getByText(/3 selected/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all loaded rows' }))
    expect(screen.queryByText(/selected/)).toBeNull()
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Select row' })[1])
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(screen.queryByText(/selected/)).toBeNull()
  })

  it('leaves the ticks to a list that holds them itself', () => {
    function List() {
      const [selected, onChange] = useState(new Set(['2']))
      return (
        <>
          <p>{[...selected].sort().join(',') || 'none'}</p>
          <button onClick={() => onChange(new Set())}>None</button>
          <DataTable rows={rows} cols={cols} rowKey={r => r.id} selectable selection={{ selected, onChange }} />
        </>
      )
    }
    render(<List />)
    const boxes = screen.getAllByRole('checkbox', { name: 'Select row' })
    expect(boxes.map(b => (b as HTMLInputElement).checked)).toEqual([false, true, false])
    fireEvent.click(boxes[0])
    expect(screen.getByText('1,2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all loaded rows' }))
    expect(screen.getByText('1,2,3')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'None' }))
    expect(boxes.map(b => (b as HTMLInputElement).checked)).toEqual([false, false, false])
  })

  it('ticks every row with `all`, also those loaded later, and one tick away leaves the others', () => {
    const onChange = vi.fn()
    const list = (some: typeof rows) => <DataTable rows={some} cols={cols} rowKey={r => r.id} selectable selection={{ selected: new Set(['2']), all: true, onChange }} />
    const { rerender } = render(list(rows.slice(0, 2)))
    const checked = () => screen.getAllByRole('checkbox', { name: 'Select row' }).map(b => (b as HTMLInputElement).checked)
    expect(checked()).toEqual([true, true])
    rerender(list(rows))
    expect(checked()).toEqual([true, true, true])
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Select row' })[2])
    expect([...onChange.mock.calls[0][0]].sort()).toEqual(['1', '2'])
  })

  it('on a phone puts the bar of ticked rows after the list, stuck to the bottom; on a computer above it', () => {
    const list = () => <DataTable rows={rows} cols={cols} rowKey={r => r.id} selectable bulkActions={[{ key: 'a', label: 'Act', onRun: () => {} }]} />
    media(false)
    const { unmount } = render(list())
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Select row' })[0])
    const bar = screen.getByText(/1 selected/).closest('[data-selection-bar]')!
    expect(bar.className).toContain('sticky')
    expect(screen.getByRole('table').compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Clear selection' }).className).toContain('hit-44')
    unmount()
    media(true)
    render(list())
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Select row' })[0])
    const top = screen.getByText(/1 selected/).closest('[data-selection-bar]')!
    expect(top.className).not.toContain('sticky')
    expect(screen.getByRole('table').compareDocumentPosition(top) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
  })

  it("keeps the table's own ticks to the rows it has, so the bar counts what its action gets", async () => {
    const onRun = vi.fn()
    const list = (some: R[]) => <DataTable rows={some} cols={cols} rowKey={r => r.id} selectable bulkActions={[{ key: 'a', label: 'Act', onRun }]} />
    const { rerender } = render(list(rows))
    const boxes = screen.getAllByRole('checkbox', { name: 'Select row' })
    fireEvent.click(boxes[0])
    fireEvent.click(boxes[1])
    expect(screen.getByText(/2 selected/)).toBeInTheDocument()
    rerender(list([rows[0], rows[2]]))
    expect(screen.getByText(/1 selected/)).toBeInTheDocument()
    rerender(list(rows))
    expect(screen.getByText(/1 selected/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Act' }))
    await vi.waitFor(() => expect(onRun).toHaveBeenCalledWith([rows[0]]))
  })

  it('counts only the loaded rows of ticks a list holds itself', () => {
    render(<DataTable rows={rows.slice(0, 2)} cols={cols} rowKey={r => r.id} selectable selection={{ selected: new Set(['2', '3']), onChange: vi.fn() }} bulkActions={[{ key: 'a', label: 'Act', onRun: () => {} }]} />)
    expect(screen.getByText(/1 selected/)).toBeInTheDocument()
  })

  it('gives an export the ticked rows, and with `all` none: it takes whatever matches, not only what is loaded', () => {
    const Probe = () => <p>{JSON.stringify(useExportRowsSnapshot('probe'))}</p>
    const list = (all: boolean) => (
      <>
        <DataTable rows={rows.slice(0, 2)} cols={cols} rowKey={r => r.id} exportKey="probe" selectable selection={{ selected: new Set(['2']), all, onChange: vi.fn() }} />
        <Probe />
      </>
    )
    const { rerender } = render(list(false))
    expect(screen.getByText('{"page":["1","2"],"selected":["2"]}')).toBeInTheDocument()
    rerender(list(true))
    expect(screen.getByText('{"page":["1","2"]}')).toBeInTheDocument()
  })
})

describe('SelectionBar', () => {
  it('counts the rows its actions get and clears', () => {
    const clear = vi.fn()
    render(<SelectionBar actions={[]} rows={[rows[0]]} total={3} clear={clear} below={false} />)
    expect(screen.getByText(/1 selected/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(clear).toHaveBeenCalled()
  })
})

describe('DataTable detail', () => {
  it('opens a line under a row, as wide as the table', () => {
    render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} selectable rowActions={() => []} detail={r => r.id === '2' && <p>options of {r.name}</p>} />)
    const cell = screen.getByText('options of Alpha').closest('td')!
    expect(cell).toHaveAttribute('colspan', '4')
    expect(cell.closest('tr')!.previousElementSibling).toHaveTextContent('Alpha')
    expect(screen.getAllByRole('row')).toHaveLength(5)
  })
})

describe('DataTable on a page of its own', () => {
  it('marks the computer table for the tour; a cell that keeps its clicks does not open the row', () => {
    const open = vi.fn()
    render(<DataTable rows={rows} cols={[{ ...cols[0], ownClick: true }, cols[1]]} rowKey={r => r.id} onRowClick={open} tour="items.table" mobile={<p>cards</p>} />)
    expect(document.querySelector('[data-tour="items.table"] table')).toBeTruthy()
    fireEvent.click(screen.getByText('Alpha'))
    expect(open).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('20'))
    expect(open).toHaveBeenCalledWith(rows[1])
  })

  it('loads under the real headings when asked, numbers at the end', () => {
    const { rerender } = render(<DataTable rows={[]} cols={cols} rowKey={r => r.id} loading loadingHeads rowActions={() => []} />)
    expect(screen.getAllByRole('columnheader').map(h => h.textContent)).toEqual(['Name', 'Qty', ''])
    expect(screen.getByRole('columnheader', { name: 'Qty' })).toHaveClass('text-end')
    rerender(<DataTable rows={[]} cols={cols} rowKey={r => r.id} loading rowActions={() => []} />)
    expect(screen.queryAllByRole('columnheader')).toHaveLength(0)
  })

  it('leaves a wide table to cards below lg when asked: a tablet sees the cards', () => {
    window.matchMedia = ((q: string) => ({ matches: q.includes('768px'), media: q, addEventListener() {}, removeEventListener() {} })) as any
    const { container, rerender } = render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} mobile={<p>cards</p>} wideFrom="lg" />)
    expect(screen.getByText('cards')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
    expect(container.querySelector('.lg\\:hidden')).toBeTruthy()
    rerender(<DataTable rows={rows} cols={cols} rowKey={r => r.id} mobile={<p>cards</p>} />)
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.queryByText('cards')).toBeNull()
  })

  it('names the select-all box as the page does', () => {
    render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} selectable selectAllLabel="Select all loaded orders" />)
    expect(screen.getByRole('checkbox', { name: 'Select all loaded orders' })).toBeInTheDocument()
  })

  it('shows a visible heading over the row actions when the page had one, also while loading', () => {
    const { rerender } = render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} rowActions={() => []} actionsLabel="Actions" />)
    expect(screen.getByRole('columnheader', { name: 'Actions' }).querySelector('.sr-only')).toBeNull()
    rerender(<DataTable rows={rows} cols={cols} rowKey={r => r.id} rowActions={() => []} />)
    expect(screen.getAllByRole('columnheader').at(-1)!.querySelector('.sr-only')).not.toBeNull()
    rerender(<DataTable rows={[]} cols={cols} rowKey={r => r.id} loading loadingHeads rowActions={() => []} actionsLabel="Actions" />)
    expect(screen.getAllByRole('columnheader').map(h => h.textContent)).toEqual(['Name', 'Qty', 'Actions'])
  })

  it('puts what a row has besides its actions after them, in the same cell', () => {
    const open = vi.fn()
    render(<DataTable rows={rows.slice(0, 1)} cols={cols} rowKey={r => r.id} onRowClick={open} rowActions={r => [{ key: 'v', label: `View ${r.name}` }]} rowAside={r => <button>{`Convert ${r.name}`}</button>} />)
    const cell = within(screen.getAllByRole('row')[1]).getAllByRole('cell').at(-1)!
    expect(within(cell).getAllByRole('button').map(b => b.textContent)).toEqual(['View Bravo', 'Convert Bravo'])
    fireEvent.click(within(cell).getByRole('button', { name: 'Convert Bravo' }))
    expect(open).not.toHaveBeenCalled()
    expect(screen.getAllByRole('columnheader')).toHaveLength(3)
  })

  it("counts a server-paged list's every row on the phone, not only the page", () => {
    media(false)
    render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} noun="items" mobile={<p>cards</p>} pager={{ page: 1, pageSize: 3, total: 40, hasNext: true, loading: false, setPage: vi.fn() }} />)
    expect(screen.getAllByText((_, el) => el?.textContent === '40 items').length).toBeGreaterThan(0)
  })
})

describe('DataTable infinite source', () => {
  it('shows the first-page error with a Retry that calls it', () => {
    const retry = vi.fn()
    render(<DataTable rows={[]} cols={cols} rowKey={r => r.id} infinite={{ total: null, hasMore: false, loadingMore: false, error: 'Network failed', loadMore: vi.fn(), retry }} />)
    expect(screen.getByText('Network failed')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('shows the loaded rows with a total in the footer', () => {
    render(<DataTable rows={rows} cols={cols} rowKey={r => r.id} noun="items" infinite={{ total: 40, hasMore: true, loadingMore: false, error: null, loadMore: vi.fn() }} />)
    expect(names()).toHaveLength(3)
    expect(screen.getByText(/Showing/)).toHaveTextContent('Showing 3 of 40 items')
  })
})

describe('DataTable server mode and DataToolbar', () => {
  it('renders the server page and a toolbar whose search writes ?search', () => {
    render(<DataTable mode="server" rows={rows} cols={[{ ...cols[0], sortParam: 'name' }, cols[1]]} rowKey={r => r.id} total={3} page={1} pageSize={25} search={{ placeholder: 'Search things' }} />)
    expect(names()).toEqual(['Bravo', 'Alpha', 'Charlie'])
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: ' bra ' } })
    fireEvent.submit(screen.getByRole('textbox', { name: 'Search' }).closest('form')!)
    expect(push).toHaveBeenCalledWith('/admin/things?search=bra')
    fireEvent.click(screen.getByRole('columnheader', { name: 'Name' }))
    expect(push).toHaveBeenLastCalledWith('/admin/things?sort=name&dir=asc', { scroll: false })
  })

  it('DataToolbar writes filters, shows Clear when active and clears them', () => {
    search = 'status=paid&search=x&page=2'
    render(<DataToolbar search={{ placeholder: 'Search' }} filters={[{ name: 'status', label: 'Status', options: [{ value: 'paid', label: 'Paid' }] }]}><span>extra</span></DataToolbar>)
    expect(screen.getByText('extra')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Status' })).toHaveValue('paid')
    fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), { target: { value: '' } })
    expect(push).toHaveBeenLastCalledWith('/admin/things?search=x')
    fireEvent.click(screen.getByRole('button', { name: /Clear/ }))
    expect(push).toHaveBeenLastCalledWith('/admin/things')
  })

  it('DataToolbar opens a suggestion, or searches for it where the list says stay', () => {
    const { unmount } = render(<DataToolbar search={{ placeholder: 'Search', suggestType: 'products' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'suggestion' }))
    expect(push).toHaveBeenLastCalledWith('/admin/products?search=Steel')
    unmount()
    render(<DataToolbar search={{ placeholder: 'Search', suggestType: 'products', stay: true }} />)
    fireEvent.click(screen.getByRole('button', { name: 'suggestion' }))
    expect(push).toHaveBeenLastCalledWith('/admin/things?search=Steel+box')
  })

  it('DataToolbar keeps the phone search line to the field, the filter button and "…"', () => {
    search = 'search=x'
    render(
      <DataToolbar search={{ placeholder: 'Search' }} filterButton={<button type="button">Filters</button>}>
        <button type="button">Export</button>
        <button type="button">Columns</button>
      </DataToolbar>
    )
    expect(screen.getByRole('button', { name: 'More actions' })).toHaveAttribute('aria-haspopup', 'menu')
    expect(screen.getAllByRole('menuitem').map(b => b.textContent)).toEqual(['Export', 'Columns'])
    expect(screen.getByRole('button', { name: 'Filters' })).not.toHaveAttribute('role')
    // The filter sheet clears on phones, so Clear leaves the line there.
    expect(screen.getByRole('button', { name: /Clear/ })).toHaveClass('max-md:hidden')
  })

  it('DataToolbar folds nothing from 768 px up', () => {
    media(false)
    render(
      <DataToolbar search={{ placeholder: 'Search' }}>
        <button type="button">Export</button>
        <button type="button">Columns</button>
      </DataToolbar>
    )
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('button', { name: 'Export' })).not.toHaveAttribute('role')
  })
})
