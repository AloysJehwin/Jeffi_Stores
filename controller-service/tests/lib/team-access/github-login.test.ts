import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ taken: null as { id: string } | null, kind: null as string | null }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(async () => ({ rowCount: 1, rows: [] })), queryOne: vi.fn(async () => h.taken) }))
vi.mock('@/lib/controller-auth/users', () => ({ setGithubLogin: vi.fn() }))
vi.mock('@controller/lib/team-access/connectors/github', async () => {
  const actual = await vi.importActual<typeof import('@controller/lib/team-access/connectors/github')>('@controller/lib/team-access/connectors/github')
  return { isGithubLogin: actual.isGithubLogin, githubAccountKind: vi.fn(async () => h.kind) }
})

import { checkGithubLogin, saveGithubLogin } from '@controller/lib/team-access/github-login'
import { query } from '@/lib/shared/db'
import { setGithubLogin } from '@/lib/controller-auth/users'

beforeEach(() => {
  h.taken = null
  h.kind = 'user'
  vi.clearAllMocks()
})

describe('GitHub username checks', () => {
  it('cleans the value; empty removes it', async () => {
    expect(await checkGithubLogin('u1', ' @octo-cat ')).toBe('octo-cat')
    expect(await checkGithubLogin('u1', '  ')).toBeNull()
  })

  it('refuses a malformed, taken, missing or organisation name', async () => {
    await expect(checkGithubLogin('u1', 'bad--name')).rejects.toMatchObject({ status: 400 })
    h.taken = { id: 'u2' }
    await expect(checkGithubLogin('u1', 'octo')).rejects.toMatchObject({ status: 409 })
    h.taken = null
    h.kind = 'missing'
    await expect(checkGithubLogin('u1', 'octo')).rejects.toMatchObject({ status: 400 })
    h.kind = 'org'
    await expect(checkGithubLogin('u1', 'octo')).rejects.toMatchObject({ status: 400 })
  })

  it('accepts a name it can’t check from here', async () => {
    h.kind = null
    expect(await checkGithubLogin('u1', 'octo')).toBe('octo')
  })

  it('saving retries the failed GitHub grants at once', async () => {
    await saveGithubLogin('u1', 'octo')
    expect(setGithubLogin).toHaveBeenCalledWith('u1', 'octo')
    expect(vi.mocked(query).mock.calls[0][0]).toContain("connector = 'github' AND state = 'failed'")
  })
})
