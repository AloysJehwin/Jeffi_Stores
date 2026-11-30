import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({ calls: [] as { cmd: string; input: any }[], users: new Map<string, any>(), groups: new Map<string, Set<string>>(), mails: [] as any[], hidden: new Set<string>(), clients: [] as any[] }))

vi.mock('@aws-sdk/client-iam', () => {
  const cmd = (name: string) =>
    class {
      static cmdName = name
      constructor(public input: any) {}
    }
  const err = (name: string) => Object.assign(new Error(name), { name })
  class IAMClient {
    constructor(public config: any) {
      h.clients.push(config)
    }
    async send(c: any) {
      const name = c.constructor.cmdName as string
      const i = c.input
      h.calls.push({ cmd: name, input: i })
      const u = h.users.get(i.UserName)
      switch (name) {
        case 'GetUser':
          if (h.hidden.has(i.UserName)) throw err('AccessDenied')
          if (!u) throw err('NoSuchEntityException')
          return { User: { UserName: i.UserName, Path: u.path } }
        case 'ListUserTags':
          return { Tags: u?.tags ?? [] }
        case 'CreateUser':
          if (h.hidden.has(i.UserName)) throw err('EntityAlreadyExists')
          h.users.set(i.UserName, { path: i.Path, tags: i.Tags })
          h.groups.set(i.UserName, new Set())
          return {}
        case 'AddUserToGroup':
          h.groups.get(i.UserName)!.add(i.GroupName)
          return {}
        case 'RemoveUserFromGroup':
          h.groups.get(i.UserName)?.delete(i.GroupName)
          return {}
        case 'ListGroupsForUser':
          return { Groups: [...(h.groups.get(i.UserName) ?? [])].map(GroupName => ({ GroupName })) }
        case 'ListMFADevices':
          return { MFADevices: [{ SerialNumber: 'arn:mfa' }] }
        case 'ListAccessKeys':
          return { AccessKeyMetadata: [] }
        case 'DeleteUser':
          h.users.delete(i.UserName)
          return {}
        default:
          return {}
      }
    }
  }
  const names = ['AddUserToGroup', 'CreateLoginProfile', 'CreateUser', 'DeactivateMFADevice', 'DeleteAccessKey', 'DeleteLoginProfile', 'DeleteUser', 'GetUser', 'ListAccessKeys', 'ListGroupsForUser', 'ListMFADevices', 'ListUserTags', 'RemoveUserFromGroup']
  return { IAMClient, ...Object.fromEntries(names.map(n => [`${n}Command`, cmd(n)])) }
})
vi.mock('@aws-sdk/credential-providers', () => ({ fromTokenFile: vi.fn((init: any) => ({ provider: 'web-identity', ...init })) }))
vi.mock('@/lib/email/shared', () => ({ adminMailFrom: () => 'from@x', mailShell: () => '<html/>', sendAuditedMail: vi.fn(async (m: any) => void h.mails.push(m)) }))

import { awsConnector, awsGroups, awsUserName, consolePassword, AWS_TEAM_PATH } from '@controller/lib/team-access/connectors/aws'

const m = { id: '11111111-2222-3333-4444-555555555555', email: 'Dev@Jeffi.test', name: 'Dev' }
const configure = () => {
  vi.stubEnv('TEAM_AWS_ACCESS_KEY_ID', 'AKIA')
  vi.stubEnv('TEAM_AWS_SECRET_ACCESS_KEY', 'secret')
  vi.stubEnv('TEAM_AWS_PERMISSIONS_BOUNDARY_ARN', 'arn:aws:iam::1:policy/jeffi-team-boundary')
  vi.stubEnv('TEAM_AWS_CONSOLE_URL', 'https://jeffi.signin.aws.amazon.com/console')
  vi.stubEnv('TEAM_ACCESS_LIVE', '1')
}

beforeEach(() => {
  h.calls.length = 0
  h.users.clear()
  h.groups.clear()
  h.mails.length = 0
  h.hidden.clear()
  h.clients.length = 0
})
afterEach(() => vi.unstubAllEnvs())

