import type { Translate } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import { hasScope } from '@/lib/auth/scopes'
import { adminMailFrom, currentAdminBaseUrlAsync, currentBrandNameAsync } from '@/lib/catalog/brand'
import { recipientLocale, writeMail, type Mail } from '@/lib/email/recipient'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { sendAuditedMail } from '@/lib/shared/mail-audit'
import { mailShell } from '@/lib/shared/mail-template'
import { NAME, one, pool, rows } from './sql'

// i18n-keys: admin.tasks.notify.*
// i18n-keys: admin.tasks.status.*
// i18n-keys: email.tasks.*
// Task notifications: the bell always, email as the person's task_preferences say (no row = the table's defaults).
// Never the actor, never someone who can't read tasks. A failure is logged and swallowed: it never fails the change.

export type TaskEvent = 'assigned' | 'mentioned' | 'comment' | 'status' | 'due_today' | 'due_tomorrow' | 'reminder'

export interface IssueRef {
  id: string
  key: string
  title: string
}

export interface TaskRecipient {
  id: string
  email: string | null
  preferred_locale: string | null
  role: string
  scopes: unknown
  email_assign: boolean
  email_mention: boolean
  email_comment: boolean
  email_status: boolean
  email_due: boolean
}

type Pref = 'email_assign' | 'email_mention' | 'email_comment' | 'email_status' | 'email_due'

const EMAIL_PREF: Record<TaskEvent, Pref | null> = {
  assigned: 'email_assign',
  mentioned: 'email_mention',
  comment: 'email_comment',
  status: 'email_status',
  due_today: 'email_due',
  due_tomorrow: 'email_due',
  // Asked for by the person themselves.
  reminder: null,
}

const BELL: Record<TaskEvent, string> = {
  assigned: 'assigned',
  mentioned: 'mentioned',
  comment: 'comment',
  status: 'status',
  due_today: 'dueToday',
  due_tomorrow: 'dueTomorrow',
  reminder: 'reminder',
}

const MAIL: Record<TaskEvent, { subject: string; title: string; intro: string }> = {
  assigned: { subject: 'assignedSubject', title: 'assignedTitle', intro: 'assignedIntro' },
  mentioned: { subject: 'mentionedSubject', title: 'mentionedTitle', intro: 'mentionedIntro' },
  comment: { subject: 'commentSubject', title: 'commentTitle', intro: 'commentIntro' },
  status: { subject: 'statusSubject', title: 'statusTitle', intro: 'statusIntro' },
  due_today: { subject: 'dueTodaySubject', title: 'dueTitle', intro: 'dueTodayIntro' },
  due_tomorrow: { subject: 'dueTomorrowSubject', title: 'dueTitle', intro: 'dueTomorrowIntro' },
  reminder: { subject: 'reminderSubject', title: 'reminderTitle', intro: 'reminderIntro' },
}

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** `@[Name](id)` mention tokens as plain `@Name`. */
export const plainText = (body: string) => body.replace(/@\[([^\]]{1,120})\]\([0-9a-f-]{36}\)/gi, '@$1')

/** Active admins with their language and email settings, only those who can read tasks. */
export async function taskRecipients(ids: string[]): Promise<TaskRecipient[]> {
  if (!ids.length) return []
  const list = await rows<TaskRecipient>(
    pool,
    `SELECT a.id, u.email, a.preferred_locale, a.role, a.scopes,
            COALESCE(p.email_assign, true) AS email_assign, COALESCE(p.email_mention, true) AS email_mention,
            COALESCE(p.email_comment, true) AS email_comment, COALESCE(p.email_status, false) AS email_status,
            COALESCE(p.email_due, true) AS email_due
       FROM admins a JOIN users u ON u.id = a.user_id LEFT JOIN task_preferences p ON p.admin_id = a.id
      WHERE a.id = ANY($1::uuid[]) AND a.is_active = true`,
    [ids]
  )
  return list.filter(r => hasScope(r.role, Array.isArray(r.scopes) ? (r.scopes as string[]) : [], 'tasks:read'))
}

