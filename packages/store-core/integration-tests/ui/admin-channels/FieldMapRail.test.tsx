import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast: vi.fn() }), useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@/components/admin/AdminSelect', () => ({ default: () => <div /> }))

import FieldMapRail from '@/components/admin/channels/FieldMapRail'

const summaries = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Cat ${i + 1}`, mapped: i, total: 4 }))
const dataOf = (categorySummaries: any[], channel = 'myntra') => ({ channel, categorySummaries }) as any
const setup = (over: Record<string, unknown> = {}) => {
  const onPick = vi.fn()
  render(<FieldMapRail channel="myntra" data={dataOf(summaries(3))} selected={null} onPick={onPick} searchTypes={async () => []} onAdded={vi.fn()} canWrite {...over} />)
  return onPick
}

describe('FieldMapRail', () => {
  it('lists categories with mapped/total and marks the selected one', () => {
    setup({ selected: 'Cat 2' })
    expect(screen.getByRole('navigation', { name: 'Categories' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Cat 3/ })).toHaveTextContent('2/4')
    expect(screen.getByRole('button', { name: /Cat 2/ })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: /Cat 1/ })).not.toHaveAttribute('aria-current')
  })

  it('reports the clicked category', () => {
    const onPick = setup()
    fireEvent.click(screen.getByRole('button', { name: /Cat 3/ }))
    expect(onPick).toHaveBeenCalledWith('Cat 3')
  })

  it('shows the search only above 8 categories and filters by it', () => {
    const { unmount } = render(<FieldMapRail channel="myntra" data={dataOf(summaries(8))} selected={null} onPick={vi.fn()} searchTypes={async () => []} onAdded={vi.fn()} canWrite />)
    expect(screen.queryByLabelText('Search categories')).not.toBeInTheDocument()
    unmount()
    render(<FieldMapRail channel="myntra" data={dataOf(summaries(9))} selected={null} onPick={vi.fn()} searchTypes={async () => []} onAdded={vi.fn()} canWrite />)
    fireEvent.change(screen.getByLabelText('Search categories'), { target: { value: 'cat 9' } })
    expect(screen.getByRole('button', { name: /Cat 9/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Cat 1/ })).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Search categories'), { target: { value: 'zzz' } })
    expect(screen.getByText('No category matches.')).toBeInTheDocument()
  })

  it('shows Add a category only with the write scope', () => {
    const { unmount } = render(<FieldMapRail channel="myntra" data={dataOf(summaries(2))} selected={null} onPick={vi.fn()} searchTypes={async () => []} onAdded={vi.fn()} canWrite />)
    expect(screen.getByRole('button', { name: 'Add a category' })).toBeInTheDocument()
    unmount()
    setup({ canWrite: false })
    expect(screen.queryByRole('button', { name: 'Add a category' })).not.toBeInTheDocument()
  })

  it('on Amazon shows the product-type search and the in-use list, keeping a searched type listed', () => {
    render(<FieldMapRail channel="amazon" data={dataOf([{ name: 'SCREWDRIVER', mapped: 1, total: 3 }], 'amazon')} selected="HARDWARE_HANDLE" onPick={vi.fn()} searchTypes={async () => []} onAdded={vi.fn()} canWrite />)
    expect(screen.getByLabelText('Search Amazon product types')).toBeInTheDocument()
    expect(screen.getByText('Product types in use')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /SCREWDRIVER/ })).toHaveTextContent('1/3')
    expect(screen.getByRole('button', { name: /HARDWARE_HANDLE/ })).toHaveAttribute('aria-current', 'true')
    expect(screen.queryByRole('button', { name: 'Add a category' })).not.toBeInTheDocument()
  })
})
