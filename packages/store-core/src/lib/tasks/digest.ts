import { adminMailFrom, currentBrandNameAsync } from '@/lib/catalog/brand'
import { recipientLocale, writeMail, type Mail } from '@/lib/email/recipient'
import { sendAuditedMail } from '@/lib/shared/mail-audit'
import { mailShell } from '@/lib/shared/mail-template'
import { adminOrigin, esc, plainText, taskRecipients } from './notify'
import { NAME, OPEN, PRIORITY_ORDER, STORE_TODAY, STORE_TZ, cardsSql, one, pool, rows, toCard } from './sql'
import type { IssueCard } from './types'

// The daily digest email, sent in the hour each admin picked (IST): overdue, due today, open assigned and the
// mentions since the last one. Nothing to say, nothing sent.

const LIST = 8

interface Mention {
  key: string
  title: string
  actor: string | null
  body: string
}

interface DigestData {
  open: number
  overdue: IssueCard[]
  overdueCount: number
  today: IssueCard[]
  todayCount: number
  assigned: IssueCard[]
  mentions: Mention[]
}

async function collect(adminId: string, since: Date): Promise<DigestData> {
  const mine = `t.assigned_to = $1 AND ${OPEN}`
  const [counts, overdue, today, assigned, mentions] = await Promise.all([
    one<{ open: number; overdue: number; today: number }>(
      pool,
      `SELECT count(*)::int AS open, count(*) FILTER (WHERE t.due_date < ${STORE_TODAY})::int AS overdue, count(*) FILTER (WHERE t.due_date = ${STORE_TODAY})::int AS today
         FROM tasks t WHERE ${mine}`,
      [adminId]
    ),
    rows(pool, cardsSql(`${mine} AND t.due_date < ${STORE_TODAY}`, 't.due_date, t.rank', LIST), [adminId]),
    rows(pool, cardsSql(`${mine} AND t.due_date = ${STORE_TODAY}`, `${PRIORITY_ORDER}, t.rank`, LIST), [adminId]),
    rows(pool, cardsSql(`${mine} AND (t.due_date IS NULL OR t.due_date > ${STORE_TODAY})`, `${PRIORITY_ORDER}, t.due_date NULLS LAST, t.rank`, LIST), [adminId]),
    rows(
      pool,
      `SELECT p.key || '-' || t.number AS key, t.title, ${NAME('u')} AS actor, c.body
         FROM task_comments c JOIN tasks t ON t.id = c.task_id JOIN task_projects p ON p.id = t.project_id
         LEFT JOIN admins a ON a.id = c.author_id LEFT JOIN users u ON u.id = a.user_id
        WHERE $1 = ANY(c.mentions) AND c.deleted_at IS NULL AND c.created_at > $2 AND c.author_id IS DISTINCT FROM $1
        ORDER BY c.created_at DESC LIMIT ${LIST}`,
      [adminId, since]
    ),
  ])
  return {
    open: counts?.open ?? 0,
    overdue: overdue.map(toCard),
    overdueCount: counts?.overdue ?? 0,
    today: today.map(toCard),
    todayCount: counts?.today ?? 0,
    assigned: assigned.map(toCard),
    mentions: mentions.map(m => ({ key: m.key, title: m.title, actor: m.actor, body: m.body })),
  }
}

