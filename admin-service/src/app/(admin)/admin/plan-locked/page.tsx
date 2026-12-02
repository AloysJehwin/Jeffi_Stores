import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import PlanLockedState from '@/components/admin/plan-locked/PlanLockedState'
import { ADMIN_SCOPES, isPlatformOwner } from '@/lib/auth/scopes'
import { planGate } from '@/lib/auth/plan-gate'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { humanisePlan, lockedBenefits, lockedFeatureName, planUpgradeUrl } from '@/lib/admin/plan-locked'
import { resolveTenant } from '@/lib/tenancy/tenant-context'

export const dynamic = 'force-dynamic'

// Middleware rewrites a plan-locked page here (x-plan-locked-scope = its scope, x-pathname = the URL the user opened).
export default async function PlanLockedPage() {
  const h = await headers()
  const scope = h.get('x-plan-locked-scope')
  if (!scope) notFound()
  const tenant = await resolveTenant().catch(() => null)
  const gate = tenant ? await planGate(tenant.tenantId, scope).catch(() => null) : null
  const owner = isPlatformOwner(h.get('x-user-role') || '')
  return (
    <PlanLockedState
      feature={lockedFeatureName(h.get('x-pathname') || '', scope)}
      description={ADMIN_SCOPES.find(s => s.key === scope)?.description ?? 'This page is not part of your current plan.'}
      benefits={lockedBenefits(scope)}
      planName={humanisePlan(gate?.upgradeRequired)}
      upgradeUrl={owner ? planUpgradeUrl(ecomOrigin(), tenant?.slug) : null}
    />
  )
}
