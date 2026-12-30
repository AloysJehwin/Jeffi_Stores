import crypto from 'crypto'
import { SignJWT } from 'jose'
import { ConnectorNotConfigured, liveCallsAllowed, listEnv, missingEnv, type Connector, type ConnectorStatus, type GrantMember } from './types'

// GitHub: a GitHub App with only the organisation Members permission adds a member to an allowlisted team (GitHub
// invites them to the organisation when they are not in it yet). Revoke removes the team membership and, when this
// grant brought them into the organisation and no allowlisted team is left, the organisation membership too. Org
// owners already have everything: counted as access, never added or removed. The app key signs a short JWT; the
// installation token it buys is never stored or logged.
// Target `repo:<owner>/<name>` (TEAM_GITHUB_ROOT_REPO): a collaborator on the root repo, through a second app installed
// on that repo only (Administration: write); only collaborators it added are ever removed. The repo owner counts as
// access without a call.

const REQUIRED = ['TEAM_GITHUB_APP_ID', 'TEAM_GITHUB_PRIVATE_KEY', 'TEAM_GITHUB_ORG']
const REPO_REQUIRED = ['TEAM_GITHUB_REPO_APP_ID', 'TEAM_GITHUB_REPO_PRIVATE_KEY', 'TEAM_GITHUB_ROOT_REPO']
const REPO = /^([A-Za-z0-9-]{1,39})\/([\w.-]{1,100})$/
const API = 'https://api.github.com'
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/

export const isGithubLogin = (s: string) => LOGIN.test(s)
const needLogin = (m: GrantMember) => new Error(`Add ${m.email}’s GitHub username on their profile first.`)

/** Allowlisted teams; anything that looks admin-level is dropped even if listed. */
export function githubTeams(): string[] {
  return listEnv('TEAM_GITHUB_TEAMS', 'contributors,developers').filter(t => /^[a-z0-9][a-z0-9-]{0,99}$/.test(t) && !/admin|owner|maintainer|security|billing/i.test(t))
}

interface Res {
  status: number
  data: any
}

async function call(method: string, path: string, auth: string, body?: unknown, okStatuses: number[] = []): Promise<Res> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'jeffi-controller',
      Authorization: auth,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok && !okStatuses.includes(res.status)) {
    throw new Error(`GitHub ${method} ${path} failed (${res.status}): ${typeof data?.message === 'string' ? data.message.slice(0, 200) : 'no message'}`)
  }
  return { status: res.status, data }
}

async function appJwt(idVar: string, keyVar: string): Promise<string> {
  const pem = process.env[keyVar]!.replace(/\\n/g, '\n')
  const now = Math.floor(Date.now() / 1000)
  return new SignJWT({}).setProtectedHeader({ alg: 'RS256' }).setIssuedAt(now - 60).setExpirationTime(now + 540).setIssuer(process.env[idVar]!.trim()).sign(crypto.createPrivateKey(pem))
}

async function installationToken(org: string): Promise<string> {
  const jwt = await appJwt('TEAM_GITHUB_APP_ID', 'TEAM_GITHUB_PRIVATE_KEY')
  const inst = await call('GET', `/orgs/${org}/installation`, `Bearer ${jwt}`)
  const tok = await call('POST', `/app/installations/${inst.data.id}/access_tokens`, `Bearer ${jwt}`, { permissions: { members: 'write' } })
  if (typeof tok.data?.token !== 'string') throw new Error('GitHub returned no installation token.')
  return tok.data.token
}

/** The root repo as owner/name, or null when unset or malformed. */
export function githubRootRepo(): string | null {
  const r = process.env.TEAM_GITHUB_ROOT_REPO?.trim() || ''
  return REPO.test(r) ? r : null
}
export const githubRepoMissing = () => missingEnv(...REPO_REQUIRED)
const repoTarget = () => (githubRootRepo() && !githubRepoMissing().length ? `repo:${githubRootRepo()}` : null)

