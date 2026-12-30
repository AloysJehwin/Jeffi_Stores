import crypto from 'crypto'
import {
  AddUserToGroupCommand,
  CreateLoginProfileCommand,
  CreateUserCommand,
  DeactivateMFADeviceCommand,
  DeleteAccessKeyCommand,
  DeleteLoginProfileCommand,
  DeleteUserCommand,
  GetUserCommand,
  IAMClient,
  ListAccessKeysCommand,
  ListGroupsForUserCommand,
  ListMFADevicesCommand,
  ListUserTagsCommand,
  RemoveUserFromGroupCommand,
} from '@aws-sdk/client-iam'
import { fromTokenFile } from '@aws-sdk/credential-providers'
import { adminMailFrom, mailShell, sendAuditedMail } from '@/lib/email/shared'
import { mailFor } from '@/lib/email/recipient'
import { getTranslator } from '@jeffi/i18n/load'
import { ConnectorNotConfigured, liveCallsAllowed, listEnv, missingEnv, type Connector, type ConnectorStatus, type GrantMember } from './types'

// AWS: an IAM user per member under /jeffi/team/, with the required permissions boundary, added to allowlisted groups
// only. The first console password goes straight to the member by email (SES) with a reset at first sign-in; it is
// never shown or stored. No access keys are made. The connector's own credential may only manage users on that path:
// role TEAM_AWS_ROLE_ARN, assumed with the controller pod's web identity token (infra/deploy/aws/team-access), or static keys.

export const AWS_TEAM_PATH = '/jeffi/team/'
const TAG_MEMBER = 'jeffi:controller-user'
const REQUIRED = ['TEAM_AWS_PERMISSIONS_BOUNDARY_ARN', 'TEAM_AWS_CONSOLE_URL']
const KEYS = ['TEAM_AWS_ACCESS_KEY_ID', 'TEAM_AWS_SECRET_ACCESS_KEY']
const role = () => process.env.TEAM_AWS_ROLE_ARN?.trim() || ''
const tokenFile = () => process.env.TEAM_AWS_WEB_IDENTITY_TOKEN_FILE?.trim() || process.env.AWS_WEB_IDENTITY_TOKEN_FILE?.trim() || ''

/** Settings still missing; the credential is the role or both static keys. */
export function awsMissing(): string[] {
  const missing = missingEnv(...REQUIRED)
  if (!role() && missingEnv(...KEYS).length) missing.unshift('TEAM_AWS_ROLE_ARN')
  return missing
}

/** Allowlisted groups; anything that looks admin-level is dropped even if listed. */
export function awsGroups(): string[] {
  return listEnv('TEAM_AWS_GROUPS', 'jeffi-developers,jeffi-readonly,jeffi-ops').filter(g => /^[\w+=,.@-]{1,128}$/.test(g) && !/admin|root|owner|billing/i.test(g))
}

/** IAM user name for a member: their email when IAM accepts it, else a stable fallback. */
export function awsUserName(m: GrantMember): string {
  const e = m.email.toLowerCase()
  return /^[\w+=,.@-]{1,64}$/.test(e) ? e : `jeffi-team-${m.id.slice(0, 8)}`
}

/** The connector's own credential (role via web identity, or static keys); also reads CloudTrail for the activity feed. */
export function teamAwsCredentials(): () => Promise<{ accessKeyId: string; secretAccessKey: string; sessionToken?: string }> {
  if (awsMissing().length) throw new ConnectorNotConfigured('aws')
  if (!liveCallsAllowed()) throw new Error('Live AWS calls are off outside production (set TEAM_ACCESS_LIVE=1 to allow).')
  if (role()) {
    if (!tokenFile()) throw new Error('No web identity token to assume TEAM_AWS_ROLE_ARN with: the AWS connector acts from the controller pod.')
    return fromTokenFile({ roleArn: role(), webIdentityTokenFile: tokenFile(), roleSessionName: 'jeffi-team-access' })
  }
  const keys = { accessKeyId: process.env.TEAM_AWS_ACCESS_KEY_ID!, secretAccessKey: process.env.TEAM_AWS_SECRET_ACCESS_KEY! }
  return async () => keys
}

