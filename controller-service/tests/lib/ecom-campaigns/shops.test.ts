import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  ctx: vi.fn(), steps: {} as Record<string, () => Promise<{ status: string }>>, marked: vi.fn(), region: vi.fn(), order: vi.fn(),
}))
vi.mock('@/lib/tenant-registry/host-resolution', () => ({ lookupTenantContextById: m.ctx }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ runWithTenantContext: (_: unknown, fn: () => unknown) => fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: m.order }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: m.region }))
vi.mock('@/lib/setup-guide/progress', async o => ({ ...(await o<any>()), listStoreProgress: m.marked }))
vi.mock('@/lib/setup-guide/status', () => ({ buildContext: async () => ({}), RESOLVERS: m.steps }))

import { readShops } from '@controller/lib/ecom-campaigns/scenarios/shops'
import { SCENARIO_KEYS, SCENARIOS } from '@controller/lib/ecom-campaigns/scenarios/catalog'
import texts from '../../../../infra/shared/i18n/messages/en/controller.marketing.json'

const says = (status: string) => async () => ({ status })
// Answers are kept for a few minutes, so every case has its own shop.
let n = 0
const one = async () => {
  const id = `shop-${++n}`
  return (await readShops([id])).get(id)
}

beforeEach(() => {
  m.ctx.mockReset().mockResolvedValue({ tenantId: 't' })
  m.marked.mockReset().mockResolvedValue(new Map())
  m.region.mockReset().mockResolvedValue({ isIndia: true })
  m.order.mockReset().mockResolvedValue({ found: false })
  Object.assign(m.steps, { products: says('todo'), razorpay: says('done'), 'kyc-bank': says('done') })
})

describe("a shop's own state", () => {
  it('counts the steps that are the owner’s turn', async () => {
    expect(await one()).toEqual({ needsProducts: true, needsPayments: false, readyToSell: false, ordered: false })
    Object.assign(m.steps, { products: says('done'), razorpay: says('todo') })
    m.order.mockResolvedValue({ found: true })
    expect(await one()).toEqual({ needsProducts: false, needsPayments: true, readyToSell: false, ordered: true })
    // Abroad nobody uses Razorpay; waiting for us is not their turn.
    m.region.mockResolvedValue({ isIndia: false })
    m.steps['kyc-bank'] = says('in_progress')
    expect(await one()).toMatchObject({ needsPayments: false })
  })

  it('is ready to sell only when products, payments and payouts are all done', async () => {
    m.steps.products = says('done')
    expect(await one()).toMatchObject({ readyToSell: true })
    for (const [step, status] of [['kyc-bank', 'needs_attention'], ['kyc-bank', 'in_progress'], ['razorpay', 'needs_attention'], ['razorpay', 'todo'], ['products', 'todo']]) {
      const done = m.steps[step]
      m.steps[step] = says(status)
      expect((await one())?.readyToSell, `${step} ${status}`).toBe(false)
      m.steps[step] = done
    }
    m.region.mockResolvedValue({ isIndia: false })
    m.steps.razorpay = says('todo')
    expect(await one()).toMatchObject({ readyToSell: true })
  })

  it('leaves a step alone that the owner skipped', async () => {
    m.marked.mockResolvedValue(new Map([['products', { state: 'skipped' }]]))
    expect(await one()).toMatchObject({ needsProducts: false })
  })

  it('leaves out a shop that cannot be read, and asks for a shop once', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    m.steps.products = async () => { throw new Error('down') }
    expect(await one()).toBeUndefined()
    m.ctx.mockResolvedValue(null)
    expect(await one()).toBeUndefined()
    m.ctx.mockClear()
    await readShops(['same', 'same'])
    await readShops(['same'])
    expect(m.ctx).toHaveBeenCalledTimes(1)
    error.mockRestore()
  })
})

describe('the list of scenarios', () => {
  it('has its words, a wait inside its limits and something to send for each', () => {
    const items = texts.campaigns.scenarios.items as Record<string, Record<string, string>>
    expect(Object.keys(items).sort()).toEqual([...SCENARIO_KEYS].sort())
    for (const key of SCENARIO_KEYS) {
      const s = SCENARIOS[key]
      expect(Object.keys(items[key]).sort(), key).toEqual(['name', 'what', 'when'])
      expect(s.after >= s.min && s.after <= s.max, key).toBe(true)
      expect(!!(s.email || s.whatsapp), key).toBe(true)
    }
  })
})
