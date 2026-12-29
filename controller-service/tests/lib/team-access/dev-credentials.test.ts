import { describe, it, expect, vi, beforeEach } from 'vitest'
import crypto from 'crypto'

const h = vi.hoisted(() => ({ rows: [] as any[], secrets: {} as Record<string, string> }))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(async () => ({ rows: [] })),
  queryMany: vi.fn(async (sql: string) => (sql.includes('team_dev_credentials c') ? h.rows : [])),
  queryOne: vi.fn(async () => null),
}))
vi.mock('@/lib/controller-auth/audit', () => ({ controllerAudit: vi.fn(async () => {}) }))
vi.mock('@controller/lib/team-access/dev-credentials/vaults', () => ({
  readSecret: vi.fn(async (id: string) => h.secrets[id] ?? null),
  writeSecret: vi.fn(async () => {}),
  removeSecret: vi.fn(async () => {}),
}))
vi.mock('@/lib/shared/redis', () => ({ default: { get: vi.fn(), set: vi.fn(), incr: vi.fn() } }))
vi.mock('@/lib/auth/auth-sessions', () => ({ hashToken: (v: string) => v, ipNetwork: (v: string | null) => v }))
vi.mock('@/lib/controller-auth/emails', () => ({ sendDevDeviceNotice: vi.fn() }))

import { query } from '@/lib/shared/db'
import { writeSecret } from '@controller/lib/team-access/dev-credentials/vaults'
import { bundle, forgetSourceNames, listCatalog, saveCredential } from '@controller/lib/team-access/dev-credentials/catalog'
import { signingString, verifySigned } from '@controller/lib/team-access/dev-credentials/devices'
import { mayReceive, nameProblem, rolesOf } from '@controller/lib/team-access/dev-credentials/sets'
import * as cli from '../../../../infra/scripts/team-env.mjs'

const developer = { userId: 'u2', email: 'dev@x.test', role: 'developer' as const }
const finance = { userId: 'u3', email: 'fin@x.test', role: 'finance' as const }
const device = { tokenId: 't1', machine: 'laptop', ip: null, userAgent: null }

beforeEach(() => {
  h.rows = []
  h.secrets = { 'jeffi/local': JSON.stringify({ PLATFORM_KEY: 'platform-value', ADMIN_ONLY: 'admin-value' }), 'jeffi/dev/app/ADDED_KEY': 'added-value' }
  forgetSourceNames()
})

describe('who gets what', () => {
  it('never takes a name that changes what a machine runs', () => {
    for (const name of ['NODE_OPTIONS', 'PATH', 'LD_PRELOAD', 'DYLD_INSERT_LIBRARIES', 'HTTPS_PROXY', 'AWS_ENDPOINT_URL', 'TEAM_DEV_CREDENTIALS', 'lower', 'A B']) expect(nameProblem(name)).toBeTruthy()
    expect(nameProblem('PEXELS_API_KEY')).toBeNull()
  })

  it('keeps administrators on every list and needs the dev credentials scope', () => {
    expect(rolesOf(['viewer'])).toEqual(['administrator', 'viewer'])
    expect(mayReceive(developer, rolesOf(null))).toBe(true)
    expect(mayReceive(finance, rolesOf(['finance']))).toBe(false)
  })
})

