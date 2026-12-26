import { describe, it, expect } from 'vitest'
import { campaignVariables } from '@/lib/campaigns/kind-variables'

const examples = (currency?: string) => Object.fromEntries(campaignVariables('referral_invite', 'email', currency).map(v => [v.key, v.sample]))

describe('the examples of the campaign variables', () => {
  it("are neutral in a store abroad, India's as they were", () => {
    expect(examples('EUR')).toEqual({ ...examples(), firstName: 'Alex', referralCode: 'ALEX10' })
    expect(examples('INR')).toEqual(examples())
    expect(examples()).toMatchObject({ firstName: 'Priya', referralCode: 'PRIYA10', rewardPoints: '500' })
  })

  it('write the worth of the points in the store’s currency', () => {
    const worth = (currency?: string) => campaignVariables('loyalty_points_reminder', 'email', currency).find(v => v.key === 'pointsWorth')!.sample
    expect(worth('EUR')).toBe('€120.00')
    expect(worth()).toBe('₹120')
  })
})
