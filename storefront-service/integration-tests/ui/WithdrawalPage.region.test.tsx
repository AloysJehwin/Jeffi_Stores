import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

// The withdrawal page exists for a store in Europe only; India and the US get a 404.
const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => store.region }))
vi.mock('@/lib/catalog/site-controls', () => ({ getStoreIdentity: async () => ({ name: 'Brezel Haus' }) }))
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
}))
vi.mock('@storefront/app/(marketing)/withdrawal/WithdrawalClient', () => ({ default: () => <form aria-label="withdrawal" /> }))

import WithdrawalPage, { generateMetadata } from '@storefront/app/(marketing)/withdrawal/page'

const abroad = (country: string) => ({ country, isIndia: false, ...defaultsForCountry(country) })

describe('withdrawal page by store country', () => {
  beforeEach(() => {
    store.region = abroad('DE')
  })

  it('a German store shows the form, kept out of search', async () => {
    render(await WithdrawalPage())
    expect(screen.getByRole('form', { name: 'withdrawal' })).toBeInTheDocument()
    expect(await generateMetadata()).toMatchObject({ robots: { index: false, follow: true } })
  })

  it.each([
    ['India', INDIA_REGION],
    ['the US', abroad('US')],
  ])('a store in %s answers 404', async (_name, region) => {
    store.region = region
    await expect(WithdrawalPage()).rejects.toThrow('NEXT_NOT_FOUND')
  })
})
