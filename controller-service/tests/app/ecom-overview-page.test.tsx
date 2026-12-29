import { beforeEach, describe, expect, it, vi } from 'vitest'

// The overview reads what a Showcase site costs for a workspace that has the service and no store, and for no one else.

const h = vi.hoisted(() => ({ services: [] as string[], asked: [] as unknown[][] }))
vi.mock('@controller/lib/ecom/owner-context', () => ({
  loadOwnerContext: async () => ({
    owner: { id: 'o-1', name: 'Greta' },
    tenants: [],
    tenant: { id: 't-1', slug: 'acme', display_name: 'Acme', status: 'active', service_types: h.services, store_request: null },
  }),
}))
vi.mock('@/lib/tenant-registry', () => ({ hasService: (t: { service_types: string[] }, s: string) => t.service_types.includes(s) }))
vi.mock('@/lib/payments/wallet', () => ({ getTenantWallet: async () => null }))
vi.mock('@controller/components/admin/ecom/EcomUI', () => ({ StatusPill: () => null }))
vi.mock('@controller/components/admin/ecom/cells', () => ({ TENANT_STATUS: {} }))
vi.mock('@controller/lib/ecom/service-states', () => ({ serviceStates: async () => ({ messaging: { status: 'off' }, documents: { status: 'off' } }) }))
vi.mock('@controller/lib/region/tenant-region', () => ({ readTenantRegion: async () => ({ country: 'IN', currency: 'INR', timeZone: 'Asia/Kolkata', isIndia: true }) }))
vi.mock('@controller/app/(ecom)/ecom/_ui/page-prices', () => ({
  pagePrices: async (...asked: unknown[]) => {
    h.asked.push(asked)
    return { showcase_site: { text: '$3' } }
  },
}))
vi.mock('@controller/app/(ecom)/ecom/dashboard/SiteReachabilityBadge', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/services/ServicesClient', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/_components/overview/Hero', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/_components/overview/StoreOverview', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/_components/overview/WorkspaceOverview', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/_components/overview/GetStarted', () => ({ API_SERVICES: ['messaging', 'documents'], workspaceSteps: () => [] }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/_components/overview/data', () => ({
  loadShowcase: async () => null,
  loadStore: async () => ({ kind: 'store', plans: [], outcome: null }),
  loadUsage: async () => null,
  loadWorkspace: async () => ({ kind: 'workspace', usage: null, kyb: null }),
}))

import OverviewPage from '@controller/app/(ecom)/ecom/dashboard/page'
import StoreOverview from '@controller/app/(ecom)/ecom/dashboard/_components/overview/StoreOverview'
import WorkspaceOverview from '@controller/app/(ecom)/ecom/dashboard/_components/overview/WorkspaceOverview'

/** The props of a component in what the page drew. */
function propsOf(node: any, type: unknown): any {
  if (Array.isArray(node)) return node.map(n => propsOf(n, type)).find(Boolean)
  if (!node?.props) return undefined
  return node.type === type ? node.props : propsOf(node.props.children, type)
}

const open = (...services: string[]) => {
  h.services = services
  return OverviewPage({ searchParams: Promise.resolve({}) })
}

beforeEach(() => {
  h.asked = []
})

describe('the portal’s overview', () => {
  it('hands a workspace with a Showcase what its site costs a month there', async () => {
    expect(propsOf(await open('showcase'), WorkspaceOverview).showcasePrice).toBe('$3')
    expect(h.asked).toEqual([[{ tenantId: 't-1' }, 'en']])
  })

  it('reads no price for a workspace without one, nor for a store', async () => {
    expect(propsOf(await open('messaging'), WorkspaceOverview).showcasePrice).toBeNull()
    expect(propsOf(await open('store', 'showcase'), StoreOverview)).toBeTruthy()
    expect(h.asked).toEqual([])
  })
})
