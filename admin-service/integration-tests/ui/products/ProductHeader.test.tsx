// The top of the product's page: on a phone Edit stays beside "…", the other actions fold behind it.
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { asAdmin, asMember } from '../_support'

vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), usePathname: () => '/admin/products/p1/view', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn(async () => true) }))
vi.mock('@/components/admin/share/ShareMenu', () => ({ default: () => <button type="button">share</button> }))
vi.mock('@/components/ui/CopySku', () => ({ default: () => null }))

import { ProductHeader } from '@admin/app/(admin)/admin/products/[id]/view/_components/ProductHeader'

const p = { id: 'p1', name: 'Hammer Drill', sku: 'HD-1', is_active: true }

describe('the product header', () => {
  it('keeps Edit as the main action, out of the fold on a phone', async () => {
    const onEdit = vi.fn()
    render(asAdmin(<ProductHeader p={p} canEnrich={false} onAi={() => {}} onEdit={onEdit} />))
    const edit = screen.getByRole('button', { name: 'Edit' })
    expect(edit).toHaveAttribute('data-action-primary')
    fireEvent.click(edit)
    await waitFor(() => expect(onEdit).toHaveBeenCalledTimes(1))
  })

  it('has no Edit without write access, nor while another admin holds the draft', () => {
    const { unmount } = render(asMember(<ProductHeader p={p} canEnrich={false} onAi={() => {}} onEdit={() => {}} />, ['products:read']))
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
    unmount()
    render(asAdmin(<ProductHeader p={p} heldDraft={{ ownerName: 'Asha', href: '/admin/products/p1/edit' }} canEnrich={false} onAi={() => {}} onEdit={() => {}} />))
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
    expect(screen.getByRole('link', { name: /Asha/ })).toHaveAttribute('href', '/admin/products/p1/edit')
  })
})