function digestHtml(m: Mail, brand: string, origin: string, d: DigestData): string {
  const link = (key: string) => `${origin}/tasks/${encodeURIComponent(key)}`
  const issueRow = (c: IssueCard) =>
    `<div class="info-row"><a href="${link(c.key)}" style="color:#2563eb;font-weight:bold;">${esc(c.key)}</a> ${esc(c.title)}${c.dueDate ? ` <span style="color:#666666;">· ${esc(m.t('due', { date: m.f.date(c.dueDate) }))}</span>` : ''}</div>`
  const section = (title: string, items: string[], total: number) =>
    items.length
      ? `<h3 style="margin: 20px 0 8px 0;">${esc(title)}</h3><div class="card">${items.join('\n')}${total > items.length ? `<p style="margin: 8px 0 0 0; color:#666666;">${esc(m.t('digestMore', { count: total - items.length }))}</p>` : ''}</div>`
      : ''
  const mentionRow = (x: Mention) =>
    `<div class="info-row"><a href="${link(x.key)}" style="color:#2563eb;font-weight:bold;">${esc(x.key)}</a> ${esc(m.t('mentionLine', { actor: x.actor ?? '', title: x.title }))}<p style="margin: 4px 0 0 0; color:#444444; white-space: pre-wrap;">${esc(plainText(x.body).slice(0, 280))}</p></div>`
  const restCount = d.open - d.overdueCount - d.todayCount
  return mailShell({
    ...m.frame,
    brand,
    kicker: m.t('kicker'),
    title: m.t('digestTitle'),
    content: `
            <p>${esc(m.t('digestIntro', { open: d.open, overdue: d.overdueCount }))}</p>
            ${section(m.t('digestOverdue'), d.overdue.map(issueRow), d.overdueCount)}
            ${section(m.t('digestDueToday'), d.today.map(issueRow), d.todayCount)}
            ${section(m.t('digestAssigned'), d.assigned.map(issueRow), restCount)}
            ${section(m.t('digestMentions'), d.mentions.map(mentionRow), d.mentions.length)}
            <div class="cta"><a href="${origin}/tasks" class="button" style="color:#ffffff;">${esc(m.t('openTasks'))}</a></div>
            <p style="font-size: 12px; color: #666666;">${esc(m.t('prefsHint'))}</p>`,
    footerLines: [m.t('automated')],
  })
}

/** Claims this hour's digests (stamped first, so a rerun in the hour sends none) and sends the ones with news. */
export async function runTaskDigest(): Promise<{ claimed: number; sent: number }> {
  const claimed = await rows<{ id: string; since: Date }>(
    pool,
    `WITH cand AS (
       SELECT a.id,
              GREATEST(COALESCE(((p.digest_sent_on::timestamp + make_interval(hours => p.digest_hour)) AT TIME ZONE ${STORE_TZ}), now() - interval '1 day'),
                       now() - interval '7 days') AS since
         FROM admins a LEFT JOIN task_preferences p ON p.admin_id = a.id
        WHERE a.is_active = true AND COALESCE(p.digest, true)
          AND COALESCE(p.digest_hour, 9) = extract(hour FROM now() AT TIME ZONE ${STORE_TZ})::int
          AND (p.digest_sent_on IS NULL OR p.digest_sent_on < ${STORE_TODAY})
     ), claimed AS (
       INSERT INTO task_preferences (admin_id, digest_sent_on) SELECT id, ${STORE_TODAY} FROM cand
       ON CONFLICT (admin_id) DO UPDATE SET digest_sent_on = EXCLUDED.digest_sent_on
        WHERE task_preferences.digest_sent_on IS DISTINCT FROM EXCLUDED.digest_sent_on
       RETURNING admin_id
     )
     SELECT c.id, c.since FROM cand c JOIN claimed ON claimed.admin_id = c.id`
  )
  if (!claimed.length) return { claimed: 0, sent: 0 }
  const people = await taskRecipients(claimed.map(c => c.id))
  if (!people.length) return { claimed: claimed.length, sent: 0 }
  const [brand, origin] = await Promise.all([currentBrandNameAsync(), adminOrigin()])
  let sent = 0
  for (const r of people) {
    try {
      if (!r.email) continue
      const since = claimed.find(c => c.id === r.id)!.since
      const d = await collect(r.id, new Date(since))
      if (!d.open && !d.mentions.length) continue
      const m = await writeMail('email.tasks', await recipientLocale({ kind: 'staff', email: r.email, preferred: r.preferred_locale }))
      await sendAuditedMail({
        from: adminMailFrom(),
        to: r.email,
        subject: m.t('digestSubject', { open: d.open, overdue: d.overdueCount }),
        html: digestHtml(m, brand, origin, d),
        kind: 'admin_notification',
        templateName: 'task_digest',
        entityType: 'admin',
        entityId: r.id,
        locale: m.locale,
      })
      sent++
    } catch (err) {
      console.error('[tasks digest]', err)
    }
  }
  return { claimed: claimed.length, sent }
}
