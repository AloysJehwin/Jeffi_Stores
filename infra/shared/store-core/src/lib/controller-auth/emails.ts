import 'server-only'
import { getTranslator } from '@jeffi/i18n/load'
import { adminMailFrom, mailShell, sendAuditedMail } from '@/lib/email/shared'
import { mailFor } from '@/lib/email/recipient'
import { ROOT_DOMAIN } from '@/lib/tenant-registry/shared'
import { ROLE_LABELS, type ControllerRole } from '@/lib/controller-auth/roles'

// Mail from the controller: sign-in codes and invitations, in the member's language. Sent with the flagship's mail helpers.

export const CONTROLLER_BRAND = 'Jeffi Controller'
const BRAND = CONTROLLER_BRAND

export function controllerBaseUrl(): string {
  const explicit = process.env.CONTROLLER_PUBLIC_URL?.replace(/\/+$/, '')
  if (explicit) return explicit
  return process.env.NODE_ENV === 'production' ? `https://controller.${ROOT_DOMAIN}` : `http://controller.localhost:${process.env.PORT || 3000}`
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** A mail's own words (`m.t`) and the ones controller mails share. */
async function staffMail(name: string, email: string) {
  const m = await mailFor(`email.controllerStaff.${name}`, { kind: 'controller', email })
  return { m, common: await getTranslator(m.locale, 'email.controllerStaff.common') }
}

export async function sendControllerCode(email: string, code: string, name?: string | null): Promise<void> {
  const { m, common } = await staffMail('signInCode', email)
  const html = mailShell({
    brand: BRAND,
    ...m.frame,
    kicker: m.t('kicker'),
    title: m.t('title'),
    preheader: m.t('preheader', { code }),
    content: `
      <p>${name ? m.t('hello', { name: esc(name) }) : m.t('helloThere')}</p>
      <div class="code-box mono">${code}</div>
      <div class="danger"><strong>${m.t('warning')}</strong><br>
      <small>${m.t('ignore')}</small></div>`,
    footerLines: [common('platformAccess', { brand: BRAND }), common('automatedSecurity')],
  })
  await sendAuditedMail({
    from: adminMailFrom(),
    to: email,
    subject: m.t('subject', { code }),
    html,
    text: `${m.t('textIntro')}\n\n${code}\n\n${m.t('textExpiry')}`,
    kind: 'otp',
    templateName: 'controller_otp',
    locale: m.locale,
    redactBody: true,
    entityType: null,
    entityId: null,
  })
}

export async function sendControllerInvite(a: { email: string; role: ControllerRole; inviter: string | null; token: string; expiresAt: string }): Promise<void> {
  const url = `${controllerBaseUrl()}/login?invite=${encodeURIComponent(a.token)}`
  const { m, common } = await staffMail('invite', a.email)
  const roles = await getTranslator(m.locale, 'email.controllerStaff.role')
  const role = roles.has(a.role) ? roles(a.role) : ROLE_LABELS[a.role]
  const until = m.locale === 'en'
    ? new Date(a.expiresAt).toUTCString().replace(/:\d\d GMT$/, ' GMT')
    : m.f.date(a.expiresAt, { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
  const strong = (chunks: string) => `<strong>${chunks}</strong>`
  const html = mailShell({
    brand: BRAND,
    ...m.frame,
    kicker: m.t('kicker'),
    title: m.t('title'),
    preheader: m.t('preheader', { role }),
    content: `
      <p>${a.inviter ? m.t.markup('invitedBy', { inviter: esc(a.inviter), role, strong }) : m.t.markup('invited', { role, strong })}</p>
      <p>${m.t('steps')}</p>
      <p><a class="btn" href="${url}">${m.t('cta')}</a></p>
      <p class="muted">${m.t('until', { until, url: esc(url) })}</p>`,
    footerLines: [common('platformAccess', { brand: BRAND }), m.t('notExpected')],
  })
  await sendAuditedMail({
    from: adminMailFrom(),
    to: a.email,
    subject: m.t('subject'),
    html,
    text: `${m.t('textInvited', { role })}\n\n${m.t('textSetUp', { url })}\n\n${m.t('textUntil', { until })}`,
    kind: 'admin_notification',
    templateName: 'controller_invite',
    locale: m.locale,
    redactBody: true,
    entityType: null,
    entityId: null,
  })
}

/** A team manager set or removed the member's GitHub username. */
export async function sendGithubLoginNotice(a: { email: string; name?: string | null; login: string | null; by: string }): Promise<void> {
  const url = `${controllerBaseUrl()}/settings`
  const { m, common } = await staffMail('githubLogin', a.email)
  const how = a.login ? 'set' : 'removed'
  const values = { by: a.by, login: a.login ?? '' }
  const safe = { by: esc(a.by), login: esc(a.login ?? '') }
  const did = m.t(`${how}.did`, values)
  const next = m.t(`${how}.next`)
  const html = mailShell({
    brand: BRAND,
    ...m.frame,
    kicker: m.t('kicker'),
    title: m.t('title'),
    preheader: did,
    content: `
      <p>${a.name ? m.t(`${how}.hello`, { ...safe, name: esc(a.name) }) : m.t(`${how}.helloThere`, safe)}</p>
      <p>${next}</p>
      <p>${m.t.markup('notYours', { link: chunks => `<a href="${url}">${chunks}</a>` })}</p>`,
    footerLines: [common('platformAccess', { brand: BRAND }), common('automated')],
  })
  await sendAuditedMail({
    from: adminMailFrom(),
    to: a.email,
    subject: m.t('subject'),
    html,
    text: `${did}\n\n${next}\n\n${m.t('textSettings', { url })}`,
    kind: 'admin_notification',
    templateName: 'controller_github_login',
    locale: m.locale,
    entityType: null,
    entityId: null,
  })
}

/** A terminal was signed in to fetch the member's dev credentials. */
export async function sendDevDeviceNotice(a: { email: string; name?: string | null; machine: string; ip: string | null }): Promise<void> {
  const url = `${controllerBaseUrl()}/team/dev-credentials`
  const where = `${a.machine}${a.ip ? ` (${a.ip})` : ''}`
  const { m, common } = await staffMail('devDevice', a.email)
  const html = mailShell({
    brand: BRAND,
    ...m.frame,
    kicker: m.t('kicker'),
    title: m.t('title'),
    preheader: m.t('preheader', { where }),
    content: `
      <p>${a.name ? m.t('hello', { name: esc(a.name), where: esc(where) }) : m.t('helloThere', { where: esc(where) })}</p>
      <p>${m.t.markup('notYou', { link: chunks => `<a href="${url}">${chunks}</a>` })}</p>`,
    footerLines: [common('platformAccess', { brand: BRAND }), common('automated')],
  })
  await sendAuditedMail({
    from: adminMailFrom(),
    to: a.email,
    subject: m.t('subject'),
    html,
    text: `${m.t('textApproved', { where })}\n\n${m.t('textSignOut', { url })}`,
    kind: 'admin_notification',
    templateName: 'controller_dev_device',
    locale: m.locale,
    entityType: null,
    entityId: null,
  })
}
