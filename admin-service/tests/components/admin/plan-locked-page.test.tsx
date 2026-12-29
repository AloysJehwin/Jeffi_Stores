import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { storeAbroad } from '../../../../infra/shared/store-core/tests/helpers/next-intl'

let hdrs: Record<string, string> = {}
vi.mock('next/headers', () => ({ headers: async () => ({ get: (k: string) => hdrs[k] ?? null }) }))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenant: async () => ({ tenantId: 't1', slug: 'acme' }) }))
vi.mock('@/lib/auth/plan-gate', () => ({ planGate: async () => ({ allowed: false, plan: 'basic', upgradeRequired: 'growth' }) }))
vi.mock('@/components/admin/plan-locked/PlanLockedState', () => ({ default: () => null }))

import PlanLockedPage from '@admin/app/(admin)/admin/plan-locked/page'

describe('/admin/plan-locked page', () => {
  beforeEach(() => {
    hdrs = {}
  })
  afterEach(() => storeAbroad(false))

  it('is a 404 without the plan-locked header', async () => {
    await expect(PlanLockedPage()).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('passes the feature, plan and owner upgrade link to the screen', async () => {
    hdrs = { 'x-plan-locked-scope': 'crm:read', 'x-pathname': '/admin/crm', 'x-user-role': 'super_admin' }
    const el: any = await PlanLockedPage()
    expect(el.props.feature).toBe('CRM')
    expect(el.props.planName).toBe('Growth')
    expect(el.props.upgradeUrl).toContain('/dashboard/compute?tenant=acme')
    expect(el.props.benefits.length).toBeGreaterThan(0)
  })

  it('gives a team member no upgrade link', async () => {
    hdrs = { 'x-plan-locked-scope': 'crm:read', 'x-pathname': '/admin/crm', 'x-user-role': 'admin' }
    const el: any = await PlanLockedPage()
    expect(el.props.upgradeUrl).toBeNull()
  })

  it('promises a store abroad no bank offers, SMS or WhatsApp', async () => {
    const words = async (scope: string) => {
      hdrs = { 'x-plan-locked-scope': scope, 'x-user-role': 'super_admin' }
      const el: any = await PlanLockedPage()
      return [el.props.description, ...el.props.benefits].join(' ')
    }
    expect(await words('coupons:read')).toMatch(/Razorpay bank offers.*bank offers at checkout/)
    storeAbroad()
    expect(await words('coupons:read')).toContain('View discount coupons')
    for (const scope of ['coupons:read', 'templates:read', 'campaigns:read']) expect(await words(scope), scope).not.toMatch(/Razorpay|bank|SMS|WhatsApp/)
  })
})
