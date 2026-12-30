import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import type { LibraryItem } from '@/lib/vault/library-filter'

// The vault has no store config: the expiry reads on next-intl's zone (the store's). 20:00 UTC on 31 Dec is 1 Jan in India, 31 Dec in Berlin.
const zone = vi.hoisted(() => ({ value: '' }))
vi.mock('next-intl', async () => ({ ...(await import('../../../tests/helpers/next-intl')).client, useTimeZone: () => zone.value }))
vi.mock('@/components/vault/VaultShell', () => ({ useVaultSearch: () => ({ query: '', setQuery: vi.fn() }) }))

import LibraryGrid from '@/components/vault/LibraryGrid'

const item: LibraryItem = {
  product_id: 'p1',
  title: 'Jazz Masterclass',
  cover_url: null,
  source: 'purchase',
  access_expires_at: '2040-12-31T20:00:00Z',
  kinds: ['video'],
  file_count: 1,
  category: null,
  brand: null,
}

describe('LibraryGrid access expiry by store zone', () => {
  beforeEach(() => {
    zone.value = INDIA_REGION.timeZone
  })

  it('an Indian store dates it on India time', () => {
    render(<LibraryGrid items={[item]} storeUrl="https://shop.test" />)
    expect(screen.getByText('Access until 1 Jan 2041')).toBeInTheDocument()
  })

  it('a German store dates it on Berlin time', () => {
    zone.value = defaultsForCountry('DE').timeZone
    render(<LibraryGrid items={[item]} storeUrl="https://shop.test" />)
    expect(screen.getByText('Access until 31 Dec 2040')).toBeInTheDocument()
  })
})
