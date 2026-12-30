import { describe, it, expect } from 'vitest'
import { ADMIN_NAV, groupShortLabel, navLinkLocked, navLinkVisible, withSalesChannels } from '@/lib/admin/nav'
import { getScopeForPath } from '@/lib/auth/scopes'
import { humanisePlan, lockedBenefits, lockedFeatureName, planUpgradeUrl } from '@/lib/admin/plan-locked'
import type { SalesChannelSpec } from '@/lib/marketplace/channels'

const link = (href: string) => ADMIN_NAV.find(l => l.href === href)!

describe('navLinkLocked', () => {
  const crm = link('/admin/crm')

  it('locks a link the role would see but the plan does not sell', () => {
    expect(navLinkVisible(crm, 'super_admin', [])).toBe(false)
    expect(navLinkLocked(crm, 'super_admin', [], ['crm:read'])).toBe(true)
  })

  it('does not lock a link that is visible, or one the role never had', () => {
    expect(navLinkLocked(crm, 'super_admin', ['crm:read'], ['crm:read'])).toBe(false)
    expect(navLinkLocked(crm, 'super_admin', [], [])).toBe(false)
    expect(navLinkLocked(crm, 'super_admin', [], undefined)).toBe(false)
    expect(navLinkLocked(link('/admin/orders'), 'super_admin', [], ['crm:read'])).toBe(false)
  })

  it('never locks the settings hub, or a link above the role', () => {
    expect(navLinkLocked(link('/admin/settings'), 'super_admin', [], ['settings:read'])).toBe(false)
    expect(navLinkLocked({ ...crm, scope: 'audit:read' }, 'moderator', [], ['audit:read'])).toBe(false)
  })
})

describe('owner-only links', () => {
  const controls = ADMIN_NAV.find(l => l.href === '/admin/controls')!

  it('shows Controls to the store owner alone, a controller session included', () => {
    expect(controls.ownerOnly).toBe(true)
    expect(navLinkVisible(controls, 'super_admin', ['controls:read'])).toBe(true)
    for (const role of ['admin', 'moderator', 'administrator', 'service_account']) expect(navLinkVisible(controls, role, ['controls:read'])).toBe(false)
  })

  it('locks it for an owner whose plan lacks it, never for anyone else', () => {
    expect(navLinkLocked(controls, 'super_admin', [], ['controls:read'])).toBe(true)
    expect(navLinkLocked(controls, 'admin', [], ['controls:read'])).toBe(false)
    expect(navLinkLocked(controls, 'administrator', [], ['controls:read'])).toBe(false)
  })
})

describe('India-only links', () => {
  const pickups = link('/admin/delhivery')

  it('hides Pickup requests outside India, neither shown nor locked', () => {
    expect(pickups.indiaOnly).toBe(true)
    expect(navLinkVisible(pickups, 'super_admin', ['delhivery:read'], { isIndia: false })).toBe(false)
    expect(navLinkLocked(pickups, 'super_admin', [], ['delhivery:read'], { isIndia: false })).toBe(false)
  })

  it('shows it in India, or when no region is passed', () => {
    expect(navLinkVisible(pickups, 'super_admin', ['delhivery:read'], { isIndia: true })).toBe(true)
    expect(navLinkVisible(pickups, 'super_admin', ['delhivery:read'])).toBe(true)
    expect(navLinkVisible(link('/admin/orders'), 'super_admin', ['orders:read'], { isIndia: false })).toBe(true)
    expect(navLinkVisible(link('/admin/whatsapp'), 'super_admin', ['whatsapp:read'], { isIndia: false })).toBe(false)
    expect(navLinkVisible(link('/admin/whatsapp'), 'super_admin', ['whatsapp:read'], { isIndia: true })).toBe(true)
  })
})

