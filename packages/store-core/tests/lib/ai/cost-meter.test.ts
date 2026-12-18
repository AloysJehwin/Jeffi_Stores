import { describe, it, expect } from 'vitest'
import { holdMeter, meterAiCost, metered, runMetered } from '@/lib/ai/cost-meter'

describe('cost meter holds', () => {
  it('counts what calls in flight hold against what is left, and frees it once each answers', async () => {
    await runMetered(100, async () => {
      const a = holdMeter(30)
      const b = holdMeter(25)
      expect(metered()).toMatchObject({ costInr: 0, reservedInr: 55, remainingInr: 45 })
      meterAiCost(12)
      a()
      a()
      expect(metered()).toMatchObject({ costInr: 12, reservedInr: 25, remainingInr: 63 })
      b()
      expect(metered()).toMatchObject({ reservedInr: 0, remainingInr: 88 })
    })
  })

  it('holds nothing outside a metered run', () => {
    holdMeter(10)()
    expect(metered()).toBeNull()
  })
})