describe('catalog', () => {
  it('lists names and never a value', async () => {
    h.rows = [{ set_name: 'app', name: 'ADDED_KEY', brokered: true, roles: null, updated_by_email: null, updated_at: null }]
    const sets = await listCatalog()
    expect(sets[0].credentials.map((c) => [c.name, c.origin])).toEqual([['ADDED_KEY', 'added'], ['ADMIN_ONLY', 'platform'], ['PLATFORM_KEY', 'platform']])
    expect(JSON.stringify(sets)).not.toMatch(/platform-value|admin-value|added-value/)
  })

  it('bundles only what the role gets, and audits names without values', async () => {
    h.rows = [
      { set_name: 'app', name: 'ADMIN_ONLY', brokered: false, roles: ['administrator'] },
      { set_name: 'app', name: 'ADDED_KEY', brokered: true, roles: null },
    ]
    expect((await bundle(developer, ['app'], device)).sets).toEqual({ app: { PLATFORM_KEY: 'platform-value', ADDED_KEY: 'added-value' } })
    const written = JSON.stringify(vi.mocked(query).mock.calls)
    expect(written).toContain('dev_bundle_fetched')
    expect(written).not.toMatch(/platform-value|added-value/)
  })

  it('gives a role without dev credentials nothing', async () => {
    expect((await bundle(finance, ['app'], device)).sets).toEqual({})
  })

  it('lets only a team manager replace a platform value, and writes under the dev namespace', async () => {
    await expect(saveCredential(developer, { set: 'app', name: 'PLATFORM_KEY', value: 'x' })).rejects.toMatchObject({ status: 403 })
    await expect(saveCredential(developer, { set: 'app', name: 'NEW_KEY', value: 'x', roles: ['viewer'] })).rejects.toMatchObject({ status: 403 })
    await expect(saveCredential(developer, { set: 'production', name: 'NEW_KEY', value: 'x' })).rejects.toMatchObject({ status: 400 })
    expect(writeSecret).not.toHaveBeenCalled()
    await saveCredential(developer, { set: 'app', name: 'NEW_KEY', value: 'x' })
    expect(writeSecret).toHaveBeenCalledWith('jeffi/dev/app/NEW_KEY', 'x')
  })
})

describe('the terminal’s signature', () => {
  it('is what the CLI signs, and goes stale', () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
    const key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
    const r = { method: 'POST', path: '/api/dev-cli/bundle', body: '{}', timestamp: String(Date.now()) }
    const text = cli.signingString(r.method, r.path, r.timestamp, r.body)
    expect(text).toBe(signingString(r))
    const signed = { ...r, signature: crypto.sign(null, Buffer.from(text), privateKey).toString('base64') }
    expect(verifySigned(key, signed)).toBe(true)
    expect(verifySigned(key, { ...signed, body: '{"sets":["mobile"]}' })).toBe(false)
    expect(verifySigned(key, signed, Date.now() + 10 * 60_000)).toBe(false)
  })
})

describe('team-env', () => {
  const options = { sets: ['app'], bundles: [{ A: 'bundle', B: 'bundle', PATH: '/evil', NODE_OPTIONS: '--require x' }], overrides: { B: 'override' } }

  it('keeps the shell’s values and never takes names that change what runs', () => {
    const out = (cli.childEnv as any)({ A: 'shell', PATH: '/usr/bin' }, options)
    expect(out.env).toMatchObject({ A: 'shell', B: 'override', PATH: '/usr/bin', JEFFI_TEAM_ENV: 'app', JEFFI_TEAM_ENV_NAMES: 'B' })
    expect(out.env.NODE_OPTIONS).toBeUndefined()
    expect(out.refused).toEqual(['PATH', 'NODE_OPTIONS'])
  })

  it('replaces what an outer run injected', () => {
    const out = (cli.childEnv as any)({ OLD: '1', JEFFI_TEAM_ENV_NAMES: 'OLD' }, options)
    expect(out.env.OLD).toBeUndefined()
  })

  it('reads override files the way the apps did', () => {
    expect(cli.parseEnvFile('# c\nexport A=1 # note\nB="x\\ny"\nC=\'#kept\'\nnot a line')).toEqual({ A: '1', B: 'x\ny', C: '#kept' })
  })

  it('refuses a plain-http controller that is not this machine', () => {
    expect(() => (cli.origins as any)({ api: 'http://example.com' }, {})).toThrow('not https')
    expect((cli.origins as any)({ local: true }, {}).api).toBe('http://certificate.localhost:3000')
  })
})
