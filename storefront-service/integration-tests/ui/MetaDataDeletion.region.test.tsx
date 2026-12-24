import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

// India keeps "... on <date> IST."; a German store's sentence names no zone and its date carries Berlin's.
const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => store.region }))
vi.mock('@/lib/catalog/meta-privacy', () => ({ readDeletionCode: () => ({ deleted: 0, at: new Date('2026-12-01T20:30:00Z') }) }))

import MetaDataDeletionPage from '@storefront/app/(marketing)/meta/data-deletion/page'

const mount = async () => render(await MetaDataDeletionPage({ searchParams: Promise.resolve({ code: 'payload.sig' }) }))
const receipt = () => screen.getByText(/^We received your request through Facebook on/)

describe('data deletion receipt by store zone', () => {
  beforeEach(() => {
    store.region = INDIA_REGION
  })

  it('an Indian store keeps its IST sentence', async () => {
    await mount()
    expect(receipt()).toHaveTextContent('We received your request through Facebook on 2 Dec 2026, 2:00 am IST.')
  })

  it('a German store names no zone in the text and dates it on Berlin time', async () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    await mount()
    expect(receipt()).toHaveTextContent('We received your request through Facebook on 1 Dec 2026, 9:30 pm GMT+1.')
    expect(receipt()).not.toHaveTextContent('IST')
  })
})
