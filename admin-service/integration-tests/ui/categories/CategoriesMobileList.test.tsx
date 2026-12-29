import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { asMember } from '../_support'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }), useToastOptional: () => ({ showToast: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn() }))

import CategoriesMobileList from '@admin/app/(admin)/admin/categories/_components/CategoriesMobileList'

const cats = [{ id: 'c1', name: 'Power Tools', slug: 'power-tools', description: null, icon_name: null, display_order: 3, is_active: true, parent_category_id: null }]
const draw = (props: Record<string, unknown> = {}) =>
  render(
    asMember(
      <CategoriesMobileList
        typeFilter="all"
        pagedMain={cats}
        pagedSubOnly={[]}
        getSubcats={() => []}
        query=""
        collapsed={new Set()}
        onToggleCollapse={vi.fn()}
        categoriesById={new Map(cats.map(c => [c.id, c]))}
        productCounts={{}}
        backUrl="/admin/categories"
        onToggleStatus={vi.fn()}
        onDeleted={vi.fn()}
        {...props}
      />,
      ['categories:write']
    )
  )

describe('CategoriesMobileList', () => {
  it('shows a card’s status, slug and order until the person chooses the columns', () => {
    draw()
    expect(screen.getByText('Active')).toBeInTheDocument()
    expect(screen.getByText('power-tools')).toBeInTheDocument()
    expect(screen.getByText('Order: 3')).toBeInTheDocument()
    expect(document.querySelector('[data-own-lines]')).toBeNull()
  })

  it('leaves out the hidden columns and adds the chosen ones a card lacks as lines under it', () => {
    draw({ shown: new Set(['order', '+products']), lacking: [{ key: '+products', label: 'Products', render: () => '41', extra: true, num: true }] })
    expect(screen.queryByText('Active')).not.toBeInTheDocument()
    expect(screen.queryByText('power-tools')).not.toBeInTheDocument()
    expect(screen.getByText('Order: 3')).toHaveClass('ms-auto')
    expect(document.querySelector('[data-own-lines]')).toHaveTextContent('Products41')
    expect(screen.getByRole('link', { name: 'Open Power Tools' })).toHaveAttribute('href', expect.stringContaining('/admin/categories/c1/view'))
  })
})
