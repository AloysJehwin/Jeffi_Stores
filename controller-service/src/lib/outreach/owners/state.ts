import { controlPlanePool, getKyc, getTenant, listCustomDomains, listPlans } from '@/lib/tenant-registry'
import { ROOT_DOMAIN } from '@/lib/tenant-registry/shared'
import { lookupTenantContextById } from '@/lib/tenant-registry/host-resolution'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { getTenantWallet, WALLET_PICKUP_MIN_FLOOR_INR } from '@/lib/payments/wallet'
import { listTenantSenders } from '@/lib/messaging/tenant-senders'
import { billingOverview } from '@controller/lib/billing/overview'
import { addSystemNote, openConversation } from '@controller/lib/owner-support/store'
import { OWNER_LINK_PAGES, type OwnerLinkPage } from './ref'

// What the owner tools read about one store, in the small shapes an agent may repeat to the owner. Each reader loads
// from the control plane (or the store's own DB, with its tenant context set) and returns no secrets, numbers or
// full addresses. A part that cannot be read comes back null rather than failing the whole answer.

const SLOW_MS = 4000
const within = <T>(p: Promise<T>): Promise<T | null> => Promise.race([p.catch(() => null), new Promise<null>(r => setTimeout(() => r(null), SLOW_MS))])
const clip = (v: unknown, n = 160): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null)

export interface SetupStepLine {
  id: string
  title: string
  status: string
  optional: boolean
}
export interface SetupChecklist {
  done: number
  total: number
  /** Not done and not skipped: required steps first. */
  left: SetupStepLine[]
}

/** The store's setup guide, read inside the store's own context (its progress lives in the store DB). */
export async function loadSetupChecklist(tenantId: string): Promise<SetupChecklist | null> {
  const ctx = await within(lookupTenantContextById(tenantId))
  if (!ctx) return null
  const guide = await within(
    runWithTenantContext(ctx, async () => {
      const { getSetupGuide } = await import('@/lib/setup-guide/status')
      return getSetupGuide({ role: 'admin', scopes: [] }, tenantId)
    })
  )
  if (!guide) return null
  const open = guide.steps.filter(s => s.status !== 'done' && s.status !== 'skipped')
  const left = [...open.filter(s => !s.optional), ...open.filter(s => s.optional)]
  return {
    done: guide.counts.done,
    total: guide.counts.total,
    left: left.slice(0, 10).map(s => ({ id: s.id, title: s.title, status: s.status, optional: !!s.optional })),
  }
}

export type DomainState = 'none' | 'pending' | 'verified' | 'failed'

export interface StoreStatus {
  store: { name: string; status: string; plan: string | null; liveUrl: string }
  trial: { endsAt: string; daysLeft: number } | null
  setup: { done: number; total: number; next: string | null } | null
  whatsappLinked: boolean | null
  customDomain: { state: DomainState; domain: string | null }
}

const DOMAIN_FAILED = new Set(['failed', 'expired'])

async function domainState(tenantId: string): Promise<StoreStatus['customDomain']> {
  const rows = (await within(listCustomDomains(tenantId))) ?? []
  if (!rows.length) return { state: 'none', domain: null }
  const hit = rows.find(d => d.status === 'verified') ?? rows.find(d => !DOMAIN_FAILED.has(d.status)) ?? rows[0]
  const state: DomainState = hit.status === 'verified' ? 'verified' : DOMAIN_FAILED.has(hit.status) ? 'failed' : 'pending'
  return { state, domain: hit.domain }
}

async function trialOf(tenantId: string, now: Date): Promise<StoreStatus['trial']> {
  const o = await within(billingOverview(tenantId))
  const ends = (o?.lines ?? [])
    .filter(l => l.status === 'trial' && l.trialEndsAt)
    .map(l => new Date(l.trialEndsAt as string))
    .filter(d => !Number.isNaN(d.getTime()))
    .sort((a, b) => a.getTime() - b.getTime())[0]
  return ends ? { endsAt: ends.toISOString(), daysLeft: Math.max(0, Math.ceil((ends.getTime() - now.getTime()) / 86_400_000)) } : null
}

export async function loadStoreStatus(tenantId: string, now: Date = new Date()): Promise<StoreStatus | null> {
  const t = await getTenant(tenantId).catch(() => null)
  if (!t) return null
  const [domain, trial, setup, senders] = await Promise.all([domainState(tenantId), trialOf(tenantId, now), loadSetupChecklist(tenantId), within(listTenantSenders(tenantId))])
  return {
    store: {
      name: t.display_name,
      status: t.status,
      plan: t.plan ?? null,
      liveUrl: domain.state === 'verified' && domain.domain ? `https://${domain.domain}` : `https://${t.slug}.${ROOT_DOMAIN}`,
    },
    trial,
    setup: setup ? { done: setup.done, total: setup.total, next: setup.left[0]?.title ?? null } : null,
    whatsappLinked: senders ? senders.some(s => s.channel === 'whatsapp' && s.audience === 'customer' && s.status === 'active') : null,
    customDomain: domain,
  }
}

