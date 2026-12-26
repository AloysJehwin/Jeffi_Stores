import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: { aiStorefrontEnabled: false } }) }))

import ReviewModal from '@storefront/app/(storefront)/account/orders/[id]/ReviewModal'

describe('ReviewModal', () => {
  it('says once, after all reviews are sent, that they appear when the store has looked at them', async () => {
    const message = 'Thank you for your review! It appears once the store has looked at it.'
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ message, review: { id: 'r1' } }) })))
    const onClose = vi.fn()
    const items = [{ productId: 'p1', productName: 'Halo Speaker' }, { productId: 'p2', productName: 'Halo Mug' }]
    render(<ReviewModal items={items} orderId="o1" reviewMap={{}} onClose={onClose} onSuccess={vi.fn()} />)
    for (const box of screen.getAllByPlaceholderText('Tell others about your experience…')) fireEvent.change(box, { target: { value: 'Just as described' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit Reviews' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(showToast.mock.calls).toEqual([[message, 'success']])
  })
})
