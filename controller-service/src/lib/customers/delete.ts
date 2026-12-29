import 'server-only'
import { controlPlanePool, getTenant, getTenantOwners, hasService, purgeTenant } from '@/lib/tenant-registry'
import { PLATFORM_TENANT_ID } from '@/lib/tenant-registry/purge-rule'
import { showcaseHost } from '@/lib/showcase/host'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { abandonPending, cancelAll } from '@controller/lib/billing/subscription'
import { cancelSubscription } from '@controller/lib/payments/razorpay-subscriptions'
import { billRupeesSql } from '@controller/lib/overviews/ecom-platform'
import type { DeleteBlocker, DeletePreview, DeleteResult, DeleteStep } from './types'

// Deleting a pay-per-use customer (a Showcase site, Messaging or Documents, without a store). What it used goes: its
// sites with their addresses and enquiries, keys and stored logins of connected services, templates, numbers, messages
// and documents. What the law makes us keep stays: invoices, payments, the wallet with its ledger and bought domains;
// the customer stays as a closed (terminated) record that those rows, and its tax and identity papers, belong to. With
// none of them the record goes too, as a purge. Every step is safe to run again, so a run stopped halfway is finished
// by the next.

export const DELETE_STEPS: readonly DeleteStep[] = ['close', 'billing', 'sites', 'keys', 'templates', 'numbers', 'data', 'record']

export interface DeleteActor {
  id: string | null
  email: string | null
}

const num = (v: unknown) => Number(v) || 0
const money = (v: unknown) => Math.round(num(v) * 100) / 100

/** Why this customer is not deleted here: a store is deprovisioned instead; null when it can be. */
export function deleteBlocker(t: { id: string; kind?: string | null; service_types?: string[] | null; store_request?: string | null }): DeleteBlocker | null {
  if (t.id === PLATFORM_TENANT_ID) return 'platform'
  if (t.kind === 'flagship') return 'flagship'
  if (hasService(t, 'store')) return 'store'
  // Its store is being built: stopping that is deprovisioning's work.
  if (t.store_request === 'provisioning') return 'storeBuilding'
  return null
}

