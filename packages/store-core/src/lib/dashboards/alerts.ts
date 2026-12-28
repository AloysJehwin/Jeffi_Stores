import { formatDate } from '@jeffi/i18n'
import { storedAdminScopes } from '@/lib/auth/stored-scopes'
import { createAdminNotification, type AdminNotificationCategory } from '@/lib/shared/admin-notify'
import { query, queryMany } from '@/lib/shared/db'
import { istToday } from '@/lib/overview/period'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'
import { CATALOG, adds as addsUp } from './catalog'
import { formatValue } from './format'
import { checkLayout, isCardLink } from './layout'
import { runWidgetQuery } from './run'
import { shape } from './shape'
import type { AlertRule, AreaLayout, Format, WidgetConfig } from './types'
import { buildQuery } from './widget-query'

// Messages in the panel when a card's number crosses a rule marked to tell (notify): checked by the card-alerts cron
// for the cards in someone's own layouts, boards and dashboards, asked as that person, once per crossing.

/** Cards checked per run, the longest unchecked first, and the time a run may take: the job runs every 15 minutes. */
const MAX_CARDS = 300
const BUDGET_MS = 10 * 60_000

/** A card of the kinds that have one number to hold against a rule. */
const ONE_NUMBER = new Set(['tile', 'number', 'progress', 'gauge'])

interface Holder {
  adminId: string
  /** Where the card is: a section's key or a dashboard's id. */
  where: string
  layout: unknown
  /** The page the card is on. */
  link: string
}

export interface Watched {
  adminId: string
  key: string
  cfg: WidgetConfig
  rule: AlertRule
  link: string
}

/** Every rule to tell someone about, with its card. */
export function watchedCards(holders: Holder[]): Watched[] {
  const out: Watched[] = []
  for (const h of holders) {
    const layout: AreaLayout | null = checkLayout(h.layout)
    if (!layout) continue
    const link = isCardLink(layout.page) ? layout.page : h.link
    for (const cfg of layout.widgets) {
      if (cfg.builtin || !cfg.series?.length || !ONE_NUMBER.has(cfg.type)) continue
      cfg.alerts?.forEach((rule, i) => {
        if (rule.notify) out.push({ adminId: h.adminId, key: `${h.where}:${cfg.id}:${i}`.slice(0, 200), cfg, rule, link })
      })
    }
  }
  return out
}

export const crosses = (rule: AlertRule, v: number | null | undefined) => v != null && (rule.op === 'lt' ? v < rule.value : v > rule.value)

const CATEGORY: Record<string, AdminNotificationCategory> = { stock: 'inventory', purchasing: 'inventory', products: 'inventory', returns: 'returns', payments: 'finance', profit: 'finance', revenue: 'finance', cod: 'finance', marketing: 'marketing', ads: 'marketing', traffic: 'marketing' }

export interface AlertWords {
  /** The card's name when it has none of its own. */
  name: (cfg: WidgetConfig) => string
  title: (op: AlertRule['op'], name: string, limit: string) => string
  message: (value: string, from: string, to: string) => string
}

