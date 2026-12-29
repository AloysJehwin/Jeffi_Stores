import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

// The Showcase sign-up: the publish panel's month and address are those of the details saved, so the page is read again
// when Your site opens.

const refresh = vi.hoisted(() => vi.fn())
const saveNow = vi.hoisted(() => vi.fn(async () => true))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@controller/app/(ecom)/ecom/onboard/OnboardShell', () => ({
  default: ({ children, onSelect }: { children: React.ReactNode; onSelect: (i: number) => void }) => (
    <div>
      <button onClick={() => onSelect(0)}>rail details</button>
      <button onClick={() => onSelect(1)}>rail site</button>
      {children}
    </div>
  ),
}))
vi.mock('@controller/app/(ecom)/ecom/onboard/showcase/_builder/BusinessFields', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/onboard/showcase/_builder/ContentFields', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/onboard/showcase/_design/DesignStep', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/onboard/showcase/_builder/PublishPanel', () => ({ default: ({ price }: { price: string }) => <p>{price} a month</p> }))
vi.mock('@controller/app/(ecom)/ecom/onboard/showcase/_builder/model', () => ({ detailsProblem: () => null }))
vi.mock('@controller/app/(ecom)/ecom/onboard/showcase/_builder/useShowcaseDetails', () => ({
  useShowcaseDetails: () => ({ form: { business: { name: 'Bäckerei Anna' }, slug: 'anna' }, setForm: vi.fn(), slug: { state: 'ok' }, setSlug: vi.fn(), site: null, saving: false, saveError: null, saveNow, refresh: vi.fn() }),
}))

import ShowcaseOnboard from '@controller/app/(ecom)/ecom/onboard/showcase/ShowcaseOnboard'

const page = (price: string) => <ShowcaseOnboard owner={{ email: 'owner@example.com', name: 'Anna' }} initialSite={null} siteUrl={null} price={price} />

describe('ShowcaseOnboard', () => {
  it('reads the page again when Your site opens, so the panel names the month of the workspace that pays', async () => {
    const { rerender } = render(page('₹200'))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('₹200 a month')).toBeInTheDocument()
    expect(saveNow).toHaveBeenCalledTimes(1)
    expect(refresh).toHaveBeenCalledTimes(1)
    rerender(page('€2.99'))
    expect(screen.getByText('€2.99 a month')).toBeInTheDocument()

    // Already there: nothing to read. Back to the details and in by the rail: again.
    fireEvent.click(screen.getByText('rail site'))
    expect(refresh).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByText('rail details'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument())
    fireEvent.click(screen.getByText('rail site'))
    expect(refresh).toHaveBeenCalledTimes(2)
  })
})