export interface KybMissing {
  item: string
  label: string
  state: string
  problem: string | null
}
export interface KybStatus {
  status: string | null
  /** Why it was not accepted: only when the review rejected it. */
  rejectedBecause: string | null
  missing: KybMissing[]
}

/** KYB for the store: the review status and what the owner still has to give or fix (labels and problems, no numbers). */
export async function loadKybStatus(tenantId: string, ownerId: string): Promise<KybStatus | null> {
  const t = await getTenant(tenantId).catch(() => null)
  if (!t) return null
  const view = await within((async () => (await import('@controller/lib/kyb/view')).loadKybView({ id: t.id, service_types: t.service_types ?? null }, ownerId))())
  const kyc = await within(getKyc(tenantId))
  if (!view) return null
  const { ITEM_LABEL } = await import('@controller/lib/kyb/requirements')
  const todo = view.services.store?.todo ?? []
  const status = view.status ?? kyc?.status ?? null
  return {
    status,
    rejectedBecause: status === 'rejected' ? clip(view.reviewerNote ?? kyc?.reviewer_note) : null,
    missing: todo.map(item => ({ item, label: ITEM_LABEL[item] ?? item, state: view.items[item]?.state ?? 'missing', problem: clip(view.items[item]?.problem) })),
  }
}

export interface WalletStatus {
  balance: number
  minimum: number
  currency: string
  unlimited: boolean
  low: boolean
}

/** Low: below the store's minimum, or below the floor a shipment charge needs. An unlimited wallet is never low. */
export async function loadWalletStatus(tenantId: string): Promise<WalletStatus | null> {
  const w = await within(getTenantWallet(tenantId, 0))
  if (!w) return null
  return {
    balance: w.balance,
    minimum: w.minBalance,
    currency: w.currency,
    unlimited: w.unlimited,
    low: !w.unlimited && w.balance < Math.max(w.minBalance, WALLET_PICKUP_MIN_FLOOR_INR),
  }
}

export interface PlanOption {
  slug: string
  name: string
  monthlyPriceInr: number
  customDomains: number
}

/** The plans on sale, from the plans table and nothing else. */
export async function loadPlanOptions(): Promise<PlanOption[] | null> {
  const rows = await within(listPlans('store'))
  return rows ? rows.map(p => ({ slug: p.slug, name: p.name, monthlyPriceInr: Number(p.monthly_price_inr), customDomains: Number(p.max_custom_domains) || 0 })) : null
}

export { OWNER_LINK_PAGES, type OwnerLinkPage }

const OWNER_PATH: Record<Exclude<OwnerLinkPage, 'setup' | 'whatsapp'>, string> = {
  dashboard: '/dashboard',
  kyb: '/dashboard/business',
  wallet: '/dashboard/wallet',
  plans: '/dashboard/billing',
  domains: '/dashboard/domains',
  support: '/dashboard',
}
const ADMIN_PATH: Record<'setup' | 'whatsapp', string> = {
  setup: '/admin/setup',
  whatsapp: '/admin/settings/site-controls?tab=notifications',
}

/** The deep link for an allow-listed page: the owner portal (with the store picked) or the store's admin. Null for an unknown store. */
export async function ownerLinkFor(page: OwnerLinkPage, tenantId: string): Promise<string | null> {
  const r = await controlPlanePool().query(`SELECT slug FROM tenants WHERE id = $1`, [tenantId])
  const slug = r.rows[0]?.slug as string | undefined
  if (!slug) return null
  if (page === 'setup' || page === 'whatsapp') return `https://admin-${slug}.${ROOT_DOMAIN}${ADMIN_PATH[page]}`
  const base = (process.env.NEXT_PUBLIC_ECOM_URL || `https://ecom.${ROOT_DOMAIN}`).replace(/\/$/, '')
  const path = OWNER_PATH[page]
  return `${base}${path}${path.includes('?') ? '&' : '?'}tenant=${encodeURIComponent(slug)}`
}

/** Opens (or extends) the owner's support conversation with a line from the agent, so the team sees it in the inbox. */
export async function raiseOwnerTicket(i: { ownerId: string; tenantId: string; phone: string; name: string | null; summary: string }): Promise<{ conversationId: string; status: string }> {
  const conv = await openConversation({ ownerId: i.ownerId, tenantId: i.tenantId, channel: 'whatsapp', contactName: i.name, contactPhone: i.phone, subject: i.summary.slice(0, 120) })
  await addSystemNote(conv.id, 'whatsapp', `Raised by the outreach agent: ${i.summary}`)
  await controlPlanePool().query(
    `UPDATE owner_support_conversations SET status = 'open', resolved_at = NULL, unread_count = unread_count + 1, last_message_at = now(), updated_at = now() WHERE id = $1`,
    [conv.id]
  )
  return { conversationId: conv.id, status: 'open' }
}
