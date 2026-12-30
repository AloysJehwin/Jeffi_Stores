import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const push = vi.fn<(...a: any[]) => any>()
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/things',
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(''),
}))
let phone = true
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => phone }))

import { CardTable } from '@/components/admin/kit/card-table'
import { StackedCard } from '@/components/admin/kit/stacked-card'
import { MobileSort } from '@/components/admin/kit/list-sort'
import type { Col } from '@/components/admin/kit/core'

type R = { id: string; name: string; qty: number }
const rows: R[] = [
  { id: '1', name: 'Bravo', qty: 5 },
  { id: '2', name: 'Alpha', qty: 20 },
  { id: '3', name: 'Charlie', qty: 1 },
]
const cols: Col<R>[] = [
  { key: 'name', label: 'Name', render: r => r.name, sort: r => r.name },
  { key: 'qty', label: 'Qty', render: r => r.qty, sort: r => r.qty, num: true },
  { key: 'a', label: 'A', render: () => 'a' },
  { key: 'b', label: 'B', render: () => 'b' },
  { key: 'act', label: '', render: r => <button type="button">Open {r.name}</button> },
]
const names = () => screen.getAllByText(/^(Alpha|Bravo|Charlie)$/).map(e => e.textContent)

beforeEach(() => {
  push.mockClear()
  phone = true
})

describe('CardTable', () => {
  it('shows a card per row on a phone and sorts from the dropdown', () => {
    render(<CardTable rows={rows} cols={cols} rowKey={r => r.id} />)
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByRole('button', { name: 'Open Bravo' })).toBeInTheDocument()
    expect(names()).toEqual(['Bravo', 'Alpha', 'Charlie'])

    fireEvent.click(screen.getByRole('combobox', { name: 'Sort by' }))
    fireEvent.click(screen.getByRole('option', { name: 'Sort: Qty' }))
    expect(names()).toEqual(['Alpha', 'Bravo', 'Charlie'])

    fireEvent.click(screen.getByRole('button', { name: /High to low/ }))
    expect(names()).toEqual(['Charlie', 'Bravo', 'Alpha'])
  })

  it('stays a table on desktop and for narrow tables', () => {
    const { unmount } = render(<CardTable rows={rows} cols={cols.slice(0, 4)} rowKey={r => r.id} />)
    expect(screen.getByRole('table')).toBeInTheDocument()
    unmount()
    phone = false
    render(<CardTable rows={rows} cols={cols} rowKey={r => r.id} />)
    expect(screen.getByRole('table')).toBeInTheDocument()
  })
})

describe('StackedCard', () => {
  it('heads the card with the title column and does not open the row from its actions', () => {
    const onClick = vi.fn()
    render(<StackedCard r={rows[0]} cols={cols} titleKey="qty" onClick={onClick} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open Bravo' }))
    expect(onClick).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Name'))
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})

describe('MobileSort', () => {
  it('writes the list sort to the URL, on phones only', () => {
    const { unmount } = render(<MobileSort cols={[{ key: 'name', label: 'Name' }]} />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Sort by' }))
    fireEvent.click(screen.getByRole('option', { name: 'Sort: Name' }))
    expect(push).toHaveBeenCalledWith('/admin/things?sort=name&dir=asc', { scroll: false })
    unmount()
    phone = false
    render(<MobileSort cols={[{ key: 'name', label: 'Name' }]} />)
    expect(screen.queryByRole('combobox')).toBeNull()
  })
})
