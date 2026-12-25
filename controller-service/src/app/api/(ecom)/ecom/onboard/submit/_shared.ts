// What a store application does alike in and outside India: route.ts and _abroad.ts share it.
import { NextResponse } from 'next/server'
import type { z } from 'zod'
import { getDraft, markDraftSubmitted, saveDraft } from '@/lib/tenant-registry'
import { sendKycSubmittedEmail } from '@/lib/shared/ecom-emails'
import type { OnboardSchema } from '@controller/lib/catalog/onboard-schema'
import { dedicatedCapacityError } from '@controller/lib/k8s/capacity'
import { computeSpecEnabled, getCatalog, planCompute } from '@controller/lib/compute/catalog'
import { presetSpec } from '@/lib/compute/presets'
import { quoteForPlan } from '@controller/lib/compute/quote'
import type { ComputeSpec } from '@/lib/compute/spec'
import { requestDomain } from '@controller/lib/domains/orders'
import { designSubmitted } from '@controller/lib/site-studio/design-payment'
import { cleanSocials, whatsappDigits } from '@/lib/catalog/store-socials'
import { REVIEW_STEP } from '@controller/app/(ecom)/ecom/onboard/steps'
import { controllerApi } from '@/lib/i18n/api-text'

type Application = z.infer<typeof OnboardSchema>

/**
 * The server size the owner chose (when they may choose), else the plan's floor; Basic is one fixed shape with only its
 * database chosen (on the server or RDS). A response when the size can't be had.
 */
export async function chooseCompute(d: Pick<Application, 'planSlug' | 'compute'>): Promise<ComputeSpec | NextResponse> {
  const plan = await planCompute(d.planSlug)
  if (!plan) return NextResponse.json({ error: await controllerApi('unknownPlan') }, { status: 400 })
  const compute: ComputeSpec =
    d.planSlug === 'basic'
      ? computeSpecEnabled() && d.compute?.db.mode === 'dedicated'
        ? { ...presetSpec('basic'), db: d.compute.db }
        : presetSpec('basic')
      : computeSpecEnabled() && d.compute
        ? d.compute
        : presetSpec(plan.minPreset ?? plan.defaultPreset ?? 'small')
  if (computeSpecEnabled()) {
    const q = await quoteForPlan(compute, plan, await getCatalog())
    if (!q.validation.ok) return NextResponse.json({ error: q.validation.errors[0] ?? 'Choose a server size.' }, { status: 400 })
    if (q.capacityError) return NextResponse.json({ error: q.capacityError, code: 'capacity' }, { status: 409 })
  } else {
    const capacityError = await dedicatedCapacityError(d.planSlug)
    if (capacityError) return NextResponse.json({ error: capacityError, code: 'capacity' }, { status: 409 })
  }
  return compute
}

/** The Store step's site details as tenant_kyc.store_profile keeps them (the schema checked each); null when none. */
export function storeProfile(d: Pick<Application, 'tagline' | 'about' | 'contact' | 'socials'>) {
  const c = d.contact ?? {}
  const socials = cleanSocials(d.socials)
  const profile = Object.fromEntries(
    Object.entries({
      tagline: d.tagline,
      about: d.about,
      phone: c.phone,
      whatsapp: whatsappDigits(c.whatsapp) || undefined,
      email: c.email,
      address: c.address,
      city: c.city,
      state: c.state,
      pincode: c.pincode,
    }).filter(([, v]) => !!v)
  ) as Record<string, string>
  return Object.keys(socials).length ? { ...profile, socials } : Object.keys(profile).length ? profile : null
}

/** Once the application is saved: the domain, the draft, the owner's email, and the answer the wizard reads. */
export async function finishApplication(
  owner: { id: string; email: string },
  d: Pick<Application, 'domain' | 'restore' | 'restorePreviousData' | 'warehouse' | 'ownerName'>,
  upgrade: boolean,
  result: { tenantId: string; slug: string },
  abroad = false
): Promise<NextResponse> {
  // 3c. The domain the owner chose: bought from the wallet once the store is approved. Never blocks the application.
  let domainError: string | undefined
  if (d.domain) {
    const r = await requestDomain({ tenantId: result.tenantId, domain: d.domain.name, contact: d.domain.contact }).catch(e => ({ ok: false as const, error: String(e?.message || e) }))
    if (!r.ok) domainError = r.error
  }

  // 4. Persist restore intent (if any) into the draft, then mark submitted. The
  //    provision step reads this to decide whether to restore the owner's prior backup.
  // An upgrade's warehouse lives on the draft too: approval reads it for the Route linked account.
  // `restore` names one of the owner's archives and the items to bring back; it is checked against
  // that archive (owner, expiry, what it kept) when provisioning reads it.
  const restore = d.restore && (d.restore.database || d.restore.media || d.restore.config) ? d.restore : null
  {
    // Always rewritten: a restore choice left on the draft by an earlier application must not apply to this one.
    const { restore: _oldRestore, restorePreviousData: _oldFlag, ...existing } = ((await getDraft(owner.id))?.data ?? {}) as Record<string, any>
    await saveDraft(owner.id, REVIEW_STEP, {
      ...existing,
      stepId: 'review',
      ...(d.restorePreviousData ? { restorePreviousData: true } : {}),
      ...(restore ? { restore } : {}),
      ...(upgrade && d.warehouse ? { wh: { ...existing.wh, ...d.warehouse } } : {}),
    })
  }
  await markDraftSubmitted(owner.id)

  // 4a. The site design paid for in Your site gets its tax invoice, now that its buyer's details are saved.
  await designSubmitted(owner.id, result.tenantId).catch(e => console.warn('[onboard] site design not settled', (e as Error)?.message || e))

  // 5. Notify owner + platform admin.
  sendKycSubmittedEmail({ email: owner.email, name: d.ownerName }, abroad).catch(() => {})

  return NextResponse.json({
    ok: true,
    tenantId: result.tenantId,
    slug: result.slug,
    status: 'pending_approval',
    ...(domainError ? { domainError } : {}),
  })
}