export async function adminName(id: string | null | undefined): Promise<string | null> {
  if (!id) return null
  return (await one<{ name: string | null }>(pool, `SELECT ${NAME('u')} AS name FROM admins a JOIN users u ON u.id = a.user_id WHERE a.id = $1`, [id]))?.name ?? null
}

/** The admin panel's origin (admin hosts serve pages at the root). */
export async function adminOrigin(): Promise<string> {
  return (await currentAdminBaseUrlAsync()).replace(/\/admin\/?$/, '').replace(/\/$/, '')
}

/** A status as the reader names it: its own name, else the built-in key in their language. */
export const statusLabel = (ui: Translate, s: { key: string | null; name: string | null } | null | undefined) =>
  s ? s.name || ui(`status.${s.key ?? 'none'}`) : ui('status.none')

function issueMail(m: Mail, brand: string, title: string, intro: string, issue: IssueRef, url: string, body: string | null): string {
  return mailShell({
    ...m.frame,
    brand,
    kicker: m.t('kicker'),
    title,
    content: `
            <p>${esc(intro)}</p>
            <div class="card">
              <p style="margin: 0;"><a href="${url}" style="color:#2563eb;font-weight:bold;">${esc(issue.key)}</a> ${esc(issue.title)}</p>
              ${body ? `<p style="margin: 12px 0 0 0; white-space: pre-wrap;">${esc(body)}</p>` : ''}
            </div>
            <div class="cta"><a href="${url}" class="button" style="color:#ffffff;">${esc(m.t('openIssue'))}</a></div>
            <p style="font-size: 12px; color: #666666;">${esc(m.t('prefsHint'))}</p>`,
    footerLines: [m.t('automated')],
  })
}

export interface NotifyOptions {
  actorId?: string | null
  /** A comment or reminder note shown under the issue. */
  body?: string | null
  status?: { key: string | null; name: string | null } | null
}

/** One event to each recipient: a bell row in their language, and an email unless their settings turn it off. */
export async function notifyTask(event: TaskEvent, issue: IssueRef, recipientIds: (string | null | undefined)[], opts: NotifyOptions = {}): Promise<void> {
  try {
    const ids = [...new Set(recipientIds.filter((v): v is string => !!v))].filter(id => id !== opts.actorId)
    if (!ids.length) return
    const people = await taskRecipients(ids)
    if (!people.length) return
    const [actorName, brand, origin] = await Promise.all([adminName(opts.actorId), currentBrandNameAsync(), adminOrigin()])
    const url = `${origin}/tasks/${encodeURIComponent(issue.key)}`
    const body = opts.body ? plainText(opts.body).slice(0, 1000) : null
    for (const r of people) {
      try {
        const lang = await recipientLocale({ kind: 'staff', email: r.email, preferred: r.preferred_locale })
        const ui = await getTranslator(lang.locale, 'admin.tasks')
        const vars = { actor: actorName || ui('notify.someone'), key: issue.key, title: issue.title, status: opts.status ? statusLabel(ui, opts.status) : '' }
        await createAdminNotification({
          type: `task_${event}`,
          category: 'team',
          title: ui(`notify.${BELL[event]}`, vars),
          message: (body || issue.title).slice(0, 300),
          link: `/admin/tasks/${issue.key}`,
          entityType: 'task',
          entityId: issue.id,
          scope: 'tasks:read',
          recipientAdminId: r.id,
        })
        const pref = EMAIL_PREF[event]
        if (!r.email || (pref && !r[pref])) continue
        const m = await writeMail('email.tasks', lang)
        const words = MAIL[event]
        await sendAuditedMail({
          from: adminMailFrom(),
          to: r.email,
          subject: m.t(words.subject, vars),
          html: issueMail(m, brand, m.t(words.title), m.t(words.intro, vars), issue, url, body),
          kind: 'admin_notification',
          templateName: `task_${event}`,
          entityType: 'task',
          entityId: issue.id,
          locale: m.locale,
        })
      } catch (err) {
        console.error('[tasks notify]', err)
      }
    }
  } catch (err) {
    console.error('[tasks notify]', err)
  }
}