describe('AWS connector', () => {
  it('reports what is missing and never lists admin-level groups', () => {
    vi.stubEnv('TEAM_AWS_GROUPS', 'jeffi-developers,AdministratorAccess,jeffi-billing,jeffi-ops')
    const s = awsConnector.status()
    expect(s.configured).toBe(false)
    expect(s.missing).toContain('TEAM_AWS_PERMISSIONS_BOUNDARY_ARN')
    expect(awsGroups()).toEqual(['jeffi-developers', 'jeffi-ops'])
    configure()
    expect(awsConnector.status()).toMatchObject({ configured: true, missing: [] })
  })

  it('never calls AWS outside production unless asked to', async () => {
    configure()
    vi.stubEnv('TEAM_ACCESS_LIVE', '')
    await expect(awsConnector.grant(m, 'jeffi-developers')).rejects.toThrow(/outside production/)
    expect(h.calls).toHaveLength(0)
  })

  it('creates a bounded team user, emails the first password, adds the group', async () => {
    configure()
    const ref = await awsConnector.grant(m, 'jeffi-developers')
    expect(ref).toEqual({ userName: 'dev@jeffi.test', path: AWS_TEAM_PATH, created: true })
    const create = h.calls.find(c => c.cmd === 'CreateUser')!.input
    expect(create).toMatchObject({ Path: AWS_TEAM_PATH, PermissionsBoundary: 'arn:aws:iam::1:policy/jeffi-team-boundary' })
    expect(create.Tags).toContainEqual({ Key: 'jeffi:controller-user', Value: m.id })
    const profile = h.calls.find(c => c.cmd === 'CreateLoginProfile')!.input
    expect(profile.PasswordResetRequired).toBe(true)
    expect(h.calls.some(c => /AccessKey/.test(c.cmd) && c.cmd !== 'ListAccessKeys')).toBe(false)
    // The password goes to the member only, and the mail log keeps no body.
    expect(h.mails).toHaveLength(1)
    expect(h.mails[0]).toMatchObject({ to: 'Dev@Jeffi.test', redactBody: true })
    expect(h.mails[0].text).toContain(profile.Password)
    expect(JSON.stringify(ref)).not.toContain(profile.Password)
    expect(h.groups.get('dev@jeffi.test')).toEqual(new Set(['jeffi-developers']))
  })

  it('adds another group to an existing user without a new password', async () => {
    configure()
    await awsConnector.grant(m, 'jeffi-developers')
    h.mails.length = 0
    expect(await awsConnector.grant(m, 'jeffi-ops')).toMatchObject({ created: false })
    expect(h.mails).toHaveLength(0)
  })

  it('refuses groups off the allowlist and users it did not make', async () => {
    configure()
    await expect(awsConnector.grant(m, 'AdministratorAccess')).rejects.toThrow(/allowlisted/)
    h.users.set('dev@jeffi.test', { path: '/', tags: [] })
    await expect(awsConnector.grant(m, 'jeffi-developers')).rejects.toThrow(/outside/)
    h.users.set('dev@jeffi.test', { path: AWS_TEAM_PATH, tags: [{ Key: 'jeffi:controller-user', Value: 'someone-else' }] })
    await expect(awsConnector.grant(m, 'jeffi-developers')).rejects.toThrow(/someone else/)
  })

  it('removes the group, and the whole user once no group is left', async () => {
    configure()
    await awsConnector.grant(m, 'jeffi-developers')
    await awsConnector.grant(m, 'jeffi-ops')
    await awsConnector.revoke(m, 'jeffi-ops', { userName: 'dev@jeffi.test' })
    expect(h.users.has('dev@jeffi.test')).toBe(true)
    await awsConnector.revoke(m, 'jeffi-developers', { userName: 'dev@jeffi.test' })
    expect(h.users.has('dev@jeffi.test')).toBe(false)
    expect(h.calls.map(c => c.cmd)).toEqual(expect.arrayContaining(['DeleteLoginProfile', 'DeactivateMFADevice', 'DeleteUser']))
    // Already gone: nothing to do.
    await expect(awsConnector.revoke(m, 'jeffi-developers', {})).resolves.toBeUndefined()
  })

  it('prefers the role, assumed with the pod’s web identity token', async () => {
    vi.stubEnv('TEAM_AWS_PERMISSIONS_BOUNDARY_ARN', 'arn:aws:iam::1:policy/jeffi-team-boundary')
    vi.stubEnv('TEAM_AWS_CONSOLE_URL', 'https://1.signin.aws.amazon.com/console')
    expect(awsConnector.status().missing).toEqual(['TEAM_AWS_ROLE_ARN'])
    vi.stubEnv('TEAM_AWS_ROLE_ARN', 'arn:aws:iam::1:role/jeffi-team-access')
    vi.stubEnv('TEAM_ACCESS_LIVE', '1')
    vi.stubEnv('AWS_WEB_IDENTITY_TOKEN_FILE', '')
    const s = awsConnector.status()
    expect(s).toMatchObject({ configured: true, missing: [] })
    expect(s.notes?.[0]).toMatch(/web identity/)
    await expect(awsConnector.grant(m, 'jeffi-developers')).rejects.toThrow(/web identity token/)
    vi.stubEnv('AWS_WEB_IDENTITY_TOKEN_FILE', '/var/run/secrets/aws/token')
    await awsConnector.grant(m, 'jeffi-developers')
    expect(h.clients[0].credentials).toMatchObject({ provider: 'web-identity', roleArn: 'arn:aws:iam::1:role/jeffi-team-access', webIdentityTokenFile: '/var/run/secrets/aws/token' })
  })

  it('treats a user it may not read as absent, and refuses one that exists off the path', async () => {
    configure()
    h.hidden.add('dev@jeffi.test')
    await expect(awsConnector.grant(m, 'jeffi-developers')).rejects.toThrow(/already exists outside/)
    await expect(awsConnector.revoke(m, 'jeffi-developers', {})).resolves.toBeUndefined()
    expect(h.calls.some(c => c.cmd === 'DeleteUser')).toBe(false)
  })

  it('makes strong passwords and safe user names', () => {
    const p = consolePassword()
    expect(p).toHaveLength(20)
    expect(p).toMatch(/[A-Z]/)
    expect(p).toMatch(/[a-z]/)
    expect(p).toMatch(/[0-9]/)
    expect(p).toMatch(/[^A-Za-z0-9]/)
    expect(awsUserName({ ...m, email: `${'x'.repeat(70)}@y.test` })).toBe('jeffi-team-11111111')
  })
})
