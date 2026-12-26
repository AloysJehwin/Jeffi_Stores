import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { localizedNavLabel } from '@/lib/admin/nav-i18n'
import PlanLockedState from '@/components/admin/plan-locked/PlanLockedState'
import { ADMIN_SCOPES, isPlatformOwner } from '@/lib/auth/scopes'
import { planGate } from '@/lib/auth/plan-gate'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { humanisePlan, lockedBenefits, lockedFeatureName, planUpgradeUrl } from '@/lib/admin/plan-locked'
import { salesChannels } from '@/lib/marketplace/channels'
import { resolveTenant } from '@/lib/tenancy/tenant-context'

export const dynamic = 'force-dynamic'

// Scope families that share one set of benefit lines.
const SHARED_BENEFITS: Record<string, string> = {
  google_ads: 'ads', meta_ads: 'ads', amazon_ads: 'ads',
  ...Object.fromEntries(salesChannels().map(c => [c.id, 'channels'])),
}
const camel = (key: string) => key.replace(/[:_](\w)/g, (_, c: string) => c.toUpperCase())

// Middleware rewrites a plan-locked page here (x-plan-locked-scope = its scope, x-pathname = the URL the user opened).
export default async function PlanLockedPage() {
  const h = await headers()
  const scope = h.get('x-plan-locked-scope')
  if (!scope) notFound()
  const tenant = await resolveTenant().catch(() => null)
  const gate = tenant ? await planGate(tenant.tenantId, scope).catch(() => null) : null
  const owner = isPlatformOwner(h.get('x-user-role') || '')
  const t = await getTranslations('admin.core')
  // The English data stands in where there is no message.
  // i18n-keys: admin.core.scopes.*
  // i18n-keys: admin.core.planLocked.benefits.*
  const word = (key: string, english: string) => (t.has(key) ? t(key) : english)
  const about = ADMIN_SCOPES.find(s => s.key === scope)?.description
  const family = scope.split(':')[0]
  const copy = SHARED_BENEFITS[family] ?? camel(family)
  return (
    <PlanLockedState
      feature={localizedNavLabel(t, lockedFeatureName(h.get('x-pathname') || '', scope))}
      description={about ? word(`scopes.${camel(scope)}.description`, about) : t('planLocked.notInPlanDescription')}
      benefits={lockedBenefits(scope).map((english, i) => word(`planLocked.benefits.${copy}.b${i + 1}`, english))}
      planName={humanisePlan(gate?.upgradeRequired)}
      upgradeUrl={owner ? planUpgradeUrl(ecomOrigin(), tenant?.slug) : null}
    />
  )
}