function client(): IAMClient {
  return new IAMClient({ region: 'us-east-1', credentials: teamAwsCredentials() })
}

const errName = (err: unknown) => (err as { name?: string })?.name || ''
const notFound = (err: unknown) => errName(err) === 'NoSuchEntityException' || errName(err) === 'NoSuchEntity'
// A path-scoped policy can't read a user that doesn't exist (or lives off the path): IAM answers AccessDenied.
const denied = (err: unknown) => errName(err) === 'AccessDenied' || errName(err) === 'AccessDeniedException'

async function ignoreMissing<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p
  } catch (err) {
    if (notFound(err)) return null
    throw err
  }
}

/** Upper, lower, digit and symbol, 20 characters: meets any reasonable account password policy. */
export function consolePassword(): string {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%^&*()-_=+']
  const all = sets.join('')
  const chars = sets.map(s => s[crypto.randomInt(s.length)])
  while (chars.length < 20) chars.push(all[crypto.randomInt(all.length)])
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

/** The user must be one this connector made for this member: on the team path and tagged with their id. */
async function ownUser(iam: IAMClient, userName: string, m: GrantMember): Promise<boolean | null> {
  const u = await ignoreMissing(iam.send(new GetUserCommand({ UserName: userName }))).catch(err => {
    if (denied(err)) return null
    throw err
  })
  if (!u?.User) return null
  if (u.User.Path !== AWS_TEAM_PATH) throw new Error(`IAM user ${userName} exists outside ${AWS_TEAM_PATH}; not touching it.`)
  const tags = await iam.send(new ListUserTagsCommand({ UserName: userName }))
  if (!tags.Tags?.some(t => t.Key === TAG_MEMBER && t.Value === m.id)) throw new Error(`IAM user ${userName} belongs to someone else; not touching it.`)
  return true
}

async function emailPassword(m: GrantMember, userName: string, password: string): Promise<void> {
  const url = process.env.TEAM_AWS_CONSOLE_URL!
  const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
  const mail = await mailFor('email.controllerStaff.aws', { kind: 'controller', email: m.email })
  const common = await getTranslator(mail.locale, 'email.controllerStaff.common')
  await sendAuditedMail({
    from: adminMailFrom(),
    to: m.email,
    subject: mail.t('subject'),
    html: mailShell({
      brand: 'Jeffi Controller',
      ...mail.frame,
      kicker: mail.t('kicker'),
      title: mail.t('title'),
      preheader: mail.t('preheader'),
      content: `<p>${m.name ? mail.t('hello', { name: esc(m.name) }) : mail.t('helloThere')}</p>
        <p>${mail.t.markup('signInUrl', { url: esc(url), link: chunks => `<a href="${esc(url)}">${chunks}</a>` })}<br>${mail.t.markup('userName', { userName: esc(userName), strong: chunks => `<strong>${chunks}</strong>` })}<br>
        ${mail.t.markup('password', { password: esc(password), code: chunks => `<span class="mono">${chunks}</span>` })}</p>
        <div class="danger"><strong>${mail.t('changeAtFirst')}</strong><br>
        <small>${mail.t('mfa')}</small></div>`,
      footerLines: [mail.t('footer'), common('automatedSecurity')],
    }),
    text: `${mail.t('textReady')}\n\n${mail.t('textSignInUrl', { url })}\n${mail.t('textUserName', { userName })}\n${mail.t('textPassword', { password })}\n\n${mail.t('changeAtFirst')}`,
    kind: 'admin_notification',
    templateName: 'controller_aws_access',
    locale: mail.locale,
    // The password must never land in the mail log.
    redactBody: true,
    entityType: null,
    entityId: null,
  })
}

export const awsConnector: Connector = {
  id: 'aws',
  label: 'AWS',
  status(): ConnectorStatus {
    const missing = awsMissing()
    return {
      id: 'aws',
      label: 'AWS',
      configured: missing.length === 0,
      missing,
      targets: awsGroups().map(g => ({ id: g, label: g })),
      grants: `An IAM user under ${AWS_TEAM_PATH} with the permissions boundary, in the chosen group. The first password is emailed to the member; no access keys.`,
      notes: [
        role()
          ? 'Assumes TEAM_AWS_ROLE_ARN with the controller pod’s web identity token (no access keys), so it acts only from the pod.'
          : 'Uses static access keys; TEAM_AWS_ROLE_ARN (no keys) is preferred.',
      ],
      setup: [
        'Create the boundary policy jeffi-team-boundary (the most any team user may ever do).',
        `Create the role "jeffi-team-access", trusted only by the controller's service account through oidc.jeffistores.in, whose policy allows only iam:CreateUser/DeleteUser/GetUser/TagUser/ListUserTags/CreateLoginProfile/DeleteLoginProfile/ListGroupsForUser/ListMFADevices/DeactivateMFADevice/ListAccessKeys/DeleteAccessKey on arn:aws:iam::<account>:user${AWS_TEAM_PATH}*, iam:AddUserToGroup/RemoveUserFromGroup on the allowlisted groups, and requires iam:PermissionsBoundary = the boundary ARN on CreateUser.`,
        'Create the groups (jeffi-developers, jeffi-readonly, jeffi-ops) with their policies; never an admin group. infra/deploy/aws/team-access/apply.sh does these three steps.',
        'Put TEAM_AWS_ROLE_ARN, TEAM_AWS_PERMISSIONS_BOUNDARY_ARN and TEAM_AWS_CONSOLE_URL (https://<account or alias>.signin.aws.amazon.com/console) in the controller secrets; optionally TEAM_AWS_GROUPS.',
      ],
    }
  },

  async grant(m, group) {
    if (!awsGroups().includes(group)) throw new Error(`${group} is not an allowlisted AWS group.`)
    const iam = client()
    const userName = awsUserName(m)
    const exists = await ownUser(iam, userName, m)
    if (!exists) {
      await iam
        .send(
          new CreateUserCommand({
            UserName: userName,
            Path: AWS_TEAM_PATH,
            PermissionsBoundary: process.env.TEAM_AWS_PERMISSIONS_BOUNDARY_ARN,
            Tags: [
              { Key: TAG_MEMBER, Value: m.id },
              { Key: 'jeffi:managed-by', Value: 'controller' },
            ],
          })
        )
        .catch(err => {
          if (errName(err) === 'EntityAlreadyExists' || errName(err) === 'EntityAlreadyExistsException') throw new Error(`IAM user ${userName} already exists outside ${AWS_TEAM_PATH}; not touching it.`)
          throw err
        })
      const password = consolePassword()
      await iam.send(new CreateLoginProfileCommand({ UserName: userName, Password: password, PasswordResetRequired: true }))
      await emailPassword(m, userName, password)
    }
    await iam.send(new AddUserToGroupCommand({ GroupName: group, UserName: userName }))
    return { userName, path: AWS_TEAM_PATH, created: !exists }
  },

  async revoke(m, group, ref) {
    const iam = client()
    const userName = typeof ref.userName === 'string' && ref.userName ? ref.userName : awsUserName(m)
    if (!(await ownUser(iam, userName, m))) return
    await ignoreMissing(iam.send(new RemoveUserFromGroupCommand({ GroupName: group, UserName: userName })))
    const left = await iam.send(new ListGroupsForUserCommand({ UserName: userName }))
    if (left.Groups?.length) return
    // No group left: the user goes entirely (console password, MFA devices, any keys someone added by hand).
    await ignoreMissing(iam.send(new DeleteLoginProfileCommand({ UserName: userName })))
    const mfa = await iam.send(new ListMFADevicesCommand({ UserName: userName }))
    for (const d of mfa.MFADevices || []) await ignoreMissing(iam.send(new DeactivateMFADeviceCommand({ UserName: userName, SerialNumber: d.SerialNumber })))
    const keys = await iam.send(new ListAccessKeysCommand({ UserName: userName }))
    for (const k of keys.AccessKeyMetadata || []) await ignoreMissing(iam.send(new DeleteAccessKeyCommand({ UserName: userName, AccessKeyId: k.AccessKeyId })))
    await ignoreMissing(iam.send(new DeleteUserCommand({ UserName: userName })))
  },
}
