import 'server-only'
import { adminMailFrom, mailShell, sendAuditedMail } from '@/lib/email/shared'
import { ROOT_DOMAIN } from '@/lib/tenant-registry/shared'
import { ROLE_LABELS, type ControllerRole } from '@/lib/controller-auth/roles'

// Mail from the controller: sign-in codes and invitations. Sent with the flagship's mail helpers.

export const CONTROLLER_BRAND = 'Jeffi Controller'
const BRAND = CONTROLLER_BRAND

export function controllerBaseUrl(): string {
  const explicit = process.env.CONTROLLER_PUBLIC_URL?.replace(/\/+$/, '')
  if (explicit) return explicit
  return process.env.NODE_ENV === 'production' ? `https://controller.${ROOT_DOMAIN}` : `http://controller.localhost:${process.env.PORT || 3000}`
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export async function sendControllerCode(email: string, code: string, name?: string | null): Promise<void> {
  const html = mailShell({
    brand: BRAND,
    kicker: 'Controller access',
    title: 'Your controller sign-in code',
    preheader: `${code} is your controller sign-in code. It expires in 10 minutes.`,
    content: `
      <p>Hello ${esc(name || 'there')}, your code is:</p>
      <div class="code-box mono">${code}</div>
      <div class="danger"><strong>This code opens the platform controller. It expires in 10 minutes.</strong><br>
      <small>If you didn't try to sign in, ignore this email.</small></div>`,
    footerLines: [`${BRAND}: platform access`, 'This is an automated security message. Do not reply.'],
  })
  await sendAuditedMail({
    from: adminMailFrom(),
    to: email,
    subject: `${code} is your controller sign-in code`,
    html,
    text: `Your controller sign-in code:\n\n${code}\n\nIt expires in 10 minutes. Do not share it.`,
    kind: 'otp',
    templateName: 'controller_otp',
    redactBody: true,
    entityType: null,
    entityId: null,
  })
}

export async function sendControllerInvite(a: { email: string; role: ControllerRole; inviter: string | null; token: string; expiresAt: string }): Promise<void> {
  const url = `${controllerBaseUrl()}/login?invite=${encodeURIComponent(a.token)}`
  const until = new Date(a.expiresAt).toUTCString().replace(/:\d\d GMT$/, ' GMT')
  const html = mailShell({
    brand: BRAND,
    kicker: 'Invitation',
    title: 'You have been invited to the Jeffi controller',
    preheader: `Set up your controller access as ${ROLE_LABELS[a.role]}.`,
    content: `
      <p>${a.inviter ? `${esc(a.inviter)} invited you` : 'You have been invited'} to the Jeffi platform controller as <strong>${ROLE_LABELS[a.role]}</strong>.</p>
      <p>Setting up takes a few minutes: confirm your email with a code, add your name, create a passkey on this device,
      optionally add an authenticator app, save your recovery codes and accept the terms.</p>
      <p><a class="btn" href="${url}">Set up controller access</a></p>
      <p class="muted">This invitation works until ${until}. If the button doesn't work, open ${esc(url)}</p>`,
    footerLines: [`${BRAND}: platform access`, 'If you were not expecting this, ignore this email.'],
  })
  await sendAuditedMail({
    from: adminMailFrom(),
    to: a.email,
    subject: 'Your invitation to the Jeffi controller',
    html,
    text: `You have been invited to the Jeffi platform controller as ${ROLE_LABELS[a.role]}.\n\nSet up your access: ${url}\n\nThis invitation works until ${until}.`,
    kind: 'admin_notification',
    templateName: 'controller_invite',
    redactBody: true,
    entityType: null,
    entityId: null,
  })
}

/** A team manager set or removed the member's GitHub username. */
export async function sendGithubLoginNotice(a: { email: string; name?: string | null; login: string | null; by: string }): Promise<void> {
  const url = `${controllerBaseUrl()}/settings`
  const did = a.login ? `set your GitHub username to ${a.login}` : 'removed your GitHub username'
  const next = a.login
    ? 'Repository access goes to that GitHub account. If GitHub sends you an invitation, accept it.'
    : 'Repository access on GitHub is taken back until a username is set again.'
  const html = mailShell({
    brand: BRAND,
    kicker: 'Team access',
    title: 'Your GitHub username changed',
    preheader: `${a.by} ${did}.`,
    content: `
      <p>Hello ${esc(a.name || 'there')}, ${esc(a.by)} ${esc(did)}.</p>
      <p>${next}</p>
      <p>Not your account? Correct it in <a href="${url}">Settings</a> or reply to the person who changed it.</p>`,
    footerLines: [`${BRAND}: platform access`, 'This is an automated message.'],
  })
  await sendAuditedMail({
    from: adminMailFrom(),
    to: a.email,
    subject: 'Your GitHub username on the Jeffi controller changed',
    html,
    text: `${a.by} ${did}.\n\n${next}\n\nSettings: ${url}`,
    kind: 'admin_notification',
    templateName: 'controller_github_login',
    entityType: null,
    entityId: null,
  })
}

/** A terminal was signed in to fetch the member's dev credentials. */
export async function sendDevDeviceNotice(a: { email: string; name?: string | null; machine: string; ip: string | null }): Promise<void> {
  const url = `${controllerBaseUrl()}/team/dev-credentials`
  const where = `${a.machine}${a.ip ? ` (${a.ip})` : ''}`
  const html = mailShell({
    brand: BRAND,
    kicker: 'Team access',
    title: 'A terminal was signed in',
    preheader: `Dev credentials are now available on ${where}.`,
    content: `
      <p>Hello ${esc(a.name || 'there')}, you approved a terminal on ${esc(where)} to fetch development credentials.</p>
      <p>Not you? Sign it out under <a href="${url}">Dev credentials</a> and tell an administrator.</p>`,
    footerLines: [`${BRAND}: platform access`, 'This is an automated message.'],
  })
  await sendAuditedMail({
    from: adminMailFrom(),
    to: a.email,
    subject: 'A terminal was signed in to the Jeffi controller',
    html,
    text: `You approved a terminal on ${where} to fetch development credentials.\n\nNot you? Sign it out: ${url}`,
    kind: 'admin_notification',
    templateName: 'controller_dev_device',
    entityType: null,
    entityId: null,
  })
}
