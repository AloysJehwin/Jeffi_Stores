import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { azureConnector, azureTargets, assignmentName, _setRetryDelay } from '@controller/lib/team-access/connectors/azure'

const SUB = '00000000-0000-0000-0000-0000000000aa'
const m = { id: 'member-1', email: 'dev@jeffi.test', name: 'Dev' }
const calls: { method: string; url: string; body: string }[] = []
let armPut: (n: number) => Response
let puts = 0

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

function mockFetch() {
  calls.length = 0
  puts = 0
  armPut = () => json(201, {})
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: any) => {
      const method = init?.method || 'GET'
      calls.push({ method, url, body: String(init?.body ?? '') })
      if (url.includes('/oauth2/v2.0/token')) return json(200, { access_token: 'tok' })
      if (url.includes('/v1.0/invitations')) return json(201, { invitedUser: { id: 'user-guid' } })
      if (method === 'PUT') return armPut(++puts)
      if (method === 'DELETE') return json(200, {})
      return json(404, {})
    })
  )
}

const configure = () => {
  vi.stubEnv('TEAM_AZURE_TENANT_ID', 'tenant-1')
  vi.stubEnv('TEAM_AZURE_CLIENT_ID', 'client-1')
  vi.stubEnv('TEAM_AZURE_SUBSCRIPTION_ID', SUB)
  vi.stubEnv('TEAM_AZURE_CLIENT_SECRET', 's3cret')
  vi.stubEnv('TEAM_ACCESS_LIVE', '1')
}

beforeEach(() => {
  _setRetryDelay(1)
  mockFetch()
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Azure connector status', () => {
  it('names missing settings, then reports configured', () => {
    expect(azureConnector.status()).toMatchObject({ configured: false, missing: ['TEAM_AZURE_TENANT_ID', 'TEAM_AZURE_CLIENT_ID', 'TEAM_AZURE_SUBSCRIPTION_ID'] })
    configure()
    expect(azureConnector.status()).toMatchObject({ configured: true, missing: [] })
  })

  it('says where the credential comes from', () => {
    configure()
    expect(azureConnector.status().notes).toEqual(['Signs in with a client secret.'])
    vi.stubEnv('TEAM_AZURE_CLIENT_SECRET', '')
    expect(azureConnector.status().notes?.[0]).toMatch(/federated token/)
  })

  it('drops other roles, subscriptions, the subscription root and management groups', () => {
    configure()
    vi.stubEnv(
      'TEAM_AZURE_ROLES',
      [
        'Reader@rg-a',
        'Owner@rg-a',
        'Contributor@rg-a',
        `Reader@/subscriptions/${SUB}`,
        'Reader@/subscriptions/other/resourceGroups/rg-x',
        'Reader@/providers/Microsoft.Management/managementGroups/mg',
        'Key Vault Secrets User@rg-a/vault-1',
        `Monitoring Reader@/subscriptions/${SUB}/resourceGroups/rg-b`,
        'Reader@bad name!',
      ].join(',')
    )
    expect(azureTargets().map(t => t.id)).toEqual(['Reader@rg-a', 'Key Vault Secrets User@rg-a/vault-1', `Monitoring Reader@/subscriptions/${SUB}/resourceGroups/rg-b`])
    expect(azureTargets()[0]).toEqual({ id: 'Reader@rg-a', label: 'Reader@rg-a' })
  })
})

