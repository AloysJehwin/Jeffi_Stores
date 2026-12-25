import 'server-only'
import { controlPlanePool, getKyc, getProvisioningJob, getTenant, getTenantOwners, listServiceApprovals } from '@/lib/tenant-registry'
import { ROOT_DOMAIN } from '@/lib/tenant-registry/shared'
import { lookupTenantContextById } from '@/lib/tenant-registry/host-resolution'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { queryMany } from '@/lib/shared/db'
import { getTenantWallet } from '@/lib/payments/wallet'
import { listTenantSenders } from '@/lib/messaging/tenant-senders'
import { billingOverview } from '@controller/lib/billing/overview'
import { describePipeline } from '@controller/lib/provisioning/pipeline-view'
import { getFleet } from '@controller/lib/ecom/fleet'
import { emailOptions } from './actions'
import { tenantConversations } from './store'
import type { Tenant360, Tenant360Step } from './types'

// Everything the Tenant 360 view shows for one store. Each part loads on its own; one that fails shows as empty or
// unknown instead of failing the page (AWS, the cluster and the store's own DB are often unreachable locally).

const SLOW_MS = 4000

function within<T>(p: Promise<T>, ms = SLOW_MS): Promise<T | null> {
  return Promise.race([p.catch(() => null), new Promise<null>(r => setTimeout(() => r(null), ms))])
}

const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString())

async function provisioning(tenantId: string): Promise<Tenant360['provisioning']> {
  const job = await getProvisioningJob(tenantId).catch(() => null)
  if (!job) return { job: null, runStatus: null, progress: null, steps: [], canRetry: false }
  const j = job as unknown as Record<string, any>
  const events = (
    await controlPlanePool()
      .query(`SELECT step, status, message, detail, started_at, duration_ms, created_at FROM provisioning_step_events WHERE job_id = $1 ORDER BY created_at`, [j.id])
      .catch(() => ({ rows: [] as Record<string, any>[] }))
  ).rows
  let steps: Tenant360Step[] = []
  let runStatus: string | null = null
  let progress: { done: number; total: number } | null = null
  try {
    const view = describePipeline(j as any, events as any)
    runStatus = view.status
    progress = { done: view.progress.done, total: view.progress.total }
    steps = view.jobs.flatMap(g =>
      g.steps.map(s => ({ id: s.id, label: s.label, status: s.status, startedAt: s.startedAt, durationMs: s.durationMs, attempts: s.attempts, detail: s.detail }))
    )
  } catch {
    /* an unreadable pinned pipeline: show the job alone */
  }
  return {
    job: {
      id: j.id,
      status: j.status,
      step: j.step,
      attempts: Number(j.attempts) || 0,
      lastError: j.last_error ?? null,
      nextAttemptAt: iso(j.next_attempt_at),
      updatedAt: iso(j.updated_at),
    },
    runStatus,
    progress,
    steps,
    canRetry: j.status === 'failed',
  }
}

async function billing(tenantId: string): Promise<Tenant360['billing']> {
  const empty: Tenant360['billing'] = { subscription: null, monthlyPaise: 0, lines: [], trials: [] }
  const o = await billingOverview(tenantId).catch(() => null)
  if (!o) return empty
  const covered = new Set(
    (
      await controlPlanePool()
        .query(
          `SELECT l.id FROM billing_lines l JOIN billing_subscriptions b ON b.id = l.subscription_id
            WHERE l.tenant_id = $1 AND l.status = 'trial' AND b.status IN ('authenticated','active','pending')`,
          [tenantId]
        )
        .catch(() => ({ rows: [] as { id: string }[] }))
    ).rows.map(r => r.id)
  )
  return {
    subscription: o.current
      ? { status: o.current.status, interval: o.current.interval, amountPaise: o.current.amountPaise, currentEnd: o.current.currentEnd, paymentMethod: o.current.paymentMethod }
      : null,
    monthlyPaise: o.monthlyPaise,
    lines: o.lines.map(l => ({ id: l.id, kind: l.kind, label: l.label, status: l.status, amountPaise: l.amountPaise, trialEndsAt: l.trialEndsAt })),
    trials: o.lines
      .filter(l => l.status === 'trial')
      .map(l => ({ id: l.id, kind: l.kind, label: l.label, trialEndsAt: l.trialEndsAt, onSubscription: covered.has(l.id) })),
  }
}

