import { describe, it, expect } from 'vitest'
import { apiArea, apiRefusal, assignableRoles, canEditRoles, canManage, effectiveScopes, hasControllerScope, homeFor, isCustomScopes, normalizeScopes, pageArea, pageRefusal, presetScopes, roleScopes, ROLE_SCOPES, scopeLabel, ungrantableScopes } from '@/lib/controller-auth/roles'

describe('controller roles', () => {
  it('gives each role its scopes, write implying read', () => {
    expect(hasControllerScope('administrator', 'access:approve')).toBe(true)
    expect(hasControllerScope('manager', 'access:approve')).toBe(false)
    expect(hasControllerScope('manager', 'team:write')).toBe(true)
    expect(hasControllerScope('developer', 'infrastructure:read')).toBe(true)
    expect(hasControllerScope('developer', 'infrastructure:write')).toBe(false)
    expect(hasControllerScope('developer', 'billing:read')).toBe(false)
    expect(hasControllerScope('finance', 'billing:read')).toBe(true)
    expect(hasControllerScope('finance', 'pricing:write')).toBe(true)
    expect(hasControllerScope('support', 'support:write')).toBe(true)
    expect(hasControllerScope('support', 'tenants:write')).toBe(false)
    expect(hasControllerScope('viewer', 'pricing:read')).toBe(true)
    expect(hasControllerScope('viewer', 'pricing:write')).toBe(false)
    expect(hasControllerScope('viewer', 'team:read')).toBe(false)
    expect(roleScopes('administrator_x')).toEqual([])
  })

  it('lets higher roles manage lower ones, never themselves or bootstrap owners', () => {
    const admin = { id: 'a', role: 'administrator' }
    expect(canManage(admin, { id: 'b', role: 'manager' })).toBe(true)
    expect(canManage(admin, { id: 'c', role: 'administrator' })).toBe(true)
    expect(canManage(admin, { id: 'c', role: 'administrator', owner: true })).toBe(false)
    expect(canManage(admin, { id: 'a', role: 'viewer' })).toBe(false)
    expect(canManage({ id: 'm', role: 'manager' }, { id: 'x', role: 'developer' })).toBe(true)
    expect(canManage({ id: 'm', role: 'manager' }, { id: 'x', role: 'manager' })).toBe(false)
    expect(canManage({ id: 'm', role: 'manager' }, { id: 'x', role: 'administrator' })).toBe(false)
    expect(canManage({ id: 'd', role: 'developer' }, { id: 'x', role: 'viewer' })).toBe(false)
  })

  it('offers only roles below the actor (administrators may make administrators)', () => {
    expect(assignableRoles('administrator')).toContain('administrator')
    expect(assignableRoles('manager')).toEqual(['developer', 'finance', 'support', 'viewer'])
    expect(assignableRoles('developer')).toEqual([])
  })

  it('maps pages to areas; unknown pages need the platform scope', () => {
    expect(pageArea('/')).toBe('overview')
    expect(pageArea('/tenants/abc')).toBe('tenants')
    expect(pageArea('/domains')).toBe('pricing')
    expect(pageArea('/templates')).toBe('templates')
    expect(pageArea('/platform-apps')).toBe('providers')
    expect(pageArea('/team-hub')).toBe('collab')
    expect(pageArea('/team')).toBe('team')
    expect(apiArea('/api/controller/team-hub/channels')).toBe('collab')
    expect(apiArea('/api/controller/team/members')).toBe('team')
    expect(pageArea('/profile')).toBeNull()
    expect(pageArea('/settings')).toBeNull()
    expect(pageArea('/somewhere-new')).toBe('platform')
    expect(pageRefusal('developer', '/instances/1')).toBeNull()
    expect(pageRefusal('developer', '/billing')).toBe('billing:read')
    expect(pageRefusal('viewer', '/team')).toBe('team:read')
    expect(pageRefusal('viewer', '/profile')).toBeNull()
  })

  it('maps APIs to areas and methods to read or write', () => {
    expect(apiArea('/api/admin/ecom/customers/overview')).toBe('tenants')
    expect(apiArea('/api/admin/ecom/00000000-0000-0000-0000-000000000001/wallet')).toBe('billing')
    expect(apiArea('/api/admin/ecom/00000000-0000-0000-0000-000000000001/region')).toBe('tenants')
    expect(apiArea('/api/admin/ecom/00000000-0000-0000-0000-000000000001/certs/issue')).toBe('infrastructure')
    expect(apiArea('/api/admin/ecom/00000000-0000-0000-0000-000000000001/mystery')).toBe('platform')
    expect(apiArea('/api/admin/ecom/support/conversations')).toBe('support')
    expect(apiArea('/api/admin/ecom/templates/email/order_placed')).toBe('templates')
    // The country prices belong to the Pricing page (controllerPageArea('pricing')), not the administrator-only area.
    expect(apiArea('/api/admin/ecom/country-prices/00000000-0000-0000-0000-000000000001/confirm')).toBe('pricing')
    expect(apiRefusal('viewer', '/api/admin/ecom/country-prices', 'GET')).toBeNull()
    expect(apiRefusal('viewer', '/api/admin/ecom/country-prices/billing', 'PUT')).toBe('pricing:write')
    expect(apiRefusal('finance', '/api/admin/ecom/country-prices/billing', 'PUT')).toBeNull()
    expect(apiRefusal('viewer', '/api/admin/ecom/templates', 'GET')).toBeNull()
    expect(apiRefusal('viewer', '/api/admin/ecom/templates', 'POST')).toBe('templates:write')
    expect(apiRefusal('developer', '/api/admin/ecom/templates', 'GET')).toBe('templates:read')
    expect(apiArea('/api/admin/ecom/infrastructure/jobs/j1/retry')).toBe('infrastructure')
    expect(apiArea('/api/admin/filters/platform.audit/values')).toBe('audit')
    expect(apiArea('/api/admin/settings/providers')).toBe('providers')
    expect(apiArea('/api/admin/setup-guide/platform')).toBe('providers')
    expect(apiArea('/api/controller/team/members')).toBe('team')
    expect(apiArea('/api/controller/marketing/google-ads/campaigns')).toBe('marketing')
    expect(apiArea('/api/controller/profile/passkeys')).toBeNull()
    expect(apiArea('/api/controller/search')).toBeNull()
    expect(apiArea('/api/controller/widget-layouts')).toBeNull()
    expect(apiArea('/api/admin/anything-else')).toBe('platform')
    expect(apiRefusal('finance', '/api/admin/ecom/billing/x', 'GET')).toBeNull()
    expect(apiRefusal('viewer', '/api/admin/ecom/billing/x', 'POST')).toBe('billing:write')
    expect(apiRefusal('viewer', '/api/admin/whatever', 'GET')).toBe('platform:read')
    expect(apiRefusal('manager', '/api/admin/whatever', 'DELETE')).toBeNull()
  })

  it('sends a member without the overview to their profile', () => {
    expect(homeFor('administrator')).toBe('/')
    expect(homeFor('nobody')).toBe('/profile')
  })
})