describe('Azure connector grant', () => {
  it('refuses when not configured, when live calls are off, and for targets off the allowlist', async () => {
    await expect(azureConnector.grant(m, 'Reader@jeffi-prod-cin')).rejects.toThrow(/not configured/)
    configure()
    vi.stubEnv('TEAM_ACCESS_LIVE', '')
    await expect(azureConnector.grant(m, 'Reader@jeffi-prod-cin')).rejects.toThrow(/outside production/)
    vi.stubEnv('TEAM_ACCESS_LIVE', '1')
    await expect(azureConnector.grant(m, 'Owner@jeffi-prod-cin')).rejects.toThrow(/not an allowlisted Azure target/)
    expect(calls).toHaveLength(0)
  })

  it('invites the guest, then assigns the role under a deterministic name', async () => {
    configure()
    const ref = await azureConnector.grant(m, 'Reader@jeffi-prod-cin')
    const scope = `/subscriptions/${SUB}/resourceGroups/jeffi-prod-cin`
    const name = assignmentName(scope, 'acdd72a7-3385-48ef-bd42-f606fba81ae7', 'user-guid')
    expect(name).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(ref).toEqual({ principalId: 'user-guid', scope, roleDefinitionId: `/subscriptions/${SUB}/providers/Microsoft.Authorization/roleDefinitions/acdd72a7-3385-48ef-bd42-f606fba81ae7`, assignmentName: name })
    const invite = calls.find(c => c.url.includes('/v1.0/invitations'))!
    expect(JSON.parse(invite.body)).toMatchObject({ invitedUserEmailAddress: 'dev@jeffi.test', invitedUserDisplayName: 'Dev', sendInvitationMessage: true })
    const put = calls.find(c => c.method === 'PUT')!
    expect(put.url).toBe(`https://management.azure.com${scope}/providers/Microsoft.Authorization/roleAssignments/${name}?api-version=2022-04-01`)
    expect(JSON.parse(put.body).properties).toMatchObject({ principalId: 'user-guid', principalType: 'User', description: 'Jeffi controller grant for member member-1' })
    // Same inputs, same name; different principal, different name.
    const again = await azureConnector.grant(m, 'Reader@jeffi-prod-cin')
    expect(again.assignmentName).toBe(name)
    expect(assignmentName(scope, 'acdd72a7-3385-48ef-bd42-f606fba81ae7', 'other')).not.toBe(name)
  })

  it('scopes key vault and full-id targets', async () => {
    configure()
    vi.stubEnv('TEAM_AZURE_ROLES', 'Key Vault Secrets User@rg-a/vault-1')
    const ref = await azureConnector.grant(m, 'Key Vault Secrets User@rg-a/vault-1')
    expect(ref.scope).toBe(`/subscriptions/${SUB}/resourceGroups/rg-a/providers/Microsoft.KeyVault/vaults/vault-1`)
  })

  it('signs in with the client secret, or a fresh federated token file', async () => {
    configure()
    await azureConnector.grant(m, 'Reader@jeffi-prod-cin')
    const secretForm = new URLSearchParams(calls.find(c => c.url.includes('/oauth2/v2.0/token'))!.body)
    expect(secretForm.get('client_secret')).toBe('s3cret')
    expect(secretForm.get('client_assertion')).toBeNull()
    expect(secretForm.get('grant_type')).toBe('client_credentials')
    expect(secretForm.get('scope')).toBe('https://graph.microsoft.com/.default')

    calls.length = 0
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'az-')), 'token')
    fs.writeFileSync(file, 'jwt-one\n')
    vi.stubEnv('TEAM_AZURE_CLIENT_SECRET', '')
    vi.stubEnv('TEAM_AZURE_FEDERATED_TOKEN_FILE', file)
    await azureConnector.grant(m, 'Reader@jeffi-prod-cin')
    const forms = calls.filter(c => c.url.includes('/oauth2/v2.0/token')).map(c => new URLSearchParams(c.body))
    expect(forms[0].get('client_assertion')).toBe('jwt-one')
    expect(forms[0].get('client_assertion_type')).toBe('urn:ietf:params:oauth:client-assertion-type:jwt-bearer')
    expect(forms[0].get('client_secret')).toBeNull()
    expect(forms[1].get('scope')).toBe('https://management.azure.com/.default')
    fs.writeFileSync(file, 'jwt-two')
    calls.length = 0
    await azureConnector.grant(m, 'Reader@jeffi-prod-cin')
    expect(new URLSearchParams(calls.find(c => c.url.includes('/oauth2/v2.0/token'))!.body).get('client_assertion')).toBe('jwt-two')
  })

  it('fails clearly with no credential', async () => {
    configure()
    vi.stubEnv('TEAM_AZURE_CLIENT_SECRET', '')
    await expect(azureConnector.grant(m, 'Reader@jeffi-prod-cin')).rejects.toThrow(/No Azure credential/)
  })

  it('retries while the new guest has not replicated', async () => {
    configure()
    armPut = n => (n < 3 ? json(400, { error: { code: 'PrincipalNotFound', message: 'not yet' } }) : json(201, {}))
    const ref = await azureConnector.grant(m, 'Reader@jeffi-prod-cin')
    expect(puts).toBe(3)
    expect(ref.preexisting).toBeUndefined()
    armPut = () => json(400, { error: { code: 'PrincipalNotFound', message: 'never' } })
    puts = 0
    await expect(azureConnector.grant(m, 'Reader@jeffi-prod-cin')).rejects.toThrow(/PrincipalNotFound/)
    expect(puts).toBe(7)
  })

  it('treats an existing assignment as preexisting and reports other errors with the status', async () => {
    configure()
    armPut = () => json(409, { error: { code: 'RoleAssignmentExists', message: 'exists' } })
    expect(await azureConnector.grant(m, 'Reader@jeffi-prod-cin')).toMatchObject({ preexisting: true })
    armPut = () => json(403, { error: { code: 'AuthorizationFailed', message: 'no rights' } })
    const err = await azureConnector.grant(m, 'Reader@jeffi-prod-cin').catch(e => e as Error)
    expect(err.message).toMatch(/PUT .*roleAssignments.*\(403 AuthorizationFailed\): no rights/)
    expect(err.message).not.toContain('tok')
  })
})

