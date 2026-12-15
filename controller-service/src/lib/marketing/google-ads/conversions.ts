import { controlPlanePool } from '@/lib/tenant-registry'
import type { GoogleAdsClient } from '@/lib/google-ads/client'
import { listConversionActions, readTrackingSettings } from '@/lib/google-ads/conversions/actions'
import type { ChangeActor } from '@/lib/google-ads/mutate'
import { ACTION_DEFS, ECOM_CONVERSION_ACTIONS, conversionActionCreates, ensureEcomConversionActions, type EcomConversionAction } from '@controller/lib/google-ads/ecom-conversions'
import { ecomAdsClient, type WriteMode } from './account'
import { logEcomChange } from './change-log'

// Conversion tracking for ecom's account: the sign-up / Showcase / paid-plan queue (owner_conversion_uploads, filled by
// the signup, publish and billing hooks) and the three import actions it needs in Google Ads.

export interface QueueStats {
  action: EcomConversionAction
  pending: number
  uploaded: number
  failed: number
  lastUploadAt: string | null
  lastError: string | null
}

export interface ActionStatus {
  action: EcomConversionAction
  category: string
  primary: boolean
  /** In the account (or its conversion customer) as an enabled import action. */
  present: boolean
  resourceName: string | null
}

export async function conversionQueueStats(): Promise<QueueStats[]> {
  const r = await controlPlanePool().query(
    `SELECT action,
            COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
            COUNT(*) FILTER (WHERE status = 'uploaded')::int AS uploaded,
            COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
            MAX(uploaded_at) AS last_upload_at,
            (ARRAY_AGG(last_error ORDER BY updated_at DESC) FILTER (WHERE last_error IS NOT NULL))[1] AS last_error
       FROM owner_conversion_uploads GROUP BY action`
  )
  return ECOM_CONVERSION_ACTIONS.map(action => {
    const x = r.rows.find((row: any) => row.action === action)
    return {
      action,
      pending: x?.pending ?? 0,
      uploaded: x?.uploaded ?? 0,
      failed: x?.failed ?? 0,
      lastUploadAt: x?.last_upload_at ? new Date(x.last_upload_at).toISOString() : null,
      lastError: x?.last_error ?? null,
    }
  })
}

async function conversionTarget(ads: GoogleAdsClient): Promise<GoogleAdsClient> {
  const settings = await readTrackingSettings(ads).catch(() => null)
  const owner = settings?.conversionCustomer && settings.conversionCustomer !== ads.customerId ? settings.conversionCustomer : null
  return owner ? ads.forCustomer(owner) : ads
}

export async function conversionActionStatus(ads: GoogleAdsClient): Promise<ActionStatus[]> {
  const existing = await listConversionActions(await conversionTarget(ads))
  return ECOM_CONVERSION_ACTIONS.map(action => {
    const a = existing.find(x => x.name === action && x.type === 'UPLOAD_CLICKS' && x.status === 'ENABLED')
    return { action, category: ACTION_DEFS[action].category, primary: ACTION_DEFS[action].primary, present: !!a, resourceName: a?.resourceName ?? null }
  })
}

/** Create the missing import actions; in validate mode only checks that Google would accept them. */
export async function setUpConversionActions(
  actor: ChangeActor,
  deps: { client?: { ads: GoogleAdsClient; writeMode: WriteMode } } = {}
): Promise<{ created: EcomConversionAction[]; validated: EcomConversionAction[] }> {
  const { ads, writeMode } = deps.client ?? (await ecomAdsClient())
  const missing = (await conversionActionStatus(ads)).filter(a => !a.present).map(a => a.action)
  if (!missing.length) return { created: [], validated: [] }
  const meta = {
    action: 'conversion.actions',
    entityType: 'conversion_action',
    entityId: null,
    summary: `Import conversion actions: ${missing.join(', ')}`,
    request: { missing },
  }
  if (writeMode === 'validate') {
    const target = await conversionTarget(ads)
    await target.post('/conversionActions:mutate', { operations: conversionActionCreates(missing), validateOnly: true })
    await logEcomChange({ ...meta, summary: `${meta.summary} (validated only, not created)` }, actor, 'validated', null, null)
    return { created: [], validated: missing }
  }
  const refs = await ensureEcomConversionActions(ads)
  const created = missing.filter(a => refs[a]?.created)
  await logEcomChange(meta, actor, 'applied', { created }, null)
  return { created, validated: [] }
}
