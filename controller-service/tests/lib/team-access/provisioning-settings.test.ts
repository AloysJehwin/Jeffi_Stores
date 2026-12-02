import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ rows: [] as any[], configured: true }))
vi.mock('@/lib/shared/db', () => ({
  queryMany: vi.fn(async () => h.rows),
  query: vi.fn(async (_sql: string, p: any[]) => {
    h.rows = h.rows.filter(r => r.system !== p[0]).concat({ system: p[0], mode: p[1], updated_by_email: 'a@x.test', updated_at: 'now' })
    return { rowCount: 1, rows: [] }
  }),
}))
vi.mock('@/lib/controller-auth/audit', () => ({ controllerAudit: vi.fn() }))
vi.mock('@controller/lib/team-access/connectors', () => ({ connectorFor: () => ({ status: () => ({ configured: h.configured }) }) }))

import { listModes, readModes, setMode } from '@controller/lib/team-access/provisioning/settings'
import { controllerAudit } from '@/lib/controller-auth/audit'

const admin = { userId: 'a1', email: 'a@x.test', role: 'administrator' as const }
const manager = { userId: 'm1', email: 'm@x.test', role: 'manager' as const }

beforeEach(() => {
  h.rows = []
  h.configured = true
  vi.clearAllMocks()
})

describe('access modes', () => {
  it('start in dry run, and ignore junk rows', async () => {
    h.rows = [{ system: 'aws', mode: 'bogus' }, { system: 'tailscale', mode: 'live' }]
    expect(await readModes()).toEqual({ github: 'dry_run', azure: 'dry_run', aws: 'dry_run', certificate: 'dry_run' })
    expect((await listModes()).map(r => r.system)).toEqual(['github', 'azure', 'aws', 'certificate'])
  })

  it('only an administrator changes them, and only to a known mode', async () => {
    await expect(setMode(manager, 'github', 'live')).rejects.toMatchObject({ status: 403 })
    await expect(setMode(admin, 'tailscale', 'live')).rejects.toMatchObject({ status: 400 })
    await expect(setMode(admin, 'github', 'on')).rejects.toMatchObject({ status: 400 })
  })

  it('live needs the connector configured (certificate rotation has none)', async () => {
    h.configured = false
    await expect(setMode(admin, 'aws', 'live')).rejects.toMatchObject({ status: 409 })
    expect((await setMode(admin, 'certificate', 'live')).find(r => r.system === 'certificate')).toMatchObject({ mode: 'live' })
    expect(await setMode(admin, 'aws', 'off')).toEqual(expect.arrayContaining([expect.objectContaining({ system: 'aws', mode: 'off' })]))
  })

  it('records and audits a change, and skips a no-op', async () => {
    const rows = await setMode(admin, 'github', 'live')
    expect(rows.find(r => r.system === 'github')).toMatchObject({ mode: 'live', updated_by_email: 'a@x.test' })
    expect(vi.mocked(controllerAudit).mock.calls[0][0]).toMatchObject({ action: 'access_mode_changed', entityType: 'access_system', entityId: 'github', metadata: { before: 'dry_run', after: 'live' } })
    await setMode(admin, 'github', 'live')
    expect(controllerAudit).toHaveBeenCalledTimes(1)
  })
})
