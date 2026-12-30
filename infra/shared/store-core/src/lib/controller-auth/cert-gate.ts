import { query, queryOne } from '@/lib/shared/db'
import { normaliseCertSerial } from '@/lib/auth/admin-principal'

// The controller's client-certificate gate (the admin panel's enforceCertGate, for controller_users). Production only.
// A presented serial must be on record, live, and belong to this member: their own controller_certificates row, or an
// admin certificate of the same email (the founder's admin.<root> cert signs in the bootstrap owner, who has no
// controller cert yet).

export type ControllerCertGate = { ok: true; cn: string | null; serial: string | null } | { ok: false; status: 403; error: string }

const refuse = (error: string): ControllerCertGate => ({ ok: false, status: 403, error })

export async function controllerCertGate(u: { id: string; email: string }, cert: { cn: string; serial: string }): Promise<ControllerCertGate> {
  const cn = cert.cn || null
  if (process.env.NODE_ENV !== 'production') return { ok: true, cn, serial: normaliseCertSerial(cert.serial) }
  if (!cert.serial) return refuse('A controller client certificate is required to sign in. Install the certificate issued to you and try again.')
  const serial = normaliseCertSerial(cert.serial)
  if (!serial) return refuse('This certificate isn’t registered to your account.')

  const own = await queryOne<{ id: string }>(
    `SELECT id::text FROM controller_certificates WHERE serial = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > now()`,
    [serial, u.id]
  )
  if (own) {
    // A rotated certificate overlaps its successor (team-access/provisioning/certificates.ts): the first sign-in with
    // the newer one retires the older ones. Never fails the sign-in.
    await query(
      `UPDATE controller_certificates SET revoked_at = now(), revoke_reason = 'rotated'
        WHERE user_id = $1 AND revoked_at IS NULL AND serial <> $2
          AND issued_at < (SELECT issued_at FROM controller_certificates WHERE serial = $2 AND user_id = $1)`,
      [u.id, serial]
    ).catch(err => console.warn('[controller-certs] retiring older certificates failed', (err as Error)?.message))
    return { ok: true, cn, serial }
  }

  const admin = await queryOne<{ id: string }>(
    `SELECT ac.id::text FROM admin_certificates ac
       JOIN admins a ON a.id = ac.admin_id
       JOIN users usr ON usr.id = a.user_id
      WHERE ltrim(lower(ac.serial_number), '0') = $1 AND ac.is_revoked = FALSE AND ac.expires_at > now()
        AND lower(usr.email) = $2`,
    [serial, u.email.trim().toLowerCase()]
  )
  if (admin) return { ok: true, cn, serial }
  return refuse('This certificate isn’t registered to your account.')
}
