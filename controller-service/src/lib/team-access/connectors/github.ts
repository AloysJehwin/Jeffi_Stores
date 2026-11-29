import crypto from 'crypto'
import { SignJWT } from 'jose'
import { ConnectorNotConfigured, liveCallsAllowed, listEnv, missingEnv, type Connector, type ConnectorStatus, type GrantMember } from './types'

// GitHub: a GitHub App with only the organisation Members permission adds a member to an allowlisted team (GitHub
// invites them to the organisation when they are not in it yet). Revoke removes the team membership and, when this
// grant brought them into the organisation and no allowlisted team is left, the organisation membership too. Org
// admins are never touched. The app key signs a short JWT; the installation token it buys is never stored or logged.

const REQUIRED = ['TEAM_GITHUB_APP_ID', 'TEAM_GITHUB_PRIVATE_KEY', 'TEAM_GITHUB_ORG']
const API = 'https://api.github.com'
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/

export const isGithubLogin = (s: string) => LOGIN.test(s)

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

async function installationToken(org: string): Promise<string> {
  const pem = process.env.TEAM_GITHUB_PRIVATE_KEY!.replace(/\\n/g, '\n')
  const appId = process.env.TEAM_GITHUB_APP_ID!.trim()
  const now = Math.floor(Date.now() / 1000)
  const jwt = await new SignJWT({}).setProtectedHeader({ alg: 'RS256' }).setIssuedAt(now - 60).setExpirationTime(now + 540).setIssuer(appId).sign(crypto.createPrivateKey(pem))
  const inst = await call('GET', `/orgs/${org}/installation`, `Bearer ${jwt}`)
  const tok = await call('POST', `/app/installations/${inst.data.id}/access_tokens`, `Bearer ${jwt}`, { permissions: { members: 'write' } })
  if (typeof tok.data?.token !== 'string') throw new Error('GitHub returned no installation token.')
  return tok.data.token
}

async function session(): Promise<{ org: string; gh: (method: string, path: string, body?: unknown, ok?: number[]) => Promise<Res> }> {
  if (missingEnv(...REQUIRED).length) throw new ConnectorNotConfigured('github')
  if (!liveCallsAllowed()) throw new Error('Live GitHub calls are off outside production (set TEAM_ACCESS_LIVE=1 to allow).')
  const org = process.env.TEAM_GITHUB_ORG!.trim()
  const auth = `Bearer ${await installationToken(org)}`
  return { org, gh: (method, path, body, ok) => call(method, path, auth, body, ok) }
}

const needLogin = (m: GrantMember) => new Error(`Add ${m.email}’s GitHub username on their profile first.`)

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
      targets: githubTeams().map(t => ({ id: t, label: t })),
      grants: 'Membership of the chosen team in the organisation, through a GitHub App that can only manage members.',
      notes: ['Acts as a GitHub App with only the organisation Members permission.', 'Members need their GitHub username on My profile before a grant.'],
      setup: [
        'Create a GitHub App "jeffi-team-access" owned by the organisation, with only the Members (read and write) organisation permission and no webhook, and install it on the organisation.',
        'Create the teams as a hierarchy: contributors (triage) > developers (write) > maintainers (maintain; never grantable here). Child teams inherit their parent’s access.',
        'Generate a private key; store it with scripts/team-access-secret.sh TEAM_GITHUB_PRIVATE_KEY --file <key.pem>, plus TEAM_GITHUB_APP_ID and TEAM_GITHUB_ORG; optionally TEAM_GITHUB_TEAMS.',
      ],
    }
  },

  async grant(m, team) {
    if (missingEnv(...REQUIRED).length) throw new ConnectorNotConfigured('github')
    if (!liveCallsAllowed()) throw new Error('Live GitHub calls are off outside production (set TEAM_ACCESS_LIVE=1 to allow).')
    if (!githubTeams().includes(team)) throw new Error(`${team} is not an allowlisted GitHub team.`)
    const login = m.githubLogin?.trim() || ''
    if (!LOGIN.test(login)) throw needLogin(m)
    const { org, gh } = await session()
    const inOrg = await gh('GET', `/orgs/${org}/memberships/${login}`, undefined, [404])
    const added = await gh('PUT', `/orgs/${org}/teams/${team}/memberships/${login}`, { role: 'member' })
    return { login, team, addedToOrg: inOrg.status === 404, state: added.data?.state ?? null }
  },

  // A grant whose team has since left the allowlist can still be revoked; the slug only has to be well-formed.
  async revoke(m, team, ref) {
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