describe('custom scopes', () => {
  const fin = { role: 'finance', scopes: ['overview:read', 'support:write'] }
  it('uses the custom set when present, else the role preset', () => {
    expect(effectiveScopes({ role: 'finance', scopes: null })).toEqual(ROLE_SCOPES.finance)
    expect(effectiveScopes({ role: 'finance' })).toEqual(ROLE_SCOPES.finance)
    expect(effectiveScopes(fin)).toEqual(['overview:read', 'support:read', 'support:write', 'collab:read', 'collab:write'])
    expect(effectiveScopes({ role: 'nobody', scopes: ['overview:read'] })).toEqual([])
    expect(isCustomScopes(fin)).toBe(true)
    expect(isCustomScopes({ role: 'finance', scopes: [...ROLE_SCOPES.finance] })).toBe(false)
  })

  it('never customises an administrator', () => {
    expect(effectiveScopes({ role: 'administrator', scopes: ['overview:read'] })).toEqual(ROLE_SCOPES.administrator)
    expect(hasControllerScope({ role: 'administrator', scopes: [] }, 'team:write')).toBe(true)
  })

  it('validates against the catalog', () => {
    expect(normalizeScopes(['billing:write', 'billing:write'], true)).toEqual(['billing:read', 'billing:write'])
    expect(normalizeScopes(['billing:delete'], true)).toBeNull()
    expect(normalizeScopes('x', true)).toBeNull()
    expect(normalizeScopes(['billing:delete', 'audit:read'])).toEqual(['audit:read'])
  })

  it('enforces pages, APIs, home and management with the custom set', () => {
    expect(hasControllerScope(fin, 'billing:read')).toBe(false)
    expect(hasControllerScope(fin, 'support:read')).toBe(true)
    expect(pageRefusal(fin, '/billing')).toBe('billing:read')
    expect(pageRefusal(fin, '/support')).toBeNull()
    expect(apiRefusal(fin, '/api/controller/support/x', 'POST')).toBeNull()
    expect(apiRefusal(fin, '/api/admin/ecom/billing/x', 'GET')).toBe('billing:read')
    expect(homeFor({ role: 'viewer', scopes: ['support:read'] })).toBe('/profile')
    expect(homeFor({ role: 'support', scopes: ['overview:read'] })).toBe('/')
    expect(assignableRoles({ role: 'manager', scopes: ['team:read'] })).toEqual([])
    expect(canManage({ id: 'm', role: 'manager', scopes: ['team:read'] }, { id: 'x', role: 'developer' })).toBe(false)
    expect(canManage({ id: 'm', role: 'manager', scopes: ['team:write'] }, { id: 'x', role: 'developer' })).toBe(true)
  })

  it('lets an editor change only scopes they hold', () => {
    const editor = { role: 'manager', scopes: ['team:write', 'billing:read'] }
    expect(ungrantableScopes(editor, [], ['billing:read'])).toEqual([])
    expect(ungrantableScopes(editor, [], ['billing:write'])).toEqual(['billing:write'])
    expect(ungrantableScopes(editor, ['pricing:read'], [])).toEqual(['pricing:read'])
    expect(ungrantableScopes('manager', [], ['access:approve'])).toEqual(['access:approve'])
    expect(ungrantableScopes('administrator', [], ['access:approve'])).toEqual([])
  })
})