describe('Abroad-only links', () => {
  const zones = link('/admin/settings/shipping')

  it('shows Shipping zones to a store abroad, and in India neither shows nor locks it', () => {
    expect(zones.abroadOnly).toBe(true)
    expect(navLinkVisible(zones, 'super_admin', ['settings:write'], { isIndia: false })).toBe(true)
    expect(navLinkVisible(zones, 'super_admin', ['settings:write'], { isIndia: true })).toBe(false)
    expect(navLinkVisible(zones, 'super_admin', ['settings:write'])).toBe(false)
    expect(navLinkLocked(zones, 'super_admin', [], ['settings:write'], { isIndia: true })).toBe(false)
    expect(navLinkLocked(zones, 'super_admin', [], ['settings:write'])).toBe(false)
    expect(getScopeForPath('/admin/settings/shipping')).toBe('settings:write')
    expect(getScopeForPath('/api/admin/shipping-zones')).toBe('settings:read')
  })
})

describe('sidebar groups', () => {
  it('lists the groups in order, with Setup guide pinned', () => {
    const groups = [...new Set(ADMIN_NAV.map(l => l.group).filter(Boolean))]
    expect(groups).toEqual([
      'Overview',
      'Orders & fulfilment',
      'Catalog',
      'Inventory',
      'Customers',
      'Conversations',
      'Marketing',
      'Advertising',
      'Sales channels',
      'Finance',
      'AI assistant',
      'Online store',
      'Team & settings',
    ])
    expect(link('/admin/setup').bottom).toBe(true)
  })

  it('gives every group a short collapsed caption', () => {
    for (const g of new Set(ADMIN_NAV.map(l => l.group).filter(Boolean))) expect(groupShortLabel(g!).length).toBeLessThanOrEqual(4)
    expect(groupShortLabel('Something else')).toBe('Som')
  })

  it('keeps the plan-locked route out of the scope map', () => {
    expect(getScopeForPath('/admin/plan-locked')).toBeNull()
  })
})

describe('Sales channels', () => {
  const group = (links: typeof ADMIN_NAV) => links.filter(l => l.group === 'Sales channels').map(l => l.href)

  it('keeps the first four in place and ends with "Add a sales channel", which whoever sees orders opens', () => {
    expect(group(ADMIN_NAV)).toEqual(['/admin/amazon', '/admin/flipkart', '/admin/myntra', '/admin/ajio', '/admin/channels'])
    expect(link('/admin/channels').scope).toBe('orders:read')
    expect(getScopeForPath('/admin/channels')).toBe('orders:read')
    expect(getScopeForPath('/admin/channels/nope')).toBe('orders:read')
  })

  it('puts a connected or opened channel before it, behind that channel\'s own scope', () => {
    const extra = withSalesChannels(ADMIN_NAV, [{ id: 'demo', name: 'Demo Market' } as SalesChannelSpec])
    expect(group(extra)).toEqual(['/admin/amazon', '/admin/flipkart', '/admin/myntra', '/admin/ajio', '/admin/channels/demo', '/admin/channels'])
    expect(extra.find(l => l.href === '/admin/channels/demo')).toMatchObject({ label: 'Demo Market', scope: 'demo:read', group: 'Sales channels' })
    expect(withSalesChannels(ADMIN_NAV, [])).toEqual(ADMIN_NAV)
  })

  it('leaves "Add a sales channel" out where the store\'s country is offered no channel', () => {
    expect(group(withSalesChannels(ADMIN_NAV, [], false))).toEqual(['/admin/amazon', '/admin/flipkart', '/admin/myntra', '/admin/ajio'])
  })
})

describe('plan-locked copy', () => {
  it('names the feature from the nav, else the scope', () => {
    expect(lockedFeatureName('/admin/crm/leads/3', 'crm:read')).toBe('CRM')
    expect(lockedFeatureName('/admin/unknown', 'crm:read')).toMatch(/^CRM|Customer/i)
  })

  it('has benefits for plan-gated families only', () => {
    expect(lockedBenefits('campaigns:read').length).toBeGreaterThanOrEqual(2)
    expect(lockedBenefits('orders:read')).toEqual([])
  })

  it('humanises a plan slug and builds the owner upgrade link', () => {
    expect(humanisePlan('growth')).toBe('Growth')
    expect(humanisePlan(null)).toBeNull()
    expect(planUpgradeUrl('https://ecom.example.in', 'acme')).toBe('https://ecom.example.in/dashboard/compute?tenant=acme')
    expect(planUpgradeUrl('https://ecom.example.in', null)).toBe('https://ecom.example.in/dashboard/compute')
  })
})
