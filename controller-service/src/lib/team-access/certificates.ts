import { query, queryMany, queryOne } from '@/lib/shared/db'
import { generateClientCertificate } from '@/lib/tenancy/certificates'
import { recordPortalCert } from '@/lib/tenancy/portal-certs'
import { certPortalUrl } from '@/lib/tenancy/cert-delivery'
import { sendCertInviteEmail } from '@/lib/email/certificates'
import { normaliseCertSerial } from '@/lib/auth/admin-principal'
import { revokeAllControllerSessions } from '@/lib/controller-auth/sessions'
import { controlPlanePool } from '@/lib/tenant-registry'

// Controller member certificates (mTLS, OU=Controller): issued per member, recorded in controller_certificates, delivered
// once through the certificate portal (portal_certs, role 'controller') and checked at sign-in (controller-auth/cert-gate).
// One live certificate per member; revoking one also signs the member out.

export interface MemberCertificate {
  serial: string
  expires_at: string
  revoked_at: string | null
  downloaded: boolean
}

export const PORTAL_ROLE = 'controller'
const STORE_NAME = 'Jeffi Controller'

export async function issueMemberCertificate(
  member: { id: string; email: string; name: string | null },
  byUserId: string | null,
  opts: { keepCurrent?: boolean } = {}
): Promise<{ serial: string; expiresAt: string; portalUrl: string }> {
  const cn = member.email.replace(/[^a-zA-Z0-9._@-]/g, '_')
  // One live certificate per member: the previous one stops working before the new one exists. A rotation before
  // expiry keeps it until it ends or the member first signs in with the new one (controller-auth/cert-gate).
  if (!opts.keepCurrent) await revokeLive(member.id, byUserId, 'replaced', false)
  const cert = await generateClientCertificate(cn, member.id, 'Controller')
  const serial = normaliseCertSerial(cert.serialNumber)!
  await query(`INSERT INTO controller_certificates (user_id, serial, common_name, expires_at) VALUES ($1, $2, $3, $4)`, [member.id, serial, cn, cert.expiresAt])
  await recordPortalCert({
    tenantId: null,
    serial: cert.serialNumber,
    commonName: cn,
    issuedTo: member.email,
    role: PORTAL_ROLE,
    storeName: STORE_NAME,
    p12Buffer: cert.p12Buffer,
    p12Password: cert.p12Password,
    expiresAt: cert.expiresAt,
    downloadToken: cert.downloadToken,
  })
  await sendCertInviteEmail(member.email, member.name || member.email, 'Controller member', undefined, { controller: true })
  return { serial, expiresAt: cert.expiresAt.toISOString(), portalUrl: certPortalUrl() }
}

/** Mirrors the revocation into the portal registry. Compared without leading zeros: portal_certs keeps the full 16-byte serial. Non-fatal, like revokePortalCerts. */
async function revokePortal(serials: string[]): Promise<void> {
  try {
    await controlPlanePool().query(`UPDATE portal_certs SET revoked_at = now() WHERE ltrim(lower(serial), '0') = ANY($1::text[]) AND revoked_at IS NULL`, [serials])
  } catch (err) {
    console.warn('[controller-certs] portal revoke failed (the certificate is revoked here):', (err as Error)?.message)
  }
}

/** Marks the member's live certificates revoked; returns their serials. */
async function revokeLive(userId: string, byUserId: string | null, reason: string, signOut: boolean): Promise<string[]> {
  const res = await query<{ serial: string }>(
    `UPDATE controller_certificates SET revoked_at = now(), revoked_by = $2, revoke_reason = $3
      WHERE user_id = $1 AND revoked_at IS NULL RETURNING serial`,
    [userId, byUserId, reason]
  )
  const serials = (res?.rows || []).map(r => r.serial)
  if (serials.length) await revokePortal(serials)
  if (signOut) await revokeAllControllerSessions(userId, 'certificate_revoked')
  return serials
}

/** Revokes every live certificate of a member and ends their sessions at once. Returns how many certificates. */
export async function revokeMemberCertificates(userId: string, byUserId: string | null, reason: string): Promise<number> {
  return (await revokeLive(userId, byUserId, reason, true)).length
}

type Row = { user_id: string; serial: string; expires_at: string; revoked_at: string | null; downloaded_at: string | null }

/** Latest certificate per member (for the team list); members with none are absent. */
export async function memberCertificates(userIds: string[]): Promise<Map<string, MemberCertificate>> {
  const out = new Map<string, MemberCertificate>()
  if (!userIds.length) return out
  const rows =
    (await queryMany<Omit<Row, 'downloaded_at'>>(
      `SELECT DISTINCT ON (user_id) user_id::text, serial, expires_at, revoked_at FROM controller_certificates WHERE user_id = ANY($1::uuid[]) ORDER BY user_id, issued_at DESC`,
      [userIds]
    )) || []
  if (!rows.length) return out
  let downloaded = new Set<string>()
  try {
    const r = await controlPlanePool().query(`SELECT ltrim(lower(serial), '0') AS serial FROM portal_certs WHERE downloaded_at IS NOT NULL AND ltrim(lower(serial), '0') = ANY($1::text[])`, [rows.map(x => x.serial)])
    downloaded = new Set(r.rows.map((x: { serial: string }) => x.serial))
  } catch (err) {
    console.warn('[controller-certs] download status unavailable:', (err as Error)?.message)
  }
  for (const r of rows) out.set(r.user_id, { serial: r.serial, expires_at: new Date(r.expires_at).toISOString(), revoked_at: r.revoked_at ? new Date(r.revoked_at).toISOString() : null, downloaded: downloaded.has(r.serial) })
  return out
}

export async function memberCertificate(userId: string): Promise<MemberCertificate | null> {
  return (await memberCertificates([userId])).get(userId) ?? null
}

/** True when the member has a certificate that is neither revoked nor expired. */
export async function hasLiveCertificate(userId: string): Promise<boolean> {
  return !!(await queryOne<{ id: string }>(`SELECT id::text FROM controller_certificates WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now() LIMIT 1`, [userId]))
}
