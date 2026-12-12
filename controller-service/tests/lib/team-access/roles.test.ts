import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ rows: new Map<string, { scopes: unknown; updated_at: string; updated_by_email: string | null }>(), sql: [] as { sql: string; p: any[] }[] }))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(async (sql: string, p: any[] = []) => {
    h.sql.push({ sql, p })
    if (sql.startsWith('DELETE FROM controller_role_scopes')) h.rows.delete(p[0])
    if (sql.startsWith('INSERT INTO controller_role_scopes')) h.rows.set(p[0], { scopes: JSON.parse(p[1]), updated_at: '2026-11-30T10:00:00.000Z', updated_by_email: 'admin@jeffistores.in' })
    return { rowCount: 1, rows: [] }
  }),
  queryOne: vi.fn(async (_sql: string, p: any[]) => (h.rows.has(p[0]) ? { scopes: h.rows.get(p[0])!.scopes } : null)),
  queryMany: vi.fn(async (sql: string) => {
    if (sql.includes('GROUP BY role')) return [{ role: 'developer', n: 2 }, { role: 'administrator', n: '1' }]
    return [...h.rows.entries()].map(([role, r]) => ({ role, ...r }))
  }),
}))
vi.mock('@/lib/controller-auth/audit', () => ({ controllerAudit: vi.fn() }))

import { listRoles, loadRolePresets, setRoleScopes } from '@controller/lib/team-access/roles'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { ROLE_SCOPES } from '@/lib/controller-auth/roles'

const admin = { userId: 'a1', email: 'admin@jeffistores.in', role: 'administrator' as const }
const manager = { userId: 'm1', email: 'm@x.test', role: 'manager' as const }

beforeEach(() => {
  h.rows.clear()
  h.sql.length = 0
  vi.clearAllMocks()
})

describe('role presets', () => {
  it('lists every role with its built-in preset, member count and whether the viewer may edit', async () => {
    const o = await listRoles(manager)
    expect(o.canEdit).toBe(false)
    expect(o.roles.map(r => r.role)).toEqual(['administrator', 'manager', 'developer', 'finance', 'support', 'viewer'])
    const dev = o.roles.find(r => r.role === 'developer')!
    expect(dev).toMatchObject({ label: 'Developer', scopes: ROLE_SCOPES.developer, builtIn: ROLE_SCOPES.developer, edited: false, members: 2, locked: ['collab:read', 'collab:write'], updatedAt: null })
    expect(o.roles[0]).toMatchObject({ role: 'administrator', locked: ['team:read', 'team:write', 'collab:read', 'collab:write'], members: 1 })
    expect((await listRoles(admin)).canEdit).toBe(true)
  })

  it('only administrators edit roles', async () => {
    await expect(setRoleScopes(manager, 'developer', ['overview:read'])).rejects.toMatchObject({ status: 403 })
    await expect(setRoleScopes({ ...manager, preset: ['team:write'] }, 'viewer', ['overview:read'])).rejects.toMatchObject({ status: 403 })
    expect(h.sql).toEqual([])
  })

  it('refuses unknown roles, junk and dropping Team & access from administrators', async () => {
    await expect(setRoleScopes(admin, 'owner', ['overview:read'])).rejects.toMatchObject({ status: 404 })
    await expect(setRoleScopes(admin, 'developer', ['billing:delete'])).rejects.toMatchObject({ status: 400 })
    await expect(setRoleScopes(admin, 'developer', 'all')).rejects.toMatchObject({ status: 400 })
    await expect(setRoleScopes(admin, 'administrator', ['overview:read', 'team:read', 'collab:read', 'collab:write'])).rejects.toMatchObject({ status: 400, message: expect.stringContaining('Team & access (write)') })
    expect(h.sql).toEqual([])
  })

  it('stores an edited preset with who changed what in the audit', async () => {
    const o = await setRoleScopes(admin, 'developer', ['overview:read', 'billing:read', 'tenants:read', 'collab:read', 'collab:write'], new Request('http://controller.localhost/x'))
    expect(h.rows.get('developer')!.scopes).toEqual(['overview:read', 'tenants:read', 'billing:read', 'collab:read', 'collab:write'])
    expect(h.sql[0].p).toEqual(['developer', JSON.stringify(['overview:read', 'tenants:read', 'billing:read', 'collab:read', 'collab:write']), 'a1'])
    expect(o.roles.find(r => r.role === 'developer')).toMatchObject({ edited: true, updatedBy: 'admin@jeffistores.in', scopes: ['overview:read', 'tenants:read', 'billing:read', 'collab:read', 'collab:write'] })
    expect(controllerAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'a1',
        action: 'role_updated',
        entityType: 'controller_role',
        entityId: 'developer',
        summary: 'Changed the Developer role: added Billing (read); removed Instances and clouds (read), Dev credentials (read), Dev credentials (write)',
        metadata: expect.objectContaining({ added: ['billing:read'], removed: ['infrastructure:read', 'devcreds:read', 'devcreds:write'], built_in: false }),
      })
    )
    expect(await loadRolePresets()).toEqual({ developer: ['overview:read', 'tenants:read', 'billing:read', 'collab:read', 'collab:write'] })
  })

  it('lets an administrator edit the administrator role, keeping Team & access', async () => {
    await setRoleScopes(admin, 'administrator', ['overview:read', 'team:read', 'team:write', 'collab:read', 'collab:write'])
    expect(h.rows.get('administrator')!.scopes).toEqual(['overview:read', 'team:read', 'team:write', 'collab:read', 'collab:write'])
  })

  it('a reset (or the built-in set) deletes the row; no change writes nothing', async () => {
    await setRoleScopes(admin, 'viewer', ['overview:read', 'collab:read', 'collab:write'])
    vi.mocked(controllerAudit).mockClear()
    await setRoleScopes(admin, 'viewer', null)
    expect(h.rows.has('viewer')).toBe(false)
    expect(controllerAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'role_reset', summary: expect.stringMatching(/^Reset the Viewer role to its built-in scopes \(added /) }))
    h.sql.length = 0
    vi.mocked(controllerAudit).mockClear()
    await setRoleScopes(admin, 'viewer', [...ROLE_SCOPES.viewer])
    expect(h.sql).toEqual([])
    expect(controllerAudit).not.toHaveBeenCalled()
  })
})
