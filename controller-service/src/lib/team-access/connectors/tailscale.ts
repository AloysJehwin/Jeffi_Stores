import { ConnectorNotConfigured, liveCallsAllowed, listEnv, missingEnv, type Connector, type ConnectorStatus, type GrantMember } from './types'

// Tailscale: a tailnet invitation with the member role. The tag is a label for what the tailnet policy lets members
// reach; this connector never tags devices. Invites need a user-owned API key, which is full admin on the tailnet.

const REQUIRED = ['TEAM_TAILSCALE_API_KEY', 'TEAM_TAILSCALE_TAILNET']
const BASE = 'https://api.tailscale.com/api/v2'

/** Allowlisted tags; anything that looks privileged is dropped even if listed. */
export function tailscaleTags(): string[] {
  return listEnv('TEAM_TAILSCALE_TAGS', 'tag:dev').filter(t => /^tag:[a-z0-9-]{1,64}$/.test(t) && !/prod|server|ci|admin|owner/i.test(t))
}

/** The expiry date when it is set and valid, else null. */
function keyExpiry(): { date: string; past: boolean } | null {
  const d = process.env.TEAM_TAILSCALE_API_KEY_EXPIRES?.trim()
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null
  // Valid through the end of that day (UTC).
  return { date: d, past: Date.parse(`${d}T23:59:59Z`) < Date.now() }
}

function problems(): string[] {
  const missing = missingEnv(...REQUIRED)
  const exp = keyExpiry()
  if (exp?.past) return [...missing.filter(n => n !== 'TEAM_TAILSCALE_API_KEY'), `TEAM_TAILSCALE_API_KEY (expired ${exp.date})`]
  return missing
}

async function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.TEAM_TAILSCALE_API_KEY}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json: any = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = null
  }
  if (!res.ok && res.status !== 404) throw new Error(`Tailscale ${method} ${path} failed (${res.status}): ${json?.message || text.slice(0, 200) || res.statusText}`)
  return { status: res.status, json }
}

const tailnet = () => `/tailnet/${encodeURIComponent(process.env.TEAM_TAILSCALE_TAILNET!)}`

function ready(): void {
  if (problems().length) throw new ConnectorNotConfigured('tailscale')
  if (!liveCallsAllowed()) throw new Error('Live Tailscale calls are off outside production (set TEAM_ACCESS_LIVE=1 to allow).')
}

function guard(tag: string): void {
  ready()
  if (!tailscaleTags().includes(tag)) throw new Error(`${tag} is not an allowlisted Tailscale target.`)
}

async function findUser(email: string): Promise<{ id: string; role: string } | null> {
  const r = await call('GET', `${tailnet()}/users`)
  const users: any[] = r.json?.users || []
  const u = users.find(x => String(x.loginName || '').toLowerCase() === email.toLowerCase())
  return u ? { id: u.id, role: u.role } : null
}

export const tailscaleConnector: Connector = {
  id: 'tailscale',
  label: 'Tailscale',
  status(): ConnectorStatus {
    const missing = problems()
    const exp = keyExpiry()
    const notes = ['Uses a user-owned API key (full admin on the tailnet): Tailscale allows invites only with one.']
    if (exp && !exp.past) notes.push(`The API key expires on ${exp.date}; replace it before then.`)
    return {
      id: 'tailscale',
      label: 'Tailscale',
      configured: missing.length === 0,
      missing,
      targets: tailscaleTags().map(t => ({ id: t, label: t })),
      grants: 'A tailnet invitation with the member role; the tailnet policy lets members reach the chosen tag only.',
      notes,
      setup: [
        'In the tailnet policy, own tag:dev by autogroup:owner (tagOwners) and add a grant letting autogroup:member reach tag:dev only; remove any allow-all rule first so members reach nothing else.',
        'Create an API access token (Settings → Keys) for at most 90 days; Tailscale only accepts invites from a user-owned key.',
        'Put TEAM_TAILSCALE_API_KEY, TEAM_TAILSCALE_TAILNET and TEAM_TAILSCALE_API_KEY_EXPIRES (YYYY-MM-DD) in the controller secrets with infra/scripts/team-access-secret.sh; optionally TEAM_TAILSCALE_TAGS.',
      ],
    }
  },

  async grant(m: GrantMember, tag) {
    guard(tag)
    const user = await findUser(m.email)
    if (user) {
      if (user.role !== 'member') throw new Error(`${m.email} has the ${user.role} role on the tailnet; not touching them.`)
      return { userId: user.id, existing: true }
    }
    const open = await call('GET', `${tailnet()}/user-invites`)
    const invite = (Array.isArray(open.json) ? open.json : []).find((i: any) => String(i.email || '').toLowerCase() === m.email.toLowerCase())
    if (invite) return { inviteId: String(invite.id), email: m.email }
    const made = await call('POST', `${tailnet()}/user-invites`, [{ role: 'member', email: m.email }])
    const id = Array.isArray(made.json) ? made.json[0]?.id : null
    if (!id) throw new Error('Tailscale invitation returned no id.')
    return { inviteId: String(id), email: m.email }
  },

  // Works from the stored ref, so a grant whose tag has since left the allowlist can still be revoked.
  async revoke(m, _tag, ref) {
    ready()
    if (ref.existing) return
    if ((typeof ref.inviteId !== 'string' && typeof ref.inviteId !== 'number') || !ref.inviteId) return
    const id = encodeURIComponent(String(ref.inviteId))
    const got = await call('GET', `/user-invites/${id}`)
    if (got.status !== 404) {
      await call('DELETE', `/user-invites/${id}`)
      return
    }
    // Accepted or expired: remove the member they became, never anyone with a higher role.
    const email = typeof ref.email === 'string' && ref.email ? ref.email : m.email
    const user = await findUser(email)
    if (!user) return
    if (user.role !== 'member') throw new Error(`${email} has the ${user.role} role on the tailnet; not touching them.`)
    await call('POST', `/users/${encodeURIComponent(user.id)}/delete`)
  },
}
