import 'server-only'
import { TIME_ZONE, zonedHour } from '@jeffi/i18n'
import { adminMailFrom, platformBrandName } from '@/lib/catalog/brand'
import { controllerBaseUrl } from '@/lib/controller-auth/emails'
import { mailFor } from '@/lib/email/recipient'
import { istToday } from '@/lib/overview/period'
import { sendAuditedMail } from '@/lib/shared/mail-audit'
import { escapeHtml, factsTable, mailShell } from '@/lib/shared/mail-template'
import { controlPlanePool } from '@/lib/tenant-registry'
import { KEEP_HOUR } from './days'
import { totalOf, WAYS, type NewStoresView, type Numbers } from './model'
import type { NewStoreSettings } from './settings'
import { broughtWords, costWords, goalWords, type T } from './words'
import { newStoresView } from './view'

// The evening mail to our own team: today's kept row and where the goal stands. Off until somebody switches it on
// (settings.ts); one mail a day, and no names of shops or people in it.

export async function eveningMail(today: Numbers, all: Pick<NewStoresView, 'goal' | 'state' | 'numbers'>, day: string, email: string) {
  const m = await mailFor('controller.marketing.newStores', { kind: 'controller', email })
  const t = m.t as T
  const date = (d: string) => m.f.date(new Date(`${d}T12:00:00Z`), { day: 'numeric', month: 'long' })
  const url = `${controllerBaseUrl()}/marketing/new-stores`
  // i18n-keys: controller.marketing.newStores.ways.*
  const rows = WAYS.flatMap((w): [string, string][] => {
    const words = broughtWords(t, w, today[w])
    const cost = today[w].cost
    return words.length || cost.paise || cost.gaps.length ? [[t(`ways.${w}`), [...words, t('mail.cost', { cost: costWords(t, cost) })].join(', ')]] : []
  })
  const total = totalOf(all.numbers)
  const since: [string, string][] = [[t('spans.all'), [...broughtWords(t, null, total), t('mail.cost', { cost: costWords(t, total.cost) })].join(', ')]]
  const lead = all.goal && all.state ? `${t('goal.count', { count: all.state.stores, planned: all.goal.planned })} ${goalWords(t, all.state, date)}` : t('goal.none')
  const title = t('mail.title', { day: date(day) })
  const table = (r: [string, string][]) => factsTable(r.map(([a, b]) => [escapeHtml(a), escapeHtml(b)]))
  return {
    subject: all.goal && all.state ? t('mail.subject', { day: date(day), count: all.state.stores, planned: all.goal.planned }) : title,
    html: mailShell({
      brand: platformBrandName(), ...m.frame, kicker: t('title'), title, preheader: lead,
      content: `<p>${escapeHtml(lead)}</p>${rows.length ? table(rows) : `<p>${escapeHtml(t('mail.quiet'))}</p>`}${table(since)}<div class="cta"><a href="${escapeHtml(url)}" class="button" style="color:#ffffff;">${escapeHtml(t('mail.open'))}</a></div>`,
      footerLines: [escapeHtml(t('mail.footer'))],
    }),
    text: [title, '', lead, '', ...(rows.length ? rows : [[t('mail.quiet'), '']]).map(r => r.filter(Boolean).join(': ')), '', ...since.map(r => r.join(': ')), '', url].join('\n'),
    locale: m.locale,
  }
}

/** Sends today's report once, to the members it was switched on for. */
export async function sendEvening(settings: Pick<NewStoreSettings, 'mail'>, now = new Date()): Promise<{ sent: number; failed: number }> {
  const out = { sent: 0, failed: 0 }
  if (!settings.mail.on || !settings.mail.to.length || zonedHour(TIME_ZONE, now) < KEEP_HOUR) return out
  const db = controlPlanePool()
  const day = istToday(now)
  const to = (await db.query(`SELECT email FROM controller_users WHERE id = ANY($1::uuid[]) AND status = 'active'`, [settings.mail.to])).rows.map((r: { email: string }) => r.email)
  if (!to.length) return out
  // The claim: a second run at the same time gets no row.
  const row = (await db.query(`UPDATE new_store_days SET sent_at = now() WHERE day = $1::date AND sent_at IS NULL RETURNING numbers`, [day])).rows[0]
  if (!row) return out
  try {
    const all = await newStoresView('all', false, now)
    for (const email of to) {
      try {
        const { locale, ...mail } = await eveningMail(row.numbers, all, day, email)
        await sendAuditedMail({ kind: 'new_stores', from: adminMailFrom(), to: email, ...mail, locale })
        out.sent++
      } catch (e) {
        out.failed++
        console.error('[new-stores] evening mail failed:', (e as Error)?.message)
      }
    }
  } finally {
    // Nobody got it: the next hourly run tries again.
    if (!out.sent) await db.query(`UPDATE new_store_days SET sent_at = NULL WHERE day = $1::date`, [day])
  }
  return out
}
