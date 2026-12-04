import { getControllerUser } from '@/lib/controller-auth/users'
import { listGrants } from './grants'
import { roleTargets } from './provisioning/matrix'
import { isInvited } from './provisioning/plan'

// What a member still has to do before their role's GitHub access reaches them.

export type GithubNoticeData = { kind: 'no_login' } | { kind: 'invited'; links: { label: string; href: string }[] }

export async function githubNotice(userId: string): Promise<GithubNoticeData | null> {
  const u = await getControllerUser(userId)
  if (!u || u.owner || u.status !== 'active' || !roleTargets(u.role, 'github').targets.length) return null
  if (!u.github_login) return { kind: 'no_login' }
  const org = process.env.TEAM_GITHUB_ORG?.trim()
  const links = new Map<string, string>()
  for (const g of await listGrants({ userId })) {
    if (g.connector !== 'github' || g.state !== 'active' || !isInvited(g.external_ref)) continue
    const repo = typeof g.external_ref.repo === 'string' ? g.external_ref.repo : null
    if (repo) links.set(`https://github.com/${repo}/invitations`, repo)
    else if (org) links.set(`https://github.com/orgs/${org}/invitation`, `${org} organisation`)
  }
  return links.size ? { kind: 'invited', links: [...links].map(([href, label]) => ({ href, label })) } : null
}
