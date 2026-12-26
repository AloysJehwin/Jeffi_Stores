import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render } from '@testing-library/react'

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

import { CompetitivenessView, InsightsView } from '@admin/app/(admin)/admin/merchant/_components/ReportTabs'
import { asAdmin } from '../_support'

const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
const insight = { offerId: 'lamp-1', productId: 'p1', title: 'Lamp', price: 1219.95, suggested: 1117.5, clicksChange: 0.1, conversionsChange: 0.2, marginNow: 4.25, marginSuggested: 2.1, effectiveness: 'HIGH' }
const rival = { offerId: 'lamp-1', title: 'Lamp', price: 1219.95, benchmark: 1150.4, gap: 0.06, clicks: 123456 }
const text = (ui: React.ReactElement) => render(asAdmin(ui)).container.textContent ?? ''

beforeEach(() => { region = undefined })

describe('Merchant Center prices', () => {
  it('keeps the cents of a store abroad, in its own currency', () => {
    region = GERMANY
    const insights = text(<InsightsView d={{ rows: [insight] }} onChanged={() => {}} />)
    for (const amount of ['€1,219.95', '€1,117.50', '€4.25 → €2.10']) expect(insights).toContain(amount)
    const rivals = text(<CompetitivenessView d={{ rows: [rival] }} />)
    for (const amount of ['€1,219.95', '€1,150.40', '123,456']) expect(rivals).toContain(amount)
    expect(insights + rivals).not.toMatch(/₹|1,23,456/)
  })

  it('reads as before in an Indian store', () => {
    const insights = text(<InsightsView d={{ rows: [insight] }} onChanged={() => {}} />)
    for (const amount of ['₹1,220', '₹1,118', '₹4 → ₹2']) expect(insights).toContain(amount)
    expect(text(<CompetitivenessView d={{ rows: [rival] }} />)).toContain('1,23,456')
  })
})
