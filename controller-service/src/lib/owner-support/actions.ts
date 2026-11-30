import 'server-only'
import { controlPlanePool, getProvisioningJob, resumeProvisioningJob } from '@/lib/tenant-registry'
import { sendKycApprovedEmail, sendStoreLiveEmail } from '@/lib/shared/ecom-emails'
import { advanceProvisioningJob } from '@controller/lib/provisioning/steps'
import { LEGACY_STEP_IDS } from '@controller/lib/provisioning/pipeline'
import { getProvisioningProvider } from '@controller/lib/provisioning'
import { currentSubscription } from '@controller/lib/billing/subscription'
import { MAX_TRIAL_EXTENSION_DAYS, type ResendableEmail } from './types'

// Tenant 360 actions. Each returns a sentence for the operator; the route audits it. They reuse what the ecom
// pages already do: the owner emails from ecom-emails, the provisioning resume of /customers/[id]/retry.

export type ActionResult = { ok: true; message: string; detail?: Record<string, unknown> } | { ok: false; message: string }

const pool = () => controlPlanePool()

interface OwnerRow {
  email: string
  name: string | null
  display_name: string
  slug: string
  plan: string | null
  status: string
  service_types: string[] | null
  kyc_status: string | null
}

async function ownerRow(tenantId: string): Promise<OwnerRow | null> {
  const r = await pool().query(
    `SELECT o.email, o.name, t.display_name, t.slug, p.slug AS plan, t.status, t.service_types, k.status AS kyc_status
       FROM tenants t
       JOIN owner_tenants ot ON ot.tenant_id = t.id
       JOIN owners o ON o.id = ot.owner_id
       LEFT JOIN plans p ON p.id = t.plan_id
       LEFT JOIN tenant_kyc k ON k.tenant_id = t.id
      WHERE t.id = $1 ORDER BY ot.created_at LIMIT 1`,
    [tenantId]
  )
  return r.rows[0] ?? null
}

/** Whether each owner email can go out now, and why not. */
export function emailAvailability(o: Pick<OwnerRow, 'status' | 'service_types' | 'kyc_status'> | null): { kind: ResendableEmail; available: boolean; reason: string | null }[] {
  const isStore = (o?.service_types ?? ['store']).includes('store')
  return [
    {
      kind: 'welcome',
      available: !!o && isStore && o.status === 'active',
      reason: !o ? 'No owner on this store' : !isStore ? 'Not a store workspace' : o.status !== 'active' ? 'The store is not live yet' : null,
    },
    {
      kind: 'verification',
      available: !!o && o.kyc_status === 'approved',
      reason: !o ? 'No owner on this store' : o.kyc_status !== 'approved' ? 'The application is not approved' : null,
    },
  ]
}

export async function emailOptions(tenantId: string) {
  return emailAvailability(await ownerRow(tenantId).catch(() => null))
}

export async function resendOwnerEmail(tenantId: string, kind: ResendableEmail): Promise<ActionResult> {
  const o = await ownerRow(tenantId)
  const why = emailAvailability(o).find(e => e.kind === kind)!
  if (!o || !why.available) return { ok: false, message: why.reason ?? 'Not available' }
  const owner = { email: o.email, name: o.name }
  if (kind === 'welcome') {
    await sendStoreLiveEmail(owner, { display_name: o.display_name, slug: o.slug, plan: o.plan })
    return { ok: true, message: `Welcome email sent to ${o.email}`, detail: { to: o.email } }
  }
  // Approved and still waiting on the first payment: the same checkout link as at approval.
  const sub = await currentSubscription(tenantId).catch(() => null)
  const checkout = o.status === 'awaiting_payment' || o.status === 'pending_approval' ? sub?.checkoutUrl ?? null : null
  await sendKycApprovedEmail(owner, { display_name: o.display_name, slug: o.slug }, checkout)
  return { ok: true, message: `Verification email sent to ${o.email}${checkout ? ' with the payment link' : ''}`, detail: { to: o.email, withCheckout: !!checkout } }
}

/** Resume a failed provisioning job from where it stopped (or an earlier step), like the store detail page's Retry. */
export async function retryProvisioning(tenantId: string, fromStep?: string): Promise<ActionResult> {
  const resumed = await resumeProvisioningJob(tenantId, { fromStep, legacySteps: LEGACY_STEP_IDS })
  if (!resumed.ok) return { ok: false, message: resumed.detail || 'Provisioning could not be resumed' }
  const queued = await getProvisioningJob(tenantId)
  if (queued) await advanceProvisioningJob(queued, getProvisioningProvider()).catch(() => {})
  const job = await getProvisioningJob(tenantId)
  return {
    ok: true,
    message: `Provisioning resumed from ${resumed.resumedFrom}${job?.status ? ` (now ${job.status}${job.step ? ` at ${job.step}` : ''})` : ''}`,
    detail: { resumedFrom: resumed.resumedFrom, jobStatus: job?.status ?? null, step: job?.step ?? null },
  }
}

const COVERING = ['authenticated', 'active', 'pending']

/**
 * Push a trial's end back. Only a trial not yet on a live autopay subscription: Razorpay's first charge date can't move
 * from here. The billing sweep's reminder runs again before the new end; a Showcase site's own trial moves with it.
 */
export async function extendTrial(tenantId: string, lineId: string, days: number): Promise<ActionResult> {
  if (!Number.isInteger(days) || days < 1 || days > MAX_TRIAL_EXTENSION_DAYS) return { ok: false, message: `Extend by 1 to ${MAX_TRIAL_EXTENSION_DAYS} days` }
  const r = await pool().query(
    `SELECT l.id, l.kind, l.ref, l.status, l.trial_ends_at, b.status AS sub_status
       FROM billing_lines l LEFT JOIN billing_subscriptions b ON b.id = l.subscription_id
      WHERE l.id = $1 AND l.tenant_id = $2`,
    [lineId, tenantId]
  )
  const line = r.rows[0]
  if (!line) return { ok: false, message: 'No such billing line on this store' }
  if (line.status !== 'trial') return { ok: false, message: 'That line is not on a trial' }
  if (line.sub_status && COVERING.includes(line.sub_status)) return { ok: false, message: 'The trial is on an autopay subscription; its first charge date is set at Razorpay' }
  const from = line.trial_ends_at
  const u = await pool().query(
    `UPDATE billing_lines SET trial_ends_at = GREATEST(COALESCE(trial_ends_at, now()), now()) + make_interval(days => $2::int),
            last_notice = NULL, updated_at = now()
      WHERE id = $1 AND status = 'trial' RETURNING trial_ends_at`,
    [lineId, days]
  )
  const until: Date | undefined = u.rows[0]?.trial_ends_at
  if (!until) return { ok: false, message: 'The trial changed meanwhile; reload and try again' }
  if (line.kind === 'showcase_site' && line.ref) {
    await pool()
      .query(
        `UPDATE showcase_sites SET trial_ends_at = $3, paid_until = GREATEST(COALESCE(paid_until, $3), $3), updated_at = now() WHERE id::text = $1 AND tenant_id = $2`,
        [line.ref, tenantId, until]
      )
      .catch(() => {})
  }
  const day = new Date(until).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
  return { ok: true, message: `Trial extended by ${days} day${days === 1 ? '' : 's'}, to ${day}`, detail: { lineId, kind: line.kind, from, to: until, days } }
}
