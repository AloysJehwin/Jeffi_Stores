import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { INDIA_REGION, defaultsForCountry } from '@jeffi/i18n'
import { listTenants, type TenantListRow } from '@/lib/tenant-registry/tenants'
import { presetRange, type Period, type PeriodPreset } from '@/lib/overview/period'
import { listPlatformAuditRows } from '@controller/lib/audit/queries'
import { PLATFORM_AUDIT_ENTITY } from '@/lib/filters/entities/platform-audit'
import { listWindow } from '@/lib/filters/window'
import { normalizeQuery } from '@jeffi/list-filters'
import { ok, err } from '@/lib/admin-agent/tool-envelope'
import type { KitTool } from '@/lib/admin-agent/kit'
import type { ControllerScope } from '@/lib/controller-auth/roles'
import { loadActivity, loadAttention, loadRevenue, loadStores, loadTopStores, loadUsage } from '@controller/lib/overviews/controller-home'
import { getEcomStoreStatusOverview } from '@controller/lib/overviews/ecom-store-status'
import { getEcomInstancesOverview } from '@controller/lib/overviews/ecom-instances'
import { spendTotals, filterSpendRows } from '@controller/lib/overviews/tenant-spend-view'
import { getTenantSpend } from '@controller/app/(controller)/controller/spend/_components/data'
import { listAdminDomains } from '@controller/lib/domains/admin'
import { listPeople } from '@controller/lib/owner-support/inbox'
import { INBOX_CHANNELS, INBOX_VIEWS, type InboxView } from '@controller/lib/owner-support/inbox-types'
import type { SupportChannel } from '@controller/lib/owner-support/types'
import { adminPartnersView } from '@controller/lib/partners/queries'

// Read-only tools over the loaders the controller pages use. Each is gated by the scope its page needs and returns
// compact data plus `link`: the controller page (no /controller prefix) where the member acts on it.
// Write tools (suspend a store, approve KYC, reply to support) would plug in here as `mutating: true` entries that
// return { proposed: true, kind, payload, confirmation }, shown as approval cards once the UI and an actions route exist.

export interface ControllerTool extends KitTool {
  scope: ControllerScope
}

const PRESETS: PeriodPreset[] = ['today', 'yesterday', '7d', '30d', 'month', 'last_month', '90d', 'fy']
const PERIOD_PROP = { type: 'string', enum: PRESETS, default: '30d', description: 'Period; the previous one of equal length is compared.' }
const LIMIT_PROP = { type: 'integer', default: 10, minimum: 1, maximum: 25 }

const periodOf = (input: Record<string, unknown>): Period => presetRange(PRESETS.includes(input.period as PeriodPreset) ? (input.period as PeriodPreset) : '30d')
const limitOf = (input: Record<string, unknown>, def = 10) => Math.min(25, Math.max(1, Math.floor(Number(input.limit)) || def))
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NO_ONE = '00000000-0000-0000-0000-000000000000'
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const tenantLink = (id: string, tab?: string) => `/tenants/${id}${tab ? `?tab=${tab}` : ''}`

/** gmv_30d_inr counts rupees only: a store abroad adds its country, currency and its sales in other currencies. */
function abroadFields(r: TenantListRow) {
  const country = r.country?.trim().toUpperCase() || INDIA_REGION.country
  const other = r.gmv_30d_other ? { gmv_30d_other: r.gmv_30d_other } : {}
  if (country === INDIA_REGION.country) return other
  return { country, currency: r.currency?.trim().toUpperCase() || defaultsForCountry(country).currency, ...other }
}

const schema = (properties: Record<string, unknown> = {}, required?: string[]) => ({ type: 'object' as const, properties, ...(required ? { required } : {}) })

/** Read-only tool; a result's meta.link is also lifted to `link`, which the UI turns into a button. */
const tool = (t: Omit<ControllerTool, 'mutating'>): ControllerTool => ({
  ...t,
  mutating: false,
  handler: async (input, actor) => {
    const out = (await t.handler(input, actor)) as { ok?: boolean; meta?: { link?: string } }
    return out?.ok && out.meta?.link ? { ...out, link: out.meta.link } : out
  },
})