export async function deletePreview(tenantId: string): Promise<DeletePreview | null> {
  const t = await getTenant(tenantId)
  if (!t) return null
  const pool = controlPlanePool()
  const [counts, sites, senders] = await Promise.all([
    pool.query(
      `SELECT (SELECT count(*) FROM api_keys WHERE tenant_id = $1 AND status <> 'revoked')
            + (SELECT count(*) FROM admin_api_tokens WHERE tenant_id = $1 AND status IN ('pending', 'active')) AS keys,
              (SELECT count(*) FROM tenant_integration_credentials WHERE tenant_id = $1)
            + (SELECT count(*) FROM tenant_social_accounts WHERE tenant_id = $1) AS logins,
              (SELECT count(*) FROM template WHERE tenant_id = $1) AS templates,
              (SELECT count(*) FROM messages WHERE tenant_id = $1) AS messages,
              (SELECT count(*) FROM documents WHERE tenant_id = $1) AS documents,
              (SELECT count(*) FROM billing_lines WHERE tenant_id = $1 AND status IN ('trial', 'awaiting_payment', 'active', 'legacy_wallet')) AS subscriptions,
              (SELECT count(*) FROM tenant_domain_orders WHERE tenant_id = $1) AS domains,
              (SELECT count(*) FROM platform_invoices WHERE tenant_id = $1) AS invoices,
              (SELECT COALESCE(sum(total_inr), 0) FROM platform_invoices WHERE tenant_id = $1) AS invoiced,
              (SELECT count(*) FROM billing_charges WHERE tenant_id = $1)
            + (SELECT count(*) FROM wallet_ledger WHERE tenant_id = $1 AND entry_type = 'recharge') AS payments,
              (SELECT COALESCE(sum(${billRupeesSql('c.amount_paise - c.refunded_paise', 'c')}), 0) FROM billing_charges c WHERE c.tenant_id = $1)
            + (SELECT COALESCE(sum(amount), 0) FROM wallet_ledger WHERE tenant_id = $1 AND entry_type = 'recharge') AS paid,
              (SELECT count(*) FROM tenant_kyc WHERE tenant_id = $1)
            + (SELECT count(*) FROM tenant_compliance_documents WHERE tenant_id = $1) AS papers,
              (SELECT COALESCE(sum(balance), 0) FROM tenant_wallets WHERE tenant_id = $1) AS wallet`,
      [tenantId]
    ),
    pool.query<{ slug: string; domains: string[] | null; enquiries: string | number | null }>(
      `SELECT s.slug, (SELECT array_agg(d.domain ORDER BY d.domain) FROM tenant_custom_domains d WHERE d.showcase_site_id = s.id) AS domains,
              (SELECT count(*) FROM showcase_leads l WHERE l.site_id = s.id) AS enquiries
         FROM showcase_sites s WHERE s.tenant_id = $1 ORDER BY s.created_at`,
      [tenantId]
    ),
    pool.query<{ channel: string; sender: string }>(`SELECT channel, sender FROM tenant_messaging_senders WHERE tenant_id = $1 ORDER BY created_at`, [tenantId]),
  ])
  const c = counts.rows[0] ?? {}
  const goes = {
    sites: sites.rows.map(s => ({ slug: s.slug, host: showcaseHost(s.slug), domains: s.domains ?? [], enquiries: num(s.enquiries) })),
    subscriptions: num(c.subscriptions),
    keys: num(c.keys),
    logins: num(c.logins),
    templates: num(c.templates),
    numbers: senders.rows.map(s => `${s.channel}: ${s.sender}`),
    messages: num(c.messages),
    documents: num(c.documents),
  }
  // The papers stay with a kept record; with a record that goes they go too.
  const stays = { invoices: num(c.invoices), invoicedInr: money(c.invoiced), payments: num(c.payments), paidInr: money(c.paid), domains: num(c.domains), papers: num(c.papers) }
  const walletInr = money(c.wallet)
  const recordGoes = stays.invoices + stays.payments + stays.domains === 0 && walletInr === 0
  const closed = t.status === 'terminated'
  const left = goes.sites.length + goes.subscriptions + goes.keys + goes.logins + goes.templates + goes.numbers.length + goes.messages + goes.documents
  return {
    id: t.id,
    slug: t.slug,
    name: t.display_name,
    status: t.status,
    services: t.service_types ?? [],
    blocker: deleteBlocker(t),
    closed,
    goes,
    stays,
    walletInr,
    recordGoes,
    pending: !closed || left > 0 || recordGoes,
  }
}

/** For the purge route: a customer without a store whose purge would erase invoices, payments, money or domains. */
export async function purgeWouldErase(tenantId: string): Promise<boolean> {
  const p = await deletePreview(tenantId)
  return !!p && p.blocker !== 'store' && !p.recordGoes
}

type Q = ReturnType<typeof controlPlanePool>

