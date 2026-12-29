import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@controller/app/(ecom)/ecom/onboard/OnboardWizard', () => ({ default: () => <p>store wizard</p> }))
vi.mock('@controller/app/(ecom)/ecom/onboard/ServicePicker', () => ({ default: ({ showcasePrice }: { showcasePrice: string }) => <p>{`service choice, Showcase ${showcasePrice} a month`}</p> }))
vi.mock('@controller/app/(ecom)/ecom/onboard/ServicesOnboard', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/onboard/OnboardShell', () => ({ default: ({ children }: { children: React.ReactNode }) => children }))
vi.mock('@controller/app/(ecom)/ecom/onboard/fx', () => ({ useStartAtTop: () => {} }))

import OnboardEntry from '@controller/app/(ecom)/ecom/onboard/OnboardEntry'

const props = { owner: { name: 'Owner', email: 'owner@example.com' }, plans: [], addons: [], initialDraft: null, showcasePrice: '$3' } as any

describe('OnboardEntry', () => {
  it('asks what the owner needs first', () => {
    render(<OnboardEntry {...props} />)
    expect(screen.getByText('service choice, Showcase $3 a month')).toBeTruthy()
    expect(screen.queryByText('store wizard')).toBeNull()
  })

  it('opens the store wizard when a store was chosen before', () => {
    render(<OnboardEntry {...props} startWithStore />)
    expect(screen.getByText('store wizard')).toBeTruthy()
    expect(screen.queryByText(/service choice/)).toBeNull()
  })
})