/** A change cell {cur, prev, delta} as numbers the model can quote. */
const chg = (c: { cur: number; prev: number; delta: number | null }) => ({ now: c.cur, before: c.prev, change: c.delta })

export const CONTROLLER_TOOLS: ControllerTool[] = [
  tool({
    name: 'platform_overview',
    scope: 'overview:read',
    description: 'Headline numbers for the platform in a period, each with the previous period: stores and signups, revenue by stream, messages and AI usage, MRR and wallet balances, top stores, recent activity.',
    inputSchema: schema({ period: PERIOD_PROP }),
    handler: async input => {
      const cur = periodOf(input)
      const pool = controlPlanePool()
      const [stores, revenue, usage, top, activity] = await Promise.all([
        loadStores(pool, cur),
        loadRevenue(pool, cur),
        loadUsage(pool, cur),
        loadTopStores(pool, cur, 5),
        loadActivity(pool, 8, cur),
      ])
      return ok({
        summary: `Platform overview ${cur.from} to ${cur.to}`,
        data: {
          range: cur,
          previous_range: stores.previous_range,
          stores: { status: stores.status, signups: chg(stores.signups), converted: chg(stores.converted), went_live: chg(stores.went_live) },
          revenue_inr: {
            total: chg(revenue.total),
            groups: Object.fromEntries(Object.entries(revenue.groups).map(([k, v]) => [k, chg(v)])),
            streams: revenue.streams.map(s => ({ stream: s.label, ...chg(s) })),
            mrr: revenue.mrr,
          },
          wallets_inr: { balance: revenue.wallet.balance, topups: chg(revenue.wallet.topups), spend: chg(revenue.wallet.spend) },
          usage: { messages: chg(usage.messages.total), ai_calls: chg(usage.ai.calls), ai_platform_cost_inr: chg(usage.ai.platform_cost), ai_errors: usage.ai.platform_errors },
          top_by_revenue: top.by_revenue.map(s => ({ id: s.id, name: s.name, plan: s.plan, ...chg(s) })),
          top_by_usage: top.by_usage.map(s => ({ id: s.id, name: s.name, messages: s.messages, ai: s.ai })),
          recent_activity: activity.slice(0, 8),
        },
        meta: { link: '/' },
      })
    },
  }),

  tool({
    name: 'needs_attention',
    scope: 'overview:read',
    description: "The Overview's 'needs attention' items: halted subscriptions, failed provisioning, stores waiting for review, unverified senders and more, most severe first.",
    inputSchema: schema(),
    handler: async () => {
      const items = await loadAttention(controlPlanePool())
      return ok({ summary: `${items.length} item(s) need attention`, count: items.length, data: items.map(i => ({ severity: i.severity, title: i.title, detail: i.sub, link: i.href })), meta: { link: '/' } })
    },
  }),

  tool({
    name: 'list_stores',
    scope: 'tenants:read',
    description:
      'Search stores and workspaces by name or slug, optionally by status or plan. Returns status, plan, wallet, owner and last 30 days sales (rupees; a store abroad also gives its country, currency and sales in other currencies).',
    inputSchema: schema({
      q: { type: 'string', description: 'Part of the store name or slug.' },
      status: { type: 'string', description: 'active, suspended, provisioning, pending_approval, awaiting_payment, rejected, terminated, or review (waiting on KYC/service approval).' },
      plan: { type: 'string', description: 'Plan slug.' },
      limit: LIMIT_PROP,
    }),
    handler: async input => {
      const rows = await listTenants({ q: str(input.q), status: str(input.status), plan: str(input.plan) })
      const n = limitOf(input)
      return ok({
        summary: `${rows.length} store(s) match`,
        count: rows.length,
        data: rows.slice(0, n).map(r => ({
          id: r.id,
          name: r.display_name,
          slug: r.slug,
          status: r.status,
          plan: r.plan,
          owner_email: r.owner_email,
          wallet_inr: r.wallet_unlimited ? 'unlimited' : r.wallet_balance,
          gmv_30d_inr: r.gmv_30d,
          commission_30d_inr: r.commission_30d,
          ...abroadFields(r),
          needs_review: r.needs_review,
          link: tenantLink(r.id),
        })),
        meta: { link: '/tenants?tab=list', shown: Math.min(n, rows.length) },
      })
    },
  }),

  tool({
    name: 'store_details',
    scope: 'tenants:read',
    description: 'One store in detail by id or exact slug: plan, status, services, subscription, wallet, provisioning job, 30-day sales, domain.',
    inputSchema: schema({ id: { type: 'string', description: 'Store id (uuid) or slug.' } }, ['id']),
    handler: async input => {
      const key = str(input.id)
      if (!key) return err('id is required')
      const rows = await listTenants()
      const r = rows.find(x => x.id === key) ?? rows.find(x => x.slug === key)
      if (!r) return err(`No store with id or slug "${key}".`, 'not_found', 'Use list_stores to search by name.')
      return ok({
        summary: `${r.display_name} (${r.status})`,
        data: {
          id: r.id,
          name: r.display_name,
          slug: r.slug,
          kind: r.kind,
          status: r.status,
          plan: r.plan,
          billing_interval: r.billing_interval,
          subscription_status: r.subscription_status,
          services: r.service_types,
          cloud: r.cloud,
          region: r.region,
          instance_state: r.instance_state,
          custom_domain: r.custom_domain,
          owner_email: r.owner_email,
          wallet_inr: r.wallet_unlimited ? 'unlimited' : r.wallet_balance,
          price_inr_month: r.price_inr_month,
          gmv_30d_inr: r.gmv_30d,
          commission_30d_inr: r.commission_30d,
          ...abroadFields(r),
          needs_review: r.needs_review,
          provisioning: { status: r.job_status, step: r.job_step, error: r.job_error, updated_at: r.job_updated_at },
          created_at: r.created_at,
        },
        meta: { link: tenantLink(r.id) },
      })
    },
  }),

  tool({
    name: 'pending_approvals',
    scope: 'tenants:read',
    description: 'Stores and workspaces waiting for the team: KYC or a requested service (Messaging, Documents) to approve.',
    inputSchema: schema({ limit: LIMIT_PROP }),
    handler: async input => {
      const rows = await listTenants({ status: 'review' })
      const n = limitOf(input)
      return ok({
        summary: `${rows.length} waiting for approval`,
        count: rows.length,
        data: rows.slice(0, n).map(r => ({ id: r.id, name: r.display_name, owner_email: r.owner_email, status: r.status, services: r.service_types, requested_at: r.created_at, link: tenantLink(r.id, 'kyc') })),
        meta: { link: '/approvals' },
      })
    },
  }),

  tool({
    name: 'store_status_issues',
    scope: 'tenants:read',
    description: 'Store health in a period: stores not up, recent incidents (failed provisioning, failed releases, suspensions), failed domains and certificate expiries.',
    inputSchema: schema({ period: PERIOD_PROP }),
    handler: async input => {
      const s = await getEcomStoreStatusOverview(controlPlanePool(), periodOf(input))
      return ok({
        summary: `${s.not_up.length} store(s) not fully up, ${s.incidents.length} incident(s)`,
        data: {
          live: s.live,
          not_up: s.not_up.map((x: any) => ({ id: x.id, name: x.name, health: x.health, link: tenantLink(x.id) })),
          incidents: s.incidents.map(i => ({ at: i.at, store: i.name, kind: i.kind, detail: i.detail, message: i.message, link: tenantLink(i.id) })),
          domains: s.domains,
          certs: s.certs,
          attention: s.attention,
        },
        meta: { link: '/store-status' },
      })
    },
  }),

  tool({
    name: 'open_support',
    scope: 'support:read',
    description:
      'The Support inbox: people (store owners and Team WhatsApp leads, each once) by view (mine, unassigned, open, pending, automated = a workflow still runs the chat, resolved, all) and channel (chat = the Help chat, whatsapp, email): who, the store, channels, status, assignee and the last message.',
    inputSchema: schema({ view: { type: 'string', enum: [...INBOX_VIEWS], default: 'open' }, channel: { type: 'string', enum: [...INBOX_CHANNELS] }, q: { type: 'string' }, limit: LIMIT_PROP }),
    handler: async (input, actor) => {
      const view = (INBOX_VIEWS as readonly string[]).includes(String(input.view)) ? (input.view as InboxView) : 'open'
      const channel = (INBOX_CHANNELS as readonly string[]).includes(String(input.channel)) ? (input.channel as SupportChannel) : null
      // "Mine" is the member asking; with no member, nobody.
      const me = { id: UUID.test(actor?.adminId ?? '') ? String(actor?.adminId) : NO_ONE, role: actor?.role ?? '' }
      const r = await listPeople({ view, channel, me, q: str(input.q), limit: limitOf(input) })
      return ok({
        summary: `${r.people.length} people in ${view}`,
        count: r.people.length,
        data: {
          counts: r.counts,
          people: r.people.map(p => ({
            name: p.name,
            store: p.store,
            channels: p.channels,
            last_channel: p.lastChannel,
            status: p.status,
            automated: p.automated,
            assignee: p.assigneeName ?? p.assigneeRole,
            unread: p.unread,
            last_message_at: p.lastAt,
            last_message: p.preview?.text?.slice(0, 200) ?? null,
            link: `/support?c=${p.id}`,
          })),
        },
        meta: { link: '/support', more: !!r.nextCursor },
      })
    },
  }),

  tool({
    name: 'spend_summary',
    scope: 'billing:read',
    description: 'What the platform pays out for stores in a period (AI, cloud, SMS, WhatsApp, email and more): totals by category and the top spenders, with the previous period.',
    inputSchema: schema({ period: PERIOD_PROP, category: { type: 'string', description: 'Only stores with spend in this category (ai, cloud, sms, whatsapp, email, push, apis, delivery, other).' }, limit: LIMIT_PROP }),
    handler: async input => {
      const cur = periodOf(input)
      const s = await getTenantSpend(cur.from, cur.to)
      const t = spendTotals(s)
      const n = limitOf(input)
      const rows = filterSpendRows(s.tenants, { category: str(input.category) }).slice(0, n)
      return ok({
        summary: `Spend ${cur.from} to ${cur.to}`,
        data: {
          range: cur,
          total_inr: t.total,
          stores_total_inr: t.stores,
          shared_total_inr: t.shared,
          by_category: t.byCategory,
          stores_with_spend: t.withSpend,
          top_stores: rows.map(r => ({ id: r.id, name: r.name, status: r.status, total_inr: r.total.cur, previous_inr: r.total.prev, change: r.total.delta, by_category: r.by, link: `/spend/${r.id}` })),
          top_ai_features: s.ai_features.slice(0, 5),
        },
        meta: { link: '/spend' },
      })
    },
  }),

  tool({
    name: 'billing_issues',
    scope: 'billing:read',
    description: 'Stores with billing problems: halted subscriptions (a failed charge) and active stores whose wallet is below a rupee threshold.',
    inputSchema: schema({ wallet_below_inr: { type: 'number', default: 100, description: 'Wallet balance below which a store counts as low.' }, limit: LIMIT_PROP }),
    handler: async input => {
      const below = Number.isFinite(Number(input.wallet_below_inr)) ? Number(input.wallet_below_inr) : 100
      const n = limitOf(input)
      const rows = await listTenants()
      const halted = rows.filter(r => r.subscription_status === 'halted' && r.status !== 'terminated')
      const low = rows
        .filter(r => r.status === 'active' && !r.wallet_unlimited && r.wallet_balance != null && r.wallet_balance < below)
        .sort((a, b) => (a.wallet_balance ?? 0) - (b.wallet_balance ?? 0))
      const card = (r: (typeof rows)[number]) => ({ id: r.id, name: r.display_name, plan: r.plan, owner_email: r.owner_email, wallet_inr: r.wallet_balance, subscription_status: r.subscription_status, link: `/billing/${r.id}` })
      return ok({
        summary: `${halted.length} halted subscription(s), ${low.length} low wallet(s)`,
        data: { halted_subscriptions: halted.slice(0, n).map(card), low_wallets: low.slice(0, n).map(card), threshold_inr: below },
        meta: { link: '/billing?tab=list' },
      })
    },
  }),

  tool({
    name: 'instances_health',
    scope: 'infrastructure:read',
    description: 'Fleet and release health in a period: stores running, stopped and provisioning, stuck provisioning jobs, step errors, release drift and storage near quota.',
    inputSchema: schema({ period: PERIOD_PROP }),
    handler: async input => {
      const o = await getEcomInstancesOverview(controlPlanePool(), periodOf(input))
      return ok({
        summary: `${o.snapshot.running} running, ${o.snapshot.stuck_jobs} stuck job(s)`,
        data: {
          fleet: o.snapshot,
          provisioning: o.current,
          open_jobs: o.open_jobs.map(j => ({ store: j.name, step: j.step, status: j.status, attempts: j.attempts, error: j.last_error, link: `/instances/${j.id}` })),
          step_errors: o.step_errors,
          releases: o.releases,
          storage: { share: o.storage.share, near_quota: o.storage.near_quota },
          attention: o.attention,
        },
        meta: { link: '/instances' },
      })
    },
  }),

  tool({
    name: 'domains_expiring',
    scope: 'pricing:read',
    description: 'Domains bought through the platform that expire soon or are in trouble (failed order, failed renewal).',
    inputSchema: schema({ within_days: { type: 'integer', default: 60, minimum: 1, maximum: 365 }, limit: LIMIT_PROP }),
    handler: async input => {
      const days = Math.min(365, Math.max(1, Math.floor(Number(input.within_days)) || 60))
      const until = Date.now() + days * 86_400_000
      const rows = await listAdminDomains()
      const hit = rows
        .filter(d => (d.expiresAt && new Date(d.expiresAt).getTime() <= until) || d.status === 'failed' || d.renewal?.status === 'failed')
        .sort((a, b) => (a.expiresAt ?? '9').localeCompare(b.expiresAt ?? '9'))
      const n = limitOf(input)
      return ok({
        summary: `${hit.length} domain(s) expire within ${days} days or need a look`,
        count: hit.length,
        data: hit.slice(0, n).map(d => ({ domain: d.domain, store: d.storeName ?? d.slug, status: d.status, expires_at: d.expiresAt, auto_renew: d.autoRenew, renewal: d.renewal && { status: d.renewal.status, price_inr: d.renewal.priceInr, error: d.renewal.lastError }, last_error: d.lastError, link: '/domains' })),
        meta: { link: '/domains' },
      })
    },
  }),

  tool({
    name: 'partner_applications',
    scope: 'marketing:read',
    description: 'Partner programme applications (CAs, dealers, agencies, creators): pending ones first, then reviewed.',
    inputSchema: schema({ status: { type: 'string', enum: ['pending', 'approved', 'rejected', 'all'], default: 'pending' }, limit: LIMIT_PROP }),
    handler: async input => {
      const status = str(input.status) ?? 'pending'
      const { applications } = await adminPartnersView()
      const hit = status === 'all' ? applications : applications.filter(a => a.status === status)
      return ok({
        summary: `${hit.length} ${status === 'all' ? '' : `${status} `}partner application(s)`,
        count: hit.length,
        data: hit.slice(0, limitOf(input)).map(a => ({ name: a.name, firm: a.firm, type: a.partnerType, city: a.city, state: a.state, clients: a.clientCount, status: a.status, applied_at: a.createdAt, link: '/marketing/partners' })),
        meta: { link: '/marketing/partners' },
      })
    },
  }),

  tool({
    name: 'recent_audit',
    scope: 'audit:read',
    description: 'The latest platform audit events (who did what, where), newest first.',
    inputSchema: schema({ limit: LIMIT_PROP }),
    handler: async input => {
      const { q } = listWindow(PLATFORM_AUDIT_ENTITY, normalizeQuery(PLATFORM_AUDIT_ENTITY, new URLSearchParams()))
      const rows = (await listPlatformAuditRows(q, 1)).slice(0, limitOf(input))
      return ok({
        summary: `${rows.length} latest audit event(s)`,
        count: rows.length,
        data: rows.map(r => ({ at: r.at, actor: r.actor, actor_kind: r.actor_kind, action: r.action, store: r.tenant_name ?? r.tenant, summary: r.summary, link: '/audit' })),
        meta: { link: '/audit' },
      })
    },
  }),
]
