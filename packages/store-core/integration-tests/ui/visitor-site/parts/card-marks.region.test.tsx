import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

// The card's short "since" date reads on the store's clock (next-intl's zone): India's 2 Dec is Berlin's 1 Dec.
const zone = vi.hoisted(() => ({ value: '' }))
vi.mock('next-intl', async () => ({ ...(await import('../../../../tests/helpers/next-intl')).client, useTimeZone: () => zone.value }))

import { PriceTagMark } from '@/components/visitor/site/code/parts/card/marks'

const product = (price: string, was: string) => ({
  price: { formatted: price },
  mrp: { formatted: was },
  prior: { formatted: price, since: '2026-12-01T20:00:00Z', note: 'Lowest price since' },
})

describe('PriceTagMark prior date by store zone', () => {
  beforeEach(() => {
    zone.value = INDIA_REGION.timeZone
  })

  it('an Indian store dates the low on India time', () => {
    render(<PriceTagMark product={product('₹1,099', '₹1,299')} />)
    expect(screen.getByText('Low since 2 Dec: ₹1,099')).toBeInTheDocument()
  })

  it('a German store dates the same low on Berlin time', () => {
    zone.value = defaultsForCountry('DE').timeZone
    render(<PriceTagMark product={product('€1,099', '€1,299')} />)
    expect(screen.getByText('Low since 1 Dec: €1,099')).toBeInTheDocument()
  })
})
