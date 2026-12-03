import { query, queryOne } from '@/lib/shared/db'
import { setGithubLogin } from '@/lib/controller-auth/users'
import { githubAccountKind, isGithubLogin } from './connectors/github'
import { TeamError } from './errors'

// A member's GitHub username, whoever sets it (the member in Settings, a team manager on the Members tab).

/** The cleaned username (null = remove it), refused when malformed, taken, or not a person on GitHub. */
export async function checkGithubLogin(userId: string, raw: unknown): Promise<string | null> {
  const login = typeof raw === 'string' ? raw.trim().replace(/^@/, '') : ''
  if (!login) return null
  if (!isGithubLogin(login)) throw new TeamError(400, 'That isn’t a valid GitHub username.')
  const taken = await queryOne<{ id: string }>(`SELECT id::text FROM controller_users WHERE lower(github_login) = lower($1) AND id <> $2 AND status <> 'removed' LIMIT 1`, [login, userId])
  if (taken) throw new TeamError(409, 'Another member already has that GitHub username.')
  const kind = await githubAccountKind(login)
  if (kind === 'missing') throw new TeamError(400, `There is no GitHub account called ${login}.`)
  if (kind === 'org') throw new TeamError(400, `${login} is a GitHub organisation, not a person.`)
  return login
}

export async function saveGithubLogin(userId: string, login: string | null): Promise<void> {
  await setGithubLogin(userId, login)
  // Grants that failed on the old username are tried again at once.
  await query(`UPDATE access_grants SET attempts = 0, next_attempt_at = now(), updated_at = now() WHERE user_id = $1 AND connector = 'github' AND state = 'failed'`, [userId])
}