describe('edited role presets', () => {
  it('uses a stored preset, else the built-in one', () => {
    expect(presetScopes('developer', null)).toEqual(ROLE_SCOPES.developer)
    expect(presetScopes('developer', 'junk')).toEqual(ROLE_SCOPES.developer)
    expect(presetScopes('developer', ['billing:write', 'nope'])).toEqual(['billing:read', 'billing:write', 'collab:read', 'collab:write'])
    expect(presetScopes('developer', [])).toEqual(['collab:read', 'collab:write'])
    expect(presetScopes('nobody', ['overview:read'])).toEqual([])
    expect(roleScopes('finance', { finance: ['audit:read'] })).toEqual(['audit:read', 'collab:read', 'collab:write'])
    expect(roleScopes('viewer', { finance: ['audit:read'] })).toEqual(ROLE_SCOPES.viewer)
  })

  it('always keeps Team & access on the administrator role', () => {
    expect(presetScopes('administrator', ['overview:read'])).toEqual(['overview:read', 'team:read', 'team:write', 'collab:read', 'collab:write'])
    expect(hasControllerScope({ role: 'administrator', preset: [] }, 'team:write')).toBe(true)
    expect(canEditRoles({ role: 'administrator', preset: [] })).toBe(true)
  })

  it('applies the preset to members without custom scopes, everywhere a scope is checked', () => {
    const dev = { role: 'developer', scopes: null, preset: ['overview:read', 'billing:read'] }
    expect(effectiveScopes(dev)).toEqual(['overview:read', 'billing:read', 'collab:read', 'collab:write'])
    expect(hasControllerScope(dev, 'infrastructure:read')).toBe(false)
    expect(pageRefusal(dev, '/billing')).toBeNull()
    expect(pageRefusal(dev, '/instances')).toBe('infrastructure:read')
    expect(apiRefusal(dev, '/api/admin/ecom/billing/x', 'GET')).toBeNull()
    expect(isCustomScopes(dev)).toBe(false)
    // Custom scopes still win over the preset.
    expect(effectiveScopes({ ...dev, scopes: ['support:read'] })).toEqual(['support:read', 'collab:read', 'collab:write'])
    expect(isCustomScopes({ ...dev, scopes: ['support:read'] })).toBe(true)
    // Administrators follow their role's preset, never per-member scopes.
    const admin = { role: 'administrator', scopes: ['overview:read'], preset: ['overview:read', 'team:read', 'team:write'] }
    expect(hasControllerScope(admin, 'access:approve')).toBe(false)
    expect(hasControllerScope(admin, 'team:write')).toBe(true)
    expect(ungrantableScopes(admin, [], ['access:approve'])).toEqual(['access:approve'])
  })

  it('needs team:write in the preset to manage the team', () => {
    expect(canManage({ id: 'm', role: 'manager', preset: ['team:read'] }, { id: 'x', role: 'developer' })).toBe(false)
    expect(assignableRoles({ role: 'manager', preset: ['team:read'] })).toEqual([])
    expect(canManage({ id: 'd', role: 'developer', preset: ['team:write'] }, { id: 'x', role: 'viewer' })).toBe(true)
    expect(canManage({ id: 'd', role: 'developer', preset: ['team:write'] }, { id: 'x', role: 'finance' })).toBe(false)
  })

  it('lets only administrators edit roles', () => {
    expect(canEditRoles('administrator')).toBe(true)
    expect(canEditRoles('manager')).toBe(false)
    expect(canEditRoles({ role: 'manager', preset: ['team:write'] })).toBe(false)
    expect(scopeLabel('billing:write')).toBe('Billing (write)')
    expect(scopeLabel('access:approve')).toBe('Approve cloud access')
  })
})