/** A token for the root repo only, from the repo app: Administration (collaborators) and Metadata, nothing else. */
async function repoToken(permissions: Record<string, string> = { administration: 'write', metadata: 'read' }): Promise<{ owner: string; name: string; token: string }> {
  const repo = githubRootRepo()
  if (!repo || githubRepoMissing().length) throw new Error('The root repo is not configured (TEAM_GITHUB_REPO_APP_ID, TEAM_GITHUB_REPO_PRIVATE_KEY, TEAM_GITHUB_ROOT_REPO).')
  if (!liveCallsAllowed()) throw new Error('Live GitHub calls are off outside production (set TEAM_ACCESS_LIVE=1 to allow).')
  const [owner, name] = repo.split('/')
  const jwt = await appJwt('TEAM_GITHUB_REPO_APP_ID', 'TEAM_GITHUB_REPO_PRIVATE_KEY')
  const inst = await call('GET', `/repos/${owner}/${name}/installation`, `Bearer ${jwt}`)
  const tok = await call('POST', `/app/installations/${inst.data.id}/access_tokens`, `Bearer ${jwt}`, { repositories: [name], permissions })
  if (typeof tok.data?.token !== 'string') throw new Error('GitHub returned no installation token.')
  return { owner, name, token: tok.data.token }
}

/** Read-only GitHub access for the activity feed: the org app (org repos) and the repo app (root repo), when set. */
export async function githubReader(): Promise<{ org: string | null; orgGet: ((path: string) => Promise<Res>) | null; root: string | null; rootGet: ((path: string) => Promise<Res>) | null }> {
  if (!liveCallsAllowed()) throw new Error('Live GitHub calls are off outside production (set TEAM_ACCESS_LIVE=1 to allow).')
  const org = missingEnv(...REQUIRED).length ? null : process.env.TEAM_GITHUB_ORG!.trim()
  const orgAuth = org ? `Bearer ${await installationToken(org)}` : null
  const root = repoTarget() ? await repoToken({ metadata: 'read' }) : null
  return {
    org,
    orgGet: orgAuth ? path => call('GET', path, orgAuth) : null,
    root: root ? `${root.owner}/${root.name}` : null,
    rootGet: root ? path => call('GET', path, `Bearer ${root.token}`) : null,
  }
}

async function grantRepo(m: GrantMember, target: string): Promise<Record<string, unknown>> {
  if (target !== repoTarget()) throw new Error(`${target} is not the configured root repo.`)
  const login = m.githubLogin?.trim() || ''
  if (!LOGIN.test(login)) throw needLogin(m)
  const repo = githubRootRepo()!
  // The owner already has the repo: nothing to add now or remove later.
  if (login.toLowerCase() === repo.split('/')[0].toLowerCase()) return { login, repo, preexisting: true, owner: true }
  const { owner, name, token } = await repoToken()
  const auth = `Bearer ${token}`
  const already = await call('GET', `/repos/${owner}/${name}/collaborators/${login}`, auth, undefined, [404])
  if (already.status === 204) return { login, repo: `${owner}/${name}`, preexisting: true }
  const added = await call('PUT', `/repos/${owner}/${name}/collaborators/${login}`, auth, {})
  return { login, repo: `${owner}/${name}`, preexisting: false, invitationId: typeof added.data?.id === 'number' ? added.data.id : null }
}

async function revokeRepo(m: GrantMember, target: string, ref: Record<string, unknown>): Promise<void> {
  if (ref.preexisting) return
  const repo = target.slice('repo:'.length)
  if (!REPO.test(repo)) throw new Error(`${target} is not a repo target.`)
  const login = (typeof ref.login === 'string' && ref.login) || m.githubLogin || ''
  if (!LOGIN.test(login)) return
  const { owner, name, token } = await repoToken()
  if (`${owner}/${name}`.toLowerCase() !== repo.toLowerCase()) throw new Error(`${repo} is no longer the configured root repo; remove the collaborator by hand.`)
  if (login.toLowerCase() === owner.toLowerCase()) return
  const auth = `Bearer ${token}`
  if (typeof ref.invitationId === 'number') await call('DELETE', `/repos/${owner}/${name}/invitations/${ref.invitationId}`, auth, undefined, [404])
  await call('DELETE', `/repos/${owner}/${name}/collaborators/${login}`, auth, undefined, [404])
}