async function ownerPhones(tenantId: string): Promise<Map<string, string>> {
  const r = await controlPlanePool()
    .query(`SELECT owner_id, mobile FROM tenant_kyc WHERE tenant_id = $1 AND mobile IS NOT NULL`, [tenantId])
    .catch(() => ({ rows: [] as { owner_id: string; mobile: string }[] }))
  return new Map(r.rows.map(x => [x.owner_id, x.mobile]))
}

/** The store's own message log (its DB); null when it can't be reached. */
async function recentMessages(tenantId: string): Promise<Tenant360['recentMessages']> {
  const ctx = await within(lookupTenantContextById(tenantId))
  if (!ctx) return null
  const rows = await within(
    runWithTenantContext(ctx, () =>
      queryMany<Record<string, any>>(`SELECT channel, direction, to_number, kind, status, sent_at FROM message_logs ORDER BY sent_at DESC NULLS LAST LIMIT 10`)
    )
  )
  return rows ? rows.map(r => ({ channel: r.channel, direction: r.direction, to: r.to_number ?? null, kind: r.kind ?? null, status: r.status ?? null, at: iso(r.sent_at) ?? '' })) : null
}

export async function loadTenant360(id: string): Promise<Tenant360 | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const t = await getTenant(id).catch(() => null)
  if (!t) return null
  const services = t.service_types ?? ['store']
  const isStore = services.includes('store')

  const [owners, phones, kyc, approvals, prov, bill, wallet, senders, conversations, fleet, messages, emails] = await Promise.all([
    getTenantOwners(id).catch(() => []),
    ownerPhones(id),
    getKyc(id).catch(() => null),
    listServiceApprovals(id).catch(() => []),
    provisioning(id),
    billing(id),
    getTenantWallet(id, 10).catch(() => null),
    listTenantSenders(id).catch(() => []),
    tenantConversations(id).catch(() => []),
    isStore ? within(getFleet()) : Promise.resolve(null),
    recentMessages(id),
    emailOptions(id),
  ])
  const tf = fleet?.tenants[t.slug] ?? null
  const servers = fleet ? (tf?.servers.filter(s => s.state === 'running' || s.state === 'pending').length ?? 0) : null
  const k = kyc as unknown as Record<string, any> | null

  return {
    tenant: {
      id: t.id,
      slug: t.slug,
      name: t.display_name,
      status: t.status,
      plan: t.plan ?? null,
      services,
      createdAt: iso(t.created_at)!,
      storeUrl: isStore ? `https://${t.slug}.${ROOT_DOMAIN}` : null,
      adminUrl: isStore ? `https://admin-${t.slug}.${ROOT_DOMAIN}` : null,
      region: t.region ?? null,
    },
    owners: owners.map(o => ({ id: o.id, email: o.email, name: o.name ?? null, phone: phones.get(o.id) ?? null })),
    health: {
      status: t.status,
      serversRunning: isStore ? servers : null,
      podsReady: tf ? tf.pods.ready : null,
      podsTotal: tf ? tf.pods.total : null,
      note: !isStore ? 'API workspace: no store servers' : fleet ? null : "The fleet couldn't be read (AWS or the cluster is unreachable)",
    },
    provisioning: prov,
    billing: bill,
    wallet: wallet
      ? {
          balance: wallet.balance,
          minBalance: wallet.minBalance,
          currency: wallet.currency,
          recent: wallet.ledger.slice(0, 10).map(e => ({ type: e.entry_type, category: e.category ?? '', amount: Number(e.amount), note: e.note ?? null, at: iso(e.occurred_at)! })),
        }
      : null,
    kyc: {
      status: k?.status ?? null,
      businessName: k?.business_name ?? null,
      reviewedAt: iso(k?.reviewed_at),
      reviewerNote: k?.reviewer_note ?? null,
      approvals: approvals.map(a => ({ service: a.service, status: a.status })),
    },
    numbers: senders.map(s => ({ channel: s.channel, audience: s.audience, sender: s.sender, status: s.status })),
    conversations,
    recentMessages: messages,
    emails,
  }
}
