import { describe, it, expect } from 'vitest'
import { apiArea, apiRefusal, assignableRoles, canManage, hasControllerScope, homeFor, pageArea, pageRefusal, roleScopes } from '@/lib/controller-auth/roles'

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
    expect(pageArea('/profile')).toBeNull()
    expect(pageArea('/somewhere-new')).toBe('platform')
    expect(pageRefusal('developer', '/instances/1')).toBeNull()
    expect(pageRefusal('developer', '/billing')).toBe('billing:read')
    expect(pageRefusal('viewer', '/team')).toBe('team:read')
    expect(pageRefusal('viewer', '/profile')).toBeNull()
  })

  it('maps APIs to areas and methods to read or write', () => {
    expect(apiArea('/api/admin/ecom/customers/overview')).toBe('tenants')
    expect(apiArea('/api/admin/ecom/00000000-0000-0000-0000-000000000001/wallet')).toBe('billing')
    expect(apiArea('/api/admin/ecom/00000000-0000-0000-0000-000000000001/certs/issue')).toBe('infrastructure')
    expect(apiArea('/api/admin/ecom/00000000-0000-0000-0000-000000000001/mystery')).toBe('platform')
    expect(apiArea('/api/admin/settings/providers')).toBe('providers')
    expect(apiArea('/api/controller/team/members')).toBe('team')
    expect(apiArea('/api/controller/profile/passkeys')).toBeNull()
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