/** A pending collaborator invitation: still open (same ref), accepted (state active), or gone (null). */
async function checkRepo(target: string, ref: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const login = typeof ref.login === 'string' ? ref.login : ''
  if (!LOGIN.test(login) || typeof ref.invitationId !== 'number') return ref
  const { owner, name, token } = await repoToken()
  if (target.toLowerCase() !== `repo:${owner}/${name}`.toLowerCase()) return ref
  const auth = `Bearer ${token}`
  if ((await call('GET', `/repos/${owner}/${name}/collaborators/${login}`, auth, undefined, [404])).status === 204) return { ...ref, invitationId: null, state: 'active' }
  const open = await call('GET', `/repos/${owner}/${name}/invitations?per_page=100`, auth)
  const mine = Array.isArray(open.data) ? open.data.find((i: any) => i?.id === ref.invitationId || i?.invitee?.login?.toLowerCase() === login.toLowerCase()) : null
  return mine && !mine.expired ? ref : null
}

/** Whether the username is a person on GitHub; null when it can't be checked from here. */
export async function githubAccountKind(login: string): Promise<'user' | 'org' | 'missing' | null> {
  if (!LOGIN.test(login) || missingEnv(...REQUIRED).length || !liveCallsAllowed()) return null
  try {
    const { gh } = await session()
    const r = await gh('GET', `/users/${login}`, undefined, [404])
    return r.status === 404 ? 'missing' : r.data?.type === 'Organization' ? 'org' : 'user'
  } catch (err) {
    console.warn('[team-access] GitHub username not checked:', (err as Error)?.message)
    return null
  }
}

async function session(): Promise<{ org: string; gh: (method: string, path: string, body?: unknown, ok?: number[]) => Promise<Res> }> {
  if (missingEnv(...REQUIRED).length) throw new ConnectorNotConfigured('github')
  if (!liveCallsAllowed()) throw new Error('Live GitHub calls are off outside production (set TEAM_ACCESS_LIVE=1 to allow).')
  const org = process.env.TEAM_GITHUB_ORG!.trim()
  const auth = `Bearer ${await installationToken(org)}`
  return { org, gh: (method, path, body, ok) => call(method, path, auth, body, ok) }
}


