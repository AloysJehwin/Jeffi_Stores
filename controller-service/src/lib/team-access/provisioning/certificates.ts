import { controllerAudit } from '@/lib/controller-auth/audit'
import { listControllerUsers, type ControllerUser } from '@/lib/controller-auth/users'
import { issueMemberCertificate, memberCertificates, type MemberCertificate } from '../certificates'
import { readModes, type AccessMode } from './settings'

// Controller certificates kept current: an active member whose certificate ends within ROTATE_DAYS gets a new one
// while the old keeps working (cert-gate revokes it at the first sign-in with the new one); an active member whose
// certificate has expired, or who has none, gets one. A certificate revoked by hand is left alone (re-issuing is a
// person's call), and bootstrap owners are never touched. Runs in the daily access_expiry sweep, per the
// 'certificate' mode: dry run only plans.

export const ROTATE_DAYS = 30
const DAY = 86_400_000

export type CertState = 'none' | 'not_downloaded' | 'downloaded' | 'expiring' | 'expired' | 'revoked' | 'owner'
export type CertAction = 'rotate' | 'issue' | null

export interface CertPlan {
  state: CertState
  certificate: MemberCertificate | null
  daysLeft: number | null
  action: CertAction
}

type Member = Pick<ControllerUser, 'id' | 'status' | 'owner'>

export function planCertificate(m: Member, c: MemberCertificate | null, now = Date.now()): CertPlan {
  const daysLeft = c && !c.revoked_at ? Math.ceil((new Date(c.expires_at).getTime() - now) / DAY) : null
  let state: CertState
  if (m.owner) state = 'owner'
  else if (!c) state = 'none'
  else if (c.revoked_at) state = 'revoked'
  else if (new Date(c.expires_at).getTime() <= now) state = 'expired'
  else if (daysLeft !== null && daysLeft < ROTATE_DAYS) state = 'expiring'
  else state = c.downloaded ? 'downloaded' : 'not_downloaded'
  let action: CertAction = null
  if (!m.owner && m.status === 'active') {
    if (state === 'none' || state === 'expired') action = 'issue'
    else if (state === 'expiring') action = 'rotate'
  }
  return { state, certificate: c, daysLeft, action }
}

export async function certificatePlans(users: Member[], now = Date.now()): Promise<Map<string, CertPlan>> {
  const certs = await memberCertificates(users.map(u => u.id))
  return new Map(users.map(u => [u.id, planCertificate(u, certs.get(u.id) ?? null, now)]))
}

export interface RotationSummary {
  mode: AccessMode
  planned: number
  issued: number
  failed: number
}

/** The daily sweep. One member's failure never stops the others; each issue is audited. */
export async function rotateCertificates(): Promise<RotationSummary> {
  const mode = (await readModes()).certificate
  const out: RotationSummary = { mode, planned: 0, issued: 0, failed: 0 }
  if (mode === 'off') return out
  const users = (await listControllerUsers()).filter(u => u.status === 'active' && !u.owner)
  const plans = await certificatePlans(users)
  for (const u of users) {
    const p = plans.get(u.id)
    if (!p?.action) continue
    out.planned++
    if (mode !== 'live') continue
    try {
      const c = await issueMemberCertificate({ id: u.id, email: u.email, name: u.name }, null, { keepCurrent: p.action === 'rotate' })
      out.issued++
      void controllerAudit({
        actorId: null,
        actorEmail: null,
        action: p.action === 'rotate' ? 'member_certificate_rotated' : 'member_certificate_issued',
        entityType: 'controller_user',
        entityId: u.id,
        summary: p.action === 'rotate' ? `Rotated ${u.email}'s controller certificate (the old one ends in ${p.daysLeft} days)` : `Issued ${u.email} a controller certificate (${p.state === 'expired' ? 'the old one expired' : 'they had none'})`,
        metadata: { member_email: u.email, serial: c.serial, expires_at: c.expiresAt, previous: p.certificate?.serial ?? null },
        request: null,
      })
    } catch (err) {
      out.failed++
      console.error('[controller-certs] rotation failed for', u.email, (err as Error)?.message)
    }
  }
  return out
}