// Each step: what it removed, by name. Re-running one that already ran removes nothing more.
type Payer = { email: string; name?: string | null }
const STEPS: Record<DeleteStep, (pool: Q, tenantId: string, payer: Payer, recordGoes: boolean) => Promise<Record<string, number>>> = {
  // Off first, so nothing is served or charged while the rest runs.
  close: async (pool, id) => {
    const r = await pool.query(
      `UPDATE tenants SET status = 'terminated', store_request = NULL, ad_free_renew = false, messaging_addon_renew = false, updated_at = now()
        WHERE id = $1 AND (status <> 'terminated' OR store_request IS NOT NULL OR ad_free_renew OR messaging_addon_renew)`,
      [id]
    )
    // A bought domain stays the customer's until it expires; it is no longer renewed on our side.
    const d = await pool.query(`UPDATE tenant_domain_orders SET auto_renew = false, updated_at = now() WHERE tenant_id = $1 AND auto_renew`, [id])
    return { closed: r.rowCount ?? 0, domainRenewalsStopped: d.rowCount ?? 0 }
  },
  // No further charges: unpaid checkouts are dropped, the subscription ends at its cycle end, trial and wallet-paid lines
  // end now. One whose payment failed (halted, or pending while its charge is retried) is cancelled at Razorpay at once,
  // also when cancelAll just set it to end at its cycle end; a refusal stops the step, so pressing Delete again retries it.
  billing: async (pool, id, payer) => {
    const abandoned = await abandonPending(id)
    const open = await pool.query(`SELECT 1 FROM billing_lines WHERE tenant_id = $1 AND status IN ('trial', 'awaiting_payment', 'active') LIMIT 1`, [id])
    if (open.rowCount) await cancelAll(id, payer)
    const trials = await pool.query(`UPDATE billing_lines SET status = 'ended', ends_at = COALESCE(ends_at, now()), updated_at = now() WHERE tenant_id = $1 AND status = 'trial'`, [id])
    const legacy = await pool.query(`UPDATE billing_lines SET status = 'ended', ends_at = COALESCE(ends_at, now()) WHERE tenant_id = $1 AND status = 'legacy_wallet'`, [id])
    const unpaid = await pool.query<{ id: string; razorpay_subscription_id: string }>(
      `SELECT id, razorpay_subscription_id FROM billing_subscriptions WHERE tenant_id = $1 AND status IN ('halted', 'pending')`,
      [id]
    )
    for (const s of unpaid.rows) {
      await cancelSubscription(s.razorpay_subscription_id, { cancelAtCycleEnd: false })
      // As the cancellation's webhook leaves it, so a second run doesn't ask Razorpay again.
      await pool.query(`UPDATE billing_subscriptions SET status = 'cancelled', is_current = false, updated_at = now() WHERE id = $1`, [s.id])
    }
    return {
      checkoutsDropped: abandoned,
      subscriptionEnded: open.rowCount ? 1 : 0,
      unpaidCancelled: unpaid.rows.length,
      trialLinesEnded: trials.rowCount ?? 0,
      walletLinesEnded: legacy.rowCount ?? 0,
    }
  },
  // The sites and their addresses: site-{slug} is free again, own domains stop pointing here. Leads, versions, visits
  // and preview links are named too: live may lack the foreign keys that take them along.
  sites: async (pool, id) => {
    const r = await pool.query(
      `WITH s AS (SELECT id FROM showcase_sites WHERE tenant_id = $1),
            d AS (DELETE FROM tenant_custom_domains WHERE showcase_site_id IN (SELECT id FROM s) RETURNING 1),
            tr AS (DELETE FROM showcase_translations WHERE site_id IN (SELECT id FROM s) RETURNING 1),
            st AS (DELETE FROM site_studio_sessions WHERE site_id IN (SELECT id FROM s) RETURNING 1),
            l AS (DELETE FROM showcase_leads WHERE site_id IN (SELECT id FROM s)),
            v AS (DELETE FROM showcase_site_revisions WHERE site_id IN (SELECT id FROM s)),
            p AS (DELETE FROM showcase_preview_tokens WHERE site_id IN (SELECT id FROM s)),
            e AS (DELETE FROM showcase_events WHERE site_id IN (SELECT id FROM s)),
            vs AS (DELETE FROM showcase_sessions WHERE site_id IN (SELECT id FROM s)),
            x AS (DELETE FROM showcase_sites WHERE id IN (SELECT id FROM s) RETURNING 1)
       SELECT (SELECT count(*) FROM x) AS sites, (SELECT count(*) FROM d) AS domains`,
      [id]
    )
    return { sites: num(r.rows[0]?.sites), domains: num(r.rows[0]?.domains) }
  },
  // Keys are revoked, not deleted: a key that comes back reads as revoked. Stored logins of connected services go.
  keys: async (pool, id) => {
    const a = await pool.query(`UPDATE api_keys SET status = 'revoked', revoked_at = COALESCE(revoked_at, now()) WHERE tenant_id = $1 AND status <> 'revoked'`, [id])
    const b = await pool.query(`UPDATE admin_api_tokens SET status = 'revoked' WHERE tenant_id = $1 AND status IN ('pending', 'active')`, [id])
    const c = await pool.query(`DELETE FROM tenant_integration_credentials WHERE tenant_id = $1`, [id])
    const d = await pool.query(`DELETE FROM tenant_social_accounts WHERE tenant_id = $1`, [id])
    return { keys: (a.rowCount ?? 0) + (b.rowCount ?? 0), logins: (c.rowCount ?? 0) + (d.rowCount ?? 0) }
  },
  templates: async (pool, id) => {
    const r = await pool.query(
      `WITH a AS (DELETE FROM template_asset WHERE tenant_id = $1), v AS (DELETE FROM template_variable WHERE tenant_id = $1),
            vr AS (DELETE FROM template_variant WHERE tenant_id = $1), t AS (DELETE FROM template WHERE tenant_id = $1 RETURNING 1),
            f AS (DELETE FROM template_family WHERE tenant_id = $1)
       SELECT count(*) AS n FROM t`,
      [id]
    )
    return { templates: num(r.rows[0]?.n) }
  },
  // The numbers bound to it, with their stored credentials. The numbers themselves stay with the platform.
  numbers: async (pool, id) => {
    const r = await pool.query(`DELETE FROM tenant_messaging_senders WHERE tenant_id = $1`, [id])
    await pool.query(`DELETE FROM sms_dlt WHERE tenant_id = $1`, [id])
    return { numbers: r.rowCount ?? 0 }
  },
  // What its customers' messages and documents held (names, numbers, addresses). Usage and its cost stay in the ledger.
  data: async (pool, id) => {
    const r = await pool.query(
      `WITH bi AS (DELETE FROM bulk_job_items WHERE tenant_id = $1), b AS (DELETE FROM bulk_jobs WHERE tenant_id = $1),
            md AS (DELETE FROM message_dispatch WHERE tenant_id = $1), sl AS (DELETE FROM short_link WHERE tenant_id = $1),
            m AS (DELETE FROM messages WHERE tenant_id = $1 RETURNING 1), ms AS (DELETE FROM messaging_tenant_settings WHERE tenant_id = $1),
            d AS (DELETE FROM documents WHERE tenant_id = $1 RETURNING 1), ds AS (DELETE FROM document_settings WHERE tenant_id = $1),
            dq AS (DELETE FROM document_sequences WHERE tenant_id = $1)
       SELECT (SELECT count(*) FROM m) AS messages, (SELECT count(*) FROM d) AS documents`,
      [id]
    )
    return { messages: num(r.rows[0]?.messages), documents: num(r.rows[0]?.documents) }
  },
  // Nothing has to be kept: the closed record goes as well (purgeTenant; the owner's account stays).
  record: async (_pool, id, _payer, recordGoes): Promise<Record<string, number>> => {
    if (!recordGoes) return {}
    const r = await purgeTenant(id)
    if (!r.ok) throw new Error(r.error || 'purge refused')
    return { record: 1 }
  },
}