export const githubConnector: Connector = {
  id: 'github',
  label: 'GitHub',
  status(): ConnectorStatus {
    const missing = missingEnv(...REQUIRED)
    return {
      id: 'github',
      label: 'GitHub',
      configured: missing.length === 0,
      missing,
      targets: [...githubTeams().map(t => ({ id: t, label: t })), ...(repoTarget() ? [{ id: repoTarget()!, label: `${githubRootRepo()} (collaborator)` }] : [])],
      grants: 'Membership of the chosen team in the organisation, through a GitHub App that can only manage members.',
      notes: [
        'Acts as a GitHub App with only the organisation Members permission.',
        'Members need their GitHub username before a grant: they set it in Settings, or a team manager sets it on the Members tab.',
        'TEAM_GITHUB_ROLE_TEAMS ("role:team,role:none") moves a role to another allowlisted team; the default is contributors for finance, support and viewer, developers for the rest.',
        repoTarget()
          ? `Root repo ${githubRootRepo()}: collaborators through a second app installed on that repo only.`
          : `Root repo collaborators are off until ${githubRepoMissing().join(', ') || 'TEAM_GITHUB_ROOT_REPO (owner/name)'} ${githubRepoMissing().length > 1 ? 'are' : 'is'} set.`,
      ],
      setup: [
        'Create a GitHub App "jeffi-team-access" owned by the organisation, with only the Members (read and write) organisation permission and no webhook, and install it on the organisation.',
        'Create the teams as a hierarchy: contributors (triage) > developers (write) > maintainers (maintain; never grantable here). Child teams inherit their parent’s access.',
        'Generate a private key; store it with infra/scripts/team-access-secret.sh TEAM_GITHUB_PRIVATE_KEY --file <key.pem>, plus TEAM_GITHUB_APP_ID and TEAM_GITHUB_ORG; optionally TEAM_GITHUB_TEAMS.',
        'Root repo: create a second GitHub App "jeffi-repo-access" owned by the repo owner, with only the Administration (read and write) and Metadata (read) repository permissions and no webhook, and install it on that one repository.',
        'Store its key with infra/scripts/team-access-secret.sh TEAM_GITHUB_REPO_PRIVATE_KEY --file <key.pem>, plus TEAM_GITHUB_REPO_APP_ID and TEAM_GITHUB_ROOT_REPO (owner/name).',
      ],
    }
  },

  async grant(m, team) {
    if (team.startsWith('repo:')) return grantRepo(m, team)
    if (missingEnv(...REQUIRED).length) throw new ConnectorNotConfigured('github')
    if (!liveCallsAllowed()) throw new Error('Live GitHub calls are off outside production (set TEAM_ACCESS_LIVE=1 to allow).')
    if (!githubTeams().includes(team)) throw new Error(`${team} is not an allowlisted GitHub team.`)
    const login = m.githubLogin?.trim() || ''
    if (!LOGIN.test(login)) throw needLogin(m)
    const { org, gh } = await session()
    const inOrg = await gh('GET', `/orgs/${org}/memberships/${login}`, undefined, [404])
    if (inOrg.status === 200 && inOrg.data?.role === 'admin') return { login, team, preexisting: true, orgAdmin: true, addedToOrg: false }
    const added = await gh('PUT', `/orgs/${org}/teams/${team}/memberships/${login}`, { role: 'member' })
    // Still pending in the organisation: an earlier grant invited them.
    return { login, team, addedToOrg: inOrg.status === 404 || inOrg.data?.state === 'pending', state: added.data?.state ?? null }
  },

  async check(_m, team, ref) {
    if (team.startsWith('repo:')) return checkRepo(team, ref)
    const login = typeof ref.login === 'string' ? ref.login : ''
    if (ref.state !== 'pending' || !LOGIN.test(login)) return ref
    const { org, gh } = await session()
    const now = await gh('GET', `/orgs/${org}/teams/${team}/memberships/${login}`, undefined, [404])
    if (now.status === 404) return null
    return now.data?.state === 'active' ? { ...ref, state: 'active' } : ref
  },

  // A grant whose team has since left the allowlist can still be revoked; the slug only has to be well-formed.
  async revoke(m, team, ref) {
    if (team.startsWith('repo:')) return revokeRepo(m, team, ref)
    if (ref.preexisting) return
    if (missingEnv(...REQUIRED).length) throw new ConnectorNotConfigured('github')
    if (!liveCallsAllowed()) throw new Error('Live GitHub calls are off outside production (set TEAM_ACCESS_LIVE=1 to allow).')
    if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(team)) throw new Error(`${team} is not a GitHub team slug.`)
    const login = (typeof ref.login === 'string' && ref.login) || m.githubLogin || ''
    if (!LOGIN.test(login)) return
    const { org, gh } = await session()
    await gh('DELETE', `/orgs/${org}/teams/${team}/memberships/${login}`, undefined, [404])
    if (!ref.addedToOrg) return
    for (const t of githubTeams()) {
      if ((await gh('GET', `/orgs/${org}/teams/${t}/memberships/${login}`, undefined, [404])).status !== 404) return
    }
    const mem = await gh('GET', `/orgs/${org}/memberships/${login}`, undefined, [404])
    if (mem.status === 200 && mem.data?.role === 'member') await gh('DELETE', `/orgs/${org}/memberships/${login}`, undefined, [404])
  },
}
