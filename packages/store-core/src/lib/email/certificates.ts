import 'server-only'
import { sendAuditedMail, mailShell, storeName, adminMailFrom, currentAdminBaseUrl, storeAddressLine, storeContactLine } from './shared'
import { mailFor } from './recipient'

// Admin certs are delivered ONLY via the certificate portal (#487): the .p12/password are never
// attached to mail. This keeps the old call signature (callers still pass the blob) but ignores it
// and always sends the no-attachment portal invite. The _blob params are intentionally unused.
export async function sendAdminCertificateEmail(
  email: string,
  displayName: string,
  _p12Buffer: Buffer,
  _p12Password: string,
  _serialNumber: string,
  _expiresAt: string,
  role: string,
  tenant?: { slug: string; storeName: string }
) {
  return sendCertInviteEmail(email, displayName, role, tenant)
}

// Portal-era delivery: an INVITATION with no attachment and no password. The recipient signs in at
// certificate.jeffistores.in with this same Google (Gmail) account and downloads the cert once.
export async function sendCertInviteEmail(
  email: string,
  displayName: string,
  role: string,
  tenant?: { slug: string; storeName: string },
  opts?: { controller?: boolean }
) {
  const { certPortalUrl } = await import('@/lib/tenancy/cert-delivery')
  const portalUrl = certPortalUrl()
  const from = tenant
    ? `"Jeffi Commerce" <${process.env.ECOM_FROM_EMAIL || 'ecommerce@jeffistores.in'}>`
    : adminMailFrom()
  const platformDomain = process.env.PLATFORM_DOMAIN || 'jeffistores.in'
  const controller = !!opts?.controller && !tenant
  const headerName = controller ? 'Jeffi Controller' : tenant ? tenant.storeName : storeName()
  // A tenant invite goes to the store's owner, from provisioning.
  const m = await mailFor('email', { kind: controller ? 'controller' : tenant ? 'owner' : 'staff', email })
  const { t } = m
  // The role's name, never its stored key.
  // i18n-keys: email.certificate.roles.*
  const roleKey = ({ super_admin: 'superAdmin', admin: 'admin', moderator: 'moderator' } as Record<string, string>)[role]
  const roleWord = roleKey ? t(`certificate.roles.${roleKey}`) : role
  const subject = controller ? t('certificate.subjectController') : t('certificate.subject', { store: headerName })
  const esc = (s: string) => String(s).replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c] as string)
  const strong = (chunks: string) => `<strong>${chunks}</strong>`
  const intro = controller ? t('certificate.introController', { domain: platformDomain }) : t('certificate.intro')
  const html = mailShell({
    brand: headerName,
    ...m.frame,
    kicker: t(`certificate.${controller ? 'kickerController' : 'kicker'}`),
    title: controller ? t('certificate.titleController') : t('certificate.title', { role: roleWord, store: headerName }),
    content: `
      <p>${intro}</p>

      <div class="cta">
        <a href="${portalUrl}" class="button">${t('certificate.open')}</a>
      </div>

      <div class="info">
        <strong>${t('certificate.how')}</strong>
        <ol style="margin: 8px 0 0 0; padding-left: 20px;">
          <li>${t.markup('certificate.step1', { email: esc(email), strong })}</li>
          <li>${t('certificate.step2')}</li>
          <li>${t.markup('certificate.step3', { code: chunks => `<code>${chunks}</code>` })}</li>
        </ol>
      </div>

      <p class="muted">${t.markup('certificate.fallback', { url: portalUrl, link: chunks => `<a href="${portalUrl}" style="color:#2563eb;">${chunks}</a>` })}</p>
    `,
    footerLines: tenant
      ? []
      : controller
        ? [
            'SANJAY GANTHI CHOWK, STATION ROAD<br>RAIPUR, CHHATTISGARH-490092',
            t('certificate.footerContact', { email: process.env.ADMIN_EMAIL || `admin@${platformDomain}` }),
          ]
        : [await storeAddressLine(), await storeContactLine()],
  })
  try {
    const info = await sendAuditedMail({
      from,
      to: email,
      subject,
      html,
      attachments: [],
      kind: 'admin_notification',
      templateName: 'admin_cert_invite',
      locale: m.locale,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}
