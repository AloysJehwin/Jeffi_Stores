import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const push = vi.fn()
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: {}, region: { country: 'DE', currency: 'EUR', isIndia: false } }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/business/AccountMobileHeader', () => ({ default: () => null }))

import NewRFQPage from '@business/app/(business)/business/quotes/new/page'

describe('a new quote request', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}')))
  })

  it('takes the target price as money is typed abroad, and asks again for one it cannot read', async () => {
    render(<NewRFQPage />)
    fireEvent.change(screen.getByLabelText('Description *'), { target: { value: 'Hex bolt' } })
    const price = screen.getByLabelText(/^Target Price \(€\)/)
    fireEvent.change(price, { target: { value: '12 euros' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit RFQ' }))
    expect(await screen.findByText('Hex bolt: enter the price as an amount, for example 1499.95, or leave it empty.')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
    fireEvent.change(price, { target: { value: '1.234,50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit RFQ' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/business/quotes'))
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string).items[0]).toMatchObject({ description: 'Hex bolt', requested_price: 1234.5 })
  })
})