/** Checks every watched card once; returns how many were checked and how many messages went out. */
export async function checkCardAlerts(words: AlertWords): Promise<{ checked: number; sent: number }> {
  const [own, boards] = await Promise.all([
    queryMany<{ admin_id: string; area_key: string; layout: unknown }>(
      `SELECT l.admin_id, l.area_key, l.layout FROM admin_widget_layouts l JOIN admins a ON a.id = l.admin_id AND a.is_active IS NOT FALSE
       WHERE l.admin_id IS NOT NULL AND l.layout::text LIKE '%"notify"%'`
    ),
    queryMany<{ id: string; owner_id: string; area_key: string | null; layout: unknown }>(
      `SELECT d.id, d.owner_id, d.area_key, d.layout FROM analytics_dashboards d JOIN admins a ON a.id = d.owner_id AND a.is_active IS NOT FALSE
       WHERE d.layout::text LIKE '%"notify"%'`
    ),
  ])
  const watched = watchedCards([
    ...own.map((r) => ({ adminId: r.admin_id, where: r.area_key, layout: r.layout, link: '/admin' })),
    ...boards.map((r) => ({ adminId: r.owner_id, where: r.id, layout: r.layout, link: r.area_key ? '/admin' : '/admin/analytics' })),
  ])
  if (!watched.length) return { checked: 0, sent: 0 }
  const ids = [...new Set(watched.map((w) => w.adminId))]
  // As a session would hold them: the plan narrows them, and the owner's follow the plan.
  const admins = await queryMany<{ id: string; role: string | null; scopes: unknown }>(`SELECT id, role, scopes FROM admins WHERE id = ANY($1::uuid[])`, [ids])
  const callers = new Map(await Promise.all(admins.map(async (a) => [a.id, { role: a.role ?? 'admin', scopes: await storedAdminScopes(a.role, a.scopes) }] as const)))
  const was = new Map(
    (
      await queryMany<{ admin_id: string; card_key: string; crossed: boolean; checked_at: string | Date | null }>(
        `SELECT admin_id, card_key, crossed, checked_at FROM admin_card_alert_states WHERE admin_id = ANY($1::uuid[])`,
        [ids]
      )
    ).map((r) => [`${r.admin_id}|${r.card_key}`, r])
  )
  const lastCheck = (w: Watched) => {
    const at = was.get(`${w.adminId}|${w.key}`)?.checked_at
    return at ? new Date(at).getTime() : 0
  }
  const due = [...watched].sort((a, b) => lastCheck(a) - lastCheck(b)).slice(0, MAX_CARDS)
  const stopAt = Date.now() + BUDGET_MS
  const region = await getStoreRegion().catch(() => INDIA_REGION)
  const today = istToday(new Date(), region.timeZone)
  const day = (d: string) => formatDate(d, undefined, undefined, region.timeZone, region.country)
  let sent = 0
  let checked = 0
  for (const w of due) {
    if (Date.now() > stopAt) break
    checked++
    const caller = callers.get(w.adminId)
    const q = caller && buildQuery(w.cfg, { today, fyStartMonth: region.fyStartMonth })
    if (!caller || !q) continue
    let value: number | null = null
    let format: Format = 'number'
    try {
      const adds = (m: string) => addsUp(CATALOG.measures[m]?.expr ?? '')
      const r = shape(w.cfg, await runWidgetQuery(q, caller), { adds })
      value = r.series[0]?.total ?? null
      format = r.series[0]?.format ?? 'number'
      const now = crosses(w.rule, value)
      // Told first and the state kept after: a message that fails goes out on the next run.
      if (now && !was.get(`${w.adminId}|${w.key}`)?.crossed) {
        const measure = CATALOG.measures[w.cfg.series![0].measure]
        const text = (v: number) => formatValue(v, format, region.currency, w.cfg.num)
        await createAdminNotification({
          type: 'card_limit',
          category: CATEGORY[measure?.group ?? ''] ?? 'orders',
          title: words.title(w.rule.op, w.cfg.title || words.name(w.cfg), text(w.rule.value)),
          message: words.message(text(value!), day(q.from), day(q.to)),
          link: w.link,
          entityType: 'card',
          entityId: w.key,
          severity: w.rule.tone === 'red' ? 'warning' : 'info',
          recipientAdminId: w.adminId,
        })
        sent++
      }
      await query(
        `INSERT INTO admin_card_alert_states (admin_id, card_key, crossed, value, checked_at) VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (admin_id, card_key) DO UPDATE SET crossed = EXCLUDED.crossed, value = EXCLUDED.value, checked_at = now()`,
        [w.adminId, w.key, now, value]
      )
    } catch (err) {
      // A card that no longer runs (a value taken away, a scope lost) is skipped until it does.
      console.error('[card-alerts]', w.key, (err as Error)?.message)
    }
  }
  return { checked, sent }
}
