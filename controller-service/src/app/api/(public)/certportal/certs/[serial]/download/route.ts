import { NextRequest, NextResponse } from 'next/server'
import { controlPlanePool } from '@/lib/tenant-registry'
import { verifyPortalToken, PORTAL_COOKIE } from '@/lib/auth/portal-session'
import { decryptPortalSecret } from '@/lib/tenancy/portal-certs'
import { certNeedsMobileCheck, controllerCertRefusal, downloadableCert, inCertStore, isControllerCert, mailCertDownloaded } from '@controller/lib/auth/cert-mobile'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// One-time download of the signed-in admin's own certificate. The download is claimed by an ATOMIC
// conditional UPDATE (sets downloaded_at only where it is still NULL and the cert is not revoked/
// expired, scoped to the signed-in email) — so two concurrent clicks cannot both succeed, and a
// copied link for someone else's serial matches no row. The password is returned in a header, never
// in a file or a log.
export async function GET(request: NextRequest, { params }: { params: Promise<{ serial: string }> }) {
  const { serial } = await params
  const session = await verifyPortalToken(request.cookies.get(PORTAL_COOKIE)?.value).catch(() => null)
  if (!session) return NextResponse.json({ error: await controllerApi('notSignedIn') }, { status: 401 })

  const pool = controlPlanePool()

  // A controller certificate needs a member who may sign in (or an open invitation) instead of a mobile number. Both
  // checks run before the claim so the one download isn't used up.
  const cert = await downloadableCert(serial, session.email)
  const abroad = { store: false }
  if (isControllerCert(cert)) {
    const refusal = await controllerCertRefusal(session.email)
    if (refusal) return NextResponse.json({ error: refusal }, { status: 403 })
  } else if (cert) {
    // A verified mobile number comes first for an admin certificate, where a code can reach it: outside India the
    // admin is told of the download by email instead.
    const check = certNeedsMobileCheck()
    let verified: boolean | null = null
    try {
      verified = await inCertStore(cert.tenant_id, cert.store_name, session.email, async ({ admin, asksMobile }) => {
        abroad.store = !asksMobile
        return !asksMobile || !!admin?.mobile_verified_at
      })
    } catch (e) {
      if (check) throw e
    }
    if (check && !verified)
      return NextResponse.json({ error: 'Verify your mobile number before downloading.', needsMobile: true }, { status: 409 })
  }

  // Claim the download atomically. Only succeeds for THIS email's cert that is still downloadable.
  const claim = await pool.query(
    `UPDATE portal_certs
        SET downloaded_at = now()
      WHERE serial = $1
        AND lower(issued_to) = lower($2)
        AND downloaded_at IS NULL
        AND revoked_at IS NULL
        AND expires_at > now()
      RETURNING p12_data_enc, p12_password_enc, common_name`,
    [serial, session.email]
  )

  if (!claim.rows[0]) {
    // Distinguish "already downloaded / revoked / expired" from "no such cert for you" for a clear
    // message, without leaking whether a serial exists for a different email.
    const existing = await pool.query(
      `SELECT downloaded_at, revoked_at, expires_at FROM portal_certs
        WHERE serial = $1 AND lower(issued_to) = lower($2)`,
      [serial, session.email]
    )
    const row = existing.rows[0]
    if (!row) return NextResponse.json({ error: await controllerApi('certificateNotFoundForThisAccount') }, { status: 404 })
    if (row.revoked_at) return NextResponse.json({ error: 'This certificate has been revoked' }, { status: 410 })
    if (new Date(row.expires_at).getTime() <= Date.now())
      return NextResponse.json({ error: 'This certificate has expired' }, { status: 410 })
    return NextResponse.json(
      { error: 'This certificate has already been downloaded. Ask an admin to re-issue it.' },
      { status: 410 }
    )
  }

  let p12: Buffer
  let password: string
  try {
    p12 = Buffer.from(decryptPortalSecret(claim.rows[0].p12_data_enc), 'base64')
    password = decryptPortalSecret(claim.rows[0].p12_password_enc)
  } catch {
    return NextResponse.json({ error: 'Certificate could not be decrypted. Contact support.' }, { status: 500 })
  }

  // A failed notice never stops the download.
  if (abroad.store && cert) await mailCertDownloaded(cert.tenant_id, cert.store_name, session.email).catch(() => {})

  const cn = String(claim.rows[0].common_name || 'admin').replace(/[^a-zA-Z0-9._@-]/g, '_')
  return new NextResponse(new Uint8Array(p12), {
    headers: {
      'Content-Type': 'application/x-pkcs12',
      'Content-Disposition': `attachment; filename="${cn}.p12"`,
      // The import password. Read once by the portal UI and shown on screen; never logged or emailed.
      'X-Cert-Password': password,
      'Cache-Control': 'no-store',
    },
  })
}
