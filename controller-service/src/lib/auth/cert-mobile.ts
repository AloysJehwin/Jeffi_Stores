import 'server-only'
import { controlPlanePool, lookupTenantContextById } from '@/lib/tenant-registry'
import { queryOne } from '@/lib/shared/db'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { platformBrandName } from '@/lib/catalog/brand'
import { activeAdminByEmail, type AdminMobileRow, type AdminStore } from '@/lib/auth/admin-mobile'
import { INDIA_REGION, getStoreRegion, isIndiaStore, type StoreRegion } from '@/lib/region'

// The certificate portal asks for a verified mobile number before the first download. A certificate
// belongs to one store (or the platform), so the admin and its number are read in that store. Codes reach
// Indian numbers only, so a store outside India has no mobile step: its admin hears of each download by email.

export const certNeedsMobileCheck = () => process.env.CERTPORTAL_REQUIRE_MOBILE !== 'false'

export interface CertStore {
  store: AdminStore
  storeName: string
  admin: AdminMobileRow | null
  /** The store's region; the platform's own certificates count as India's. */
  region: StoreRegion
  /** False outside India, where no code could reach the admin's number. */
  asksMobile: boolean
}

/** Runs fn inside the store a certificate belongs to, with the active admin for the signed-in email. */
export async function inCertStore<T>(tenantId: string | null, storeName: string | null, email: string, fn: (c: CertStore) => Promise<T>): Promise<T | null> {
  const run = async () => {
    const region = tenantId ? await getStoreRegion() : INDIA_REGION
    const admin = await activeAdminByEmail(email)
    return fn({ store: tenantId, storeName: storeName || platformBrandName(), admin, region, asksMobile: !tenantId || isIndiaStore(region) })
  }
  if (!tenantId) return run()
  const ctx = await lookupTenantContextById(tenantId)
  return ctx ? runWithTenantContext(ctx, run) : null
}

/** The signed-in admin's certificate by serial, if it can still be downloaded. */
export async function downloadableCert(serial: string, email: string) {
  const { rows } = await controlPlanePool().query(
    `SELECT tenant_id::text, store_name, role FROM portal_certs
      WHERE serial = $1 AND lower(issued_to) = lower($2) AND revoked_at IS NULL AND expires_at > now() AND downloaded_at IS NULL`,
    [serial, email]
  )
  return (rows[0] as { tenant_id: string | null; store_name: string | null; role: string | null } | undefined) ?? null
}

/** Controller certificates (tenant_id NULL, role 'controller') belong to a controller member, not an admin: no mobile step. */
export const isControllerCert = (c: { role: string | null } | null | undefined) => c?.role === 'controller'

const NOT_ACTIVE = 'Your controller access is not active. Ask an administrator.'

/** Why this email can't download its controller certificate, or null when it can: a member who can sign in (active or
 *  onboarding), or an invited one whose invitation is still open. The controller host needs the certificate at the
 *  edge, so an invited member can't reach the sign-in that starts onboarding without it. Suspended, removed and
 *  past-end-date members never can. */
export async function controllerCertRefusal(email: string): Promise<string | null> {
  const row = await queryOne<{ status: string; invite_open: boolean; ended: boolean }>(
    `SELECT status, (invite_expires_at IS NOT NULL AND invite_expires_at > now()) AS invite_open,
            (removed_at IS NOT NULL OR suspended_at IS NOT NULL OR (access_expires_at IS NOT NULL AND access_expires_at <= now())) AS ended
       FROM controller_users WHERE lower(email) = lower($1)`,
    [email]
  )
  if (!row || row.ended) return NOT_ACTIVE
  if (row.status === 'active' || row.status === 'onboarding') return null
  if (row.status === 'invited') return row.invite_open ? null : 'Your controller invitation has expired. Ask an administrator to resend it.'
  return NOT_ACTIVE
}

/** Tells the admin of a store outside India that their certificate was just downloaded, with the time on the store's
 *  clock, since no mobile step stood before it. No password or file in it. India and the platform get none.
 *  i18n-keys: controller.console.certportal.downloadMail.* */
export async function mailCertDownloaded(tenantId: string | null, storeName: string | null, email: string, at: Date = new Date()): Promise<void> {
  await inCertStore(tenantId, storeName, email, async c => {
    if (c.asksMobile) return
    const [{ adminMailFrom, sendAuditedMail }, { escapeHtml: esc, mailShell }, { mailFor }, { regionFormatters }] = await Promise.all([
      import('@/lib/email/shared'),
      import('@/lib/shared/mail-template'),
      import('@/lib/email/recipient'),
      import('@/lib/i18n/store-formatters'),
    ])
    const m = await mailFor('controller.console.certportal.downloadMail', { kind: 'staff', email })
    const brand = platformBrandName()
    const time = regionFormatters(m.locale, c.region).date(at, { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
    const words = { store: c.storeName, time, brand }
    await sendAuditedMail({
      from: adminMailFrom(),
      to: email,
      subject: m.t('subject', words),
      html: mailShell({
        brand: c.storeName,
        ...m.frame,
        kicker: m.t('kicker'),
        title: m.t('title'),
        preheader: m.t('preheader', words),
        content: `<p>${esc(m.t('body', words))}</p>
          <div class="danger"><strong>${esc(m.t('notYouTitle'))}</strong><br><small>${esc(m.t('notYou', words))}</small></div>`,
        footerLines: [esc(m.t('footer', { brand }))],
      }),
      text: `${m.t('body', words)}\n\n${m.t('notYouTitle')} ${m.t('notYou', words)}`,
      kind: 'admin_notification',
      templateName: 'admin_cert_downloaded',
      locale: m.locale,
      entityType: null,
      entityId: null,
    })
  })
}
