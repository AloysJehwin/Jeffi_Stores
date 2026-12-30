import { formatDate } from '@jeffi/i18n'
import { storedAdminScopes } from '@/lib/auth/stored-scopes'
import { createAdminNotification, type AdminNotificationCategory } from '@/lib/shared/admin-notify'
import { query, queryMany } from '@/lib/shared/db'
import { istToday } from '@/lib/overview/period'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'
import { CATALOG, adds as addsUp } from './catalog'
import { formatValue } from './format'
import { checkLayout, checkSettings, isCardLink, ruleKey } from './layout'
import { resolveRange } from './ranges'
import { runWidgetQuery } from './run'
import { shape } from './shape'
import type { AlertRule, AreaLayout, Format, WidgetConfig } from './types'
import { buildQuery, type WidgetContext } from './widget-query'

// Messages in the panel when a card's number crosses a rule marked to tell (notify): checked by the card-alerts cron
// for the cards in someone's own layouts and for those who asked on a board or dashboard (store.ts keeps who),
// asked as that person, once per crossing.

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
  /** On a board: the rules this person asked about (card id|ruleKey); elsewhere a rule's own notify says. */
  asked?: Set<string>
  /** A dashboard's own dates and filters. */
  ctx?: WidgetContext
}

export interface Watched {
  adminId: string
  key: string
  cfg: WidgetConfig
  rule: AlertRule
  link: string
  ctx?: WidgetContext
}

/** Every rule to tell someone about, with its card; keyed by what the rule says, so another rule's change leaves it be. */
export function watchedCards(holders: Holder[]): Watched[] {
  const out: Watched[] = []
  const seen = new Set<string>()
  for (const h of holders) {
    const layout: AreaLayout | null = checkLayout(h.layout)
    if (!layout) continue
    const link = isCardLink(layout.page) ? layout.page : h.link
    for (const cfg of layout.widgets) {
      if (cfg.builtin || !cfg.series?.length || !ONE_NUMBER.has(cfg.type)) continue
      for (const rule of cfg.alerts ?? []) {
        const key = `${h.where}:${cfg.id}:${ruleKey(rule)}`.slice(0, 200)
        if (!(h.asked ? h.asked.has(`${cfg.id}|${ruleKey(rule)}`) : rule.notify) || seen.has(`${h.adminId}|${key}`)) continue
        seen.add(`${h.adminId}|${key}`)
        out.push({ adminId: h.adminId, key, cfg, rule, link, ...(h.ctx && { ctx: h.ctx }) })
      }
    }
  }
  return out
}

/** How much of a period is behind on `today` at `hours` o'clock (1: over). */
export function behind(from: string, to: string, today: string, hours: number): number {
  if (to < today) return 1
  const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000
  return Math.max(0, Math.min(1, (days(from, today) + hours / 24) / (days(from, to) + 1)))
}

/** The hours of the day gone by in a time zone. */
function hoursIn(timeZone: string, at = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at)
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  return n('hour') + n('minute') / 60
}

/** A "below" limit is judged once three quarters of a running period are behind it: before, a total that is still
 * growing is low by nature (every midnight on Today). */
