import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import ReferralsClient from '@controller/app/(controller)/controller/marketing/traffic/ReferralsClient'

afterEach(cleanup)

const report = {
  totals: { referrals: 2, pending: 1, rewarded: 1, void: 0, referrerInr: 200, refereeInr: 200 },
  rows: [
    { id: 'o-1', referred: 'Asha V.', referrer: 'Ravi K.', ref: 'racme234', source: 'code', status: 'rewarded', note: null, referrerRewardInr: 200, refereeRewardInr: 200, createdAt: '2026-12-01T00:00:00Z', rewardedAt: '2026-12-05T00:00:00Z' },
    { id: 'o-2', referred: 'b***@x***.in', referrer: null, ref: 'acme', source: 'store', status: 'pending', note: 'monthly_cap', referrerRewardInr: null, refereeRewardInr: null, createdAt: '2026-12-02T00:00:00Z', rewardedAt: null },
  ],
  poweredBy: [{ source: 'jeffi_store', signups: 3, rewarded: 1 }],
}

describe('ReferralsClient', () => {
  it('lists the referrals with their totals and the Powered-by breakdown', () => {
    render(<ReferralsClient report={report} />)
    expect(screen.getByText('Asha V.')).toBeTruthy()
    expect(screen.getByText('Monthly cap reached')).toBeTruthy()
    expect(screen.getByText('jeffi_store')).toBeTruthy()
    expect(screen.getAllByText('Rewarded').length).toBeGreaterThan(0)
  })

  it('says so when there is nothing yet', () => {
    render(<ReferralsClient report={{ ...report, rows: [], poweredBy: [], totals: { ...report.totals, referrals: 0 } }} />)
    expect(screen.getByText('No referrals yet.')).toBeTruthy()
    expect(screen.getByText('No sign-ups from Powered-by links yet.')).toBeTruthy()
  })
})
