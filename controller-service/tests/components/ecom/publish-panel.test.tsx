import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import PublishPanel from '@controller/app/(ecom)/ecom/onboard/showcase/_builder/PublishPanel'
import type { ClientSite } from '@controller/lib/showcase-builder/site'

// Publishing a Showcase: a draft says what a month costs after its free days, at the price the page read.

const panel = (status: string, price: string | null, slug: string | null = 'acme') => {
  const site = slug ? ({ id: 's1', slug, status } as unknown as ClientSite) : null
  return render(<PublishPanel site={site} ready blocker={null} onPublished={() => {}} price={price} />).container.textContent
}

describe('PublishPanel', () => {
  it.each(['₹200', '$3'])('a draft names its address, its free days and the month after them: %s', price => {
    expect(panel('draft', price)).toContain(`At site-acme.jeffistores.in. 7 days free, then ${price}/month on your subscription.`)
    expect(panel('draft', price, null)).toContain(`7 days free, then ${price}/month on your subscription.`)
  })

  it('says no price without one, and none for a site that is live already', () => {
    expect(panel('draft', null)).not.toContain('/month')
    expect(panel('live', '$3')).not.toContain('/month')
  })
})
