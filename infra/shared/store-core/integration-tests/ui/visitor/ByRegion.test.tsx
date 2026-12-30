import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'

// No region known reads as India.
const store = vi.hoisted(() => ({ region: undefined as undefined | { isIndia: boolean } }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ region: store.region }) }))

import ByRegion, { IndiaOnly } from '@/components/visitor/ByRegion'

const view = () => (
  <p data-testid="p">
    <ByRegion india="GST invoice" abroad="Tax invoice" />
    <IndiaOnly> · Incl. all taxes</IndiaOnly>
  </p>
)

beforeEach(() => {
  store.region = undefined
})

describe('ByRegion', () => {
  it('keeps the Indian wording when the region is unknown', () => {
    expect(render(view()).getByTestId('p').textContent).toBe('GST invoice · Incl. all taxes')
  })

  it('keeps it for an Indian store', () => {
    store.region = { isIndia: true }
    expect(render(view()).getByTestId('p').textContent).toBe('GST invoice · Incl. all taxes')
  })

  it('swaps or drops it for a store abroad', () => {
    store.region = { isIndia: false }
    expect(render(view()).getByTestId('p').textContent).toBe('Tax invoice')
  })
})