/**
 * Delete a pay-per-use customer. `walletAckInr` must name the wallet's balance when there is money in it (the dialog's
 * own tick), so a stale dialog can't acknowledge another amount. Logged at the start, at the end and where it stops.
 */
export async function deleteCustomer(tenantId: string, opts: { actor: DeleteActor; walletAckInr?: number | null; request?: Pick<Request, 'headers'> | null }): Promise<DeleteResult> {
  const before = await deletePreview(tenantId)
  if (!before) return { ok: false, error: 'notFound' }
  if (before.blocker) return { ok: false, error: 'blocked', blocker: before.blocker }
  if (before.walletInr > 0 && money(opts.walletAckInr) !== before.walletInr) return { ok: false, error: 'walletNotAcknowledged' }

  const owner = (await getTenantOwners(tenantId).catch(() => []))[0]
  // Only ending a subscription is asked of Razorpay here, which reads no payer.
  const payer: Payer = { email: owner?.email || opts.actor.email || '', name: owner?.name ?? null }
  const audit = (summary: string, metadata: Record<string, unknown>) =>
    controllerAudit({ actorId: opts.actor.id, actorEmail: opts.actor.email, action: 'delete', entityType: 'tenant', entityId: tenantId, summary, metadata: { slug: before.slug, ...metadata }, request: opts.request ?? null })

  await audit(`${before.closed ? 'Resumed deleting' : 'Started deleting'} ${before.slug}`, { phase: 'start', goes: before.goes, stays: before.stays, walletInr: before.walletInr, recordGoes: before.recordGoes })
  const pool = controlPlanePool()
  const done: DeleteStep[] = []
  const removed: Record<string, number> = {}
  for (const step of DELETE_STEPS) {
    try {
      Object.assign(removed, await STEPS[step](pool, tenantId, payer, before.recordGoes))
      done.push(step)
    } catch (e) {
      const message = String((e as Error)?.message || e).slice(0, 300)
      await audit(`Deleting ${before.slug} stopped at ${step}`, { phase: 'stopped', step, error: message, done, removed })
      return { ok: false, error: 'stepFailed', step, message, steps: done }
    }
  }
  await audit(`Deleted ${before.slug}`, { phase: 'done', removed, walletInr: before.walletInr, recordRemoved: before.recordGoes })
  return { ok: true, steps: done, removed, recordRemoved: before.recordGoes }
}
