import type { AdminJWTPayload } from '@/lib/auth/jwt'
import { controlPlanePool } from '@/lib/tenant-registry'
import { runChange, type ChangeOutcome, type ChangeSpec } from '@/lib/channels/change-log'
import type { ChangeActor } from '@/lib/channels/types'
import { PLATFORM_TENANT_ID } from '@/lib/import/jobs'
import { isControllerHost } from '@/lib/tenancy/admin-host'
import { controllerBaseUrl } from '@/lib/controller-auth/emails'
import { tenantAdminBase } from '@/lib/integrations/oauth'
import type { AdminOAuthState } from '@/lib/shared/oauth-state'
import { ECOM_SOCIAL_OWNER } from '@/lib/social/owner-id'
import { MetaApiError, metaAdsTenantKey } from './client'

// Whose Meta ad account a caller works with: a store's own (tenant key; the flagship's is PLATFORM_TENANT_ID) or
// ecom.jeffistores.in's, which only a controller member reaches and which never touches the store's mads_* tables.

export const ECOM_META_ADS_PATH = '/marketing/meta-ads'

export const isEcomMetaAds = (owner: string | null | undefined) => owner === ECOM_SOCIAL_OWNER

/** Credential key for a caller: ecom for a controller member, else the store's key. */
export async function metaAdsOwner(admin: Pick<AdminJWTPayload, 'controller'> | { controller?: unknown }): Promise<string> {
  return admin.controller ? ECOM_SOCIAL_OWNER : metaAdsTenantKey()
}

/** scheduled_social_posts.tenant_id (null = flagship) to a Meta Ads key. */
export const metaAdsKeyOfSocial = (socialOwner: string | null): string => socialOwner ?? PLATFORM_TENANT_ID

/** A Meta Ads key to scheduled_social_posts.tenant_id. */
export const socialOwnerOfMetaAds = (owner: string): string | null => (owner === PLATFORM_TENANT_ID ? null : owner)

/** Ecom changes reach Meta only with ECOM_META_ADS_WRITES=live; otherwise they are validated and logged. */
export const ecomMetaAdsWriteMode = (): 'live' | 'validate' => (process.env.ECOM_META_ADS_WRITES === 'live' ? 'live' : 'validate')

export type MetaChangeOutcome<T> = ChangeOutcome<T> & { validated?: boolean }
export type MetaChangeRunner = <T>(spec: ChangeSpec<T>, actor: ChangeActor, preview: boolean) => Promise<MetaChangeOutcome<T>>

const uuid = (v: string | null | undefined) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null)

async function logEcom(
  spec: ChangeSpec<unknown>,
  actor: ChangeActor,
  status: 'applied' | 'failed' | 'rejected' | 'validated',
  result: unknown,
  error: string | null,
  fbtraceId: string | null
): Promise<void> {
  try {
    await controlPlanePool().query(
      `INSERT INTO ecom_meta_ads_change_log (controller_user_id, actor_email, action, entity_type, entity_id, summary, request, status, result, error, fbtrace_id)
       VALUES ($1::uuid, $2, $3, $4, $5, $6, $7::jsonb, $8, $9::jsonb, $10, $11)`,
      [
        uuid(actor.adminId),
        actor.email ?? null,
        spec.action,
        spec.entityType,
        spec.entityId ?? null,
        spec.summary.slice(0, 2000),
        JSON.stringify({ before: spec.before ?? null, after: spec.after ?? null }),
        status,
        result == null ? null : JSON.stringify(result),
        error ? error.slice(0, 2000) : null,
        fbtraceId,
      ]
    )
  } catch (e) {
    console.error('[ecom-meta-ads] change log write failed', e)
  }
}

async function runEcom<T>(spec: ChangeSpec<T>, actor: ChangeActor, preview: boolean): Promise<MetaChangeOutcome<T>> {
  // Validation and preview never apply; only a live, non-preview run does.
  const validateOnly = preview || ecomMetaAdsWriteMode() !== 'live'
  if (validateOnly) {
    const out = await runChange(spec, actor, true)
    if (preview) return out
    await logEcom(spec, actor, out.ok ? 'validated' : 'rejected', null, out.ok ? null : out.problems.join('; '), null)
    return { ...out, validated: out.ok }
  }
  let problems: string[] = []
  try {
    problems = (await spec.validate?.()) ?? []
  } catch (e) {
    problems = [(e as Error)?.message ?? String(e)]
  }
  const base = { preview: false, summary: spec.summary, before: spec.before, after: spec.after, problems }
  if (problems.length) {
    await logEcom(spec, actor, 'rejected', null, problems.join('; '), null)
    return { ...base, ok: false }
  }
  try {
    const result = await spec.apply()
    await logEcom(spec, actor, 'applied', result, null, null)
    return { ...base, ok: true, result }
  } catch (e) {
    const msg = (e as Error)?.message ?? String(e)
    await logEcom(spec, actor, 'failed', null, msg, e instanceof MetaApiError ? e.fbtraceId ?? null : null)
    return { ...base, ok: false, problems: [msg] }
  }
}

/** Runs a change for an owner: a store through runChange (channel_change_log), ecom through its own log. */
export function metaChangeRunner(owner: string): MetaChangeRunner {
  return (spec, actor, preview) => (isEcomMetaAds(owner) ? runEcom(spec, actor, preview) : runChange(spec, actor, preview))
}

/** The controller page an ecom Meta Ads sign-in returns to: the origin it started on when that is the controller. */
function ecomReturn(returnBase: string | undefined): string {
  let base = controllerBaseUrl()
  try {
    if (returnBase && isControllerHost(new URL(returnBase).hostname)) base = new URL(returnBase).origin
  } catch {}
  return `${base}${ECOM_META_ADS_PATH}`
}

/** Where a Meta Ads OAuth callback returns: the controller page for ecom, else the store's Meta Ads page. */
export async function metaAdsCallbackPage(state: AdminOAuthState | null): Promise<string> {
  return isEcomMetaAds(state?.tenantId) ? ecomReturn(state?.returnBase) : `${await tenantAdminBase(state)}/meta-ads`
}