describe('Azure connector revoke', () => {
  it('deletes the role assignment, never the guest', async () => {
    configure()
    const ref = await azureConnector.grant(m, 'Reader@jeffi-prod-cin')
    calls.length = 0
    await azureConnector.revoke(m, 'Reader@jeffi-prod-cin', ref)
    const del = calls.filter(c => c.method === 'DELETE')
    expect(del).toHaveLength(1)
    expect(del[0].url).toContain(`/roleAssignments/${ref.assignmentName}`)
    expect(calls.some(c => new URL(c.url).hostname === 'graph.microsoft.com')).toBe(false)
  })

  it('skips a preexisting assignment or one with no name, and tolerates 404', async () => {
    configure()
    await azureConnector.revoke(m, 'Reader@jeffi-prod-cin', { assignmentName: 'x', preexisting: true })
    await azureConnector.revoke(m, 'Reader@jeffi-prod-cin', {})
    expect(calls.some(c => c.method === 'DELETE')).toBe(false)
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.includes('/oauth2/') ? json(200, { access_token: 'tok' }) : json(404, {}))))
    const ref = { assignmentName: '00000000-0000-5000-8000-000000000000', scope: `/subscriptions/${SUB}/resourceGroups/jeffi-prod-cin` }
    await expect(azureConnector.revoke(m, 'Reader@jeffi-prod-cin', ref)).resolves.toBeUndefined()
  })

  it('revokes from the stored ref after the target leaves the allowlist, and refuses a foreign scope', async () => {
    configure()
    const ref = await azureConnector.grant(m, 'Reader@jeffi-prod-cin')
    vi.stubEnv('TEAM_AZURE_ROLES', 'Monitoring Reader@jeffi-prod-cin')
    calls.length = 0
    await azureConnector.revoke(m, 'Reader@jeffi-prod-cin', ref)
    expect(calls.filter(c => c.method === 'DELETE')).toHaveLength(1)
    await expect(azureConnector.revoke(m, 'Reader@jeffi-prod-cin', { ...ref, scope: '/subscriptions/other/resourceGroups/x' })).rejects.toThrow(/no valid Azure scope/)
  })
})
