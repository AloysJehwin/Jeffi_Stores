import type { ComponentProps, ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

vi.mock('@/lib/tenant-registry', () => ({ hasService: (t: { service_types: string[] }, s: string) => t.service_types.includes(s) }))
vi.mock('@controller/app/(ecom)/ecom/_ui/motion', () => {
  const Still = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return { Reveal: Still, Stagger: Still, StaggerItem: Still, CountUp: () => null }
})
vi.mock('@controller/app/(ecom)/ecom/dashboard/_components/SetupProgress', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/_components/StoreClosed', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/_components/overview/ServiceCards', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/add-store/AddStoreClient', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/ReviewSitePreview', () => ({ default: () => null }))

import WorkspaceOverview from '@controller/app/(ecom)/ecom/dashboard/_components/overview/WorkspaceOverview'

// The billing card of a workspace without a store names what its Showcase site costs, as the page read it.

/** The page's words, with a bar where its markup was. */
const words = (services: string[], showcasePrice: string | null) => {
  const props = {
    tenant: { id: 't-1', slug: 'acme', service_types: services, created_at: '2026-12-01T06:00:00Z', store_request: null },
    services: { messaging: { status: 'off' }, documents: { status: 'off' } },
    data: { kind: 'workspace', usage: null },
    cards: {},
  } as unknown as Pick<ComponentProps<typeof WorkspaceOverview>, 'tenant' | 'services' | 'data' | 'cards'>
  return renderToStaticMarkup(
    <WorkspaceOverview {...props} steps={[]} showcaseOnly={false} balance={0} currency="INR" addOns={null} showcasePrice={showcasePrice} locale="en" zone="Asia/Kolkata" />,
  ).replace(/(<[^>]*>)+/g, '|')
}

describe('WorkspaceOverview', () => {
  it.each(['₹200', '$3'])('names the month its Showcase site costs: %s', price => {
    expect(words(['showcase'], price)).toContain(`|Showcase site|${price}/mo|`)
  })

  it('names none for a workspace without a Showcase', () => {
    const page = words(['messaging'], null)
    expect(page).toContain('|Pay as you go|')
    expect(page).not.toContain('|Showcase site|')
  })
})