const JUDGE_BELOW_AT = 0.75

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
  const [own, boards, region] = await Promise.all([
    queryMany<{ admin_id: string; area_key: string; layout: unknown }>(
      `SELECT l.admin_id, l.area_key, l.layout FROM admin_widget_layouts l JOIN admins a ON a.id = l.admin_id AND a.is_active IS NOT FALSE
       WHERE l.admin_id IS NOT NULL AND l.layout::text LIKE '%"notify"%'`
    ),
    // Those who asked on a board they may still open, each with the rules they asked about.
    queryMany<{ admin_id: string; id: string; area_key: string | null; layout: unknown; settings: unknown; asked: string[] }>(
      `SELECT w.admin_id, d.id, d.area_key, d.layout, d.settings, array_agg(w.card_id || '|' || w.rule) AS asked
       FROM analytics_dashboard_watchers w
       JOIN analytics_dashboards d ON d.id = w.dashboard_id
       JOIN admins a ON a.id = w.admin_id AND a.is_active IS NOT FALSE
       LEFT JOIN analytics_dashboard_shares s ON s.dashboard_id = d.id AND s.admin_id = w.admin_id
       WHERE d.owner_id = w.admin_id OR d.team_access <> 'none' OR s.admin_id IS NOT NULL
       GROUP BY w.admin_id, d.id`
    ),
    getStoreRegion().catch(() => INDIA_REGION),
  ])
  const today = istToday(new Date(), region.timeZone)
  // A dashboard's cards follow its own dates and filters, as on its page; a section's boards follow their page's.
  const dates = (raw: unknown): WidgetContext => {
    const s = checkSettings(raw)
    return { period: resolveRange(s.range, null, today, region.fyStartMonth), filters: s.filters }
  }
  const watched = watchedCards([
    ...own.map((r) => ({ adminId: r.admin_id, where: r.area_key, layout: r.layout, link: '/admin' })),
    ...boards.map((r) => ({
      adminId: r.admin_id,
      where: r.id,
      layout: r.layout,
      link: r.area_key ? '/admin' : '/admin/analytics',
      asked: new Set(r.asked),
      ...(!r.area_key && { ctx: dates(r.settings) }),
    })),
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
  const hours = hoursIn(region.timeZone)
  const day = (d: string) => formatDate(d, undefined, undefined, region.timeZone, region.country)
  const keep = (w: Watched, crossed: boolean, value: number | null) =>
    query(
      `INSERT INTO admin_card_alert_states (admin_id, card_key, crossed, value, checked_at) VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (admin_id, card_key) DO UPDATE SET crossed = EXCLUDED.crossed, value = EXCLUDED.value, checked_at = now()`,
      [w.adminId, w.key, crossed, value]
    )
  /** Checked without an answer: it waits its turn behind the others, and its crossing stays as it was. */
  const stamp = (w: Watched) =>
    query(
      `INSERT INTO admin_card_alert_states (admin_id, card_key, crossed, checked_at) VALUES ($1, $2, false, now())
       ON CONFLICT (admin_id, card_key) DO UPDATE SET checked_at = now()`,
      [w.adminId, w.key]
    ).catch(() => {})
  let sent = 0
  let checked = 0
  for (const w of due) {
    if (Date.now() > stopAt) break
    checked++
    const caller = callers.get(w.adminId)
    const q = caller && buildQuery(w.cfg, { ...w.ctx, today, fyStartMonth: region.fyStartMonth })
    if (!caller || !q) {
      await stamp(w)
      continue
    }
    let value: number | null = null
    let format: Format = 'number'
    try {
      // Too early in the period to judge: nothing said, and a crossing of the last one is over.
      if (w.rule.op === 'lt' && behind(q.from, q.to, today, hours) < JUDGE_BELOW_AT) {
        await keep(w, false, null)
        continue
      }
      const adds = (m: string) => addsUp(CATALOG.measures[m]?.expr ?? '')
      const r = shape(w.cfg, await runWidgetQuery(q, caller), { adds })
      value = r.series[0]?.total ?? null
      format = r.series[0]?.format ?? 'number'
      const now = crosses(w.rule, value)
      // Told first and the state kept after: a message that fails goes out on the next run.
      if (now && !was.get(`${w.adminId}|${w.key}`)?.crossed) {
        const measure = CATALOG.measures[w.cfg.series![0].measure]
        const text = (v: number) => formatValue(v, format, r.currency ?? region.currency, w.cfg.num)
        const told = await createAdminNotification({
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
        if (!told) {
          await stamp(w)
          continue
        }
        sent++
      }
      await keep(w, now, value)
    } catch (err) {
      // A card that no longer runs (a value taken away, a scope lost) is skipped until it does.
      console.error('[card-alerts]', w.key, (err as Error)?.message)
      await stamp(w)
    }
  }
  return { checked, sent }
}
