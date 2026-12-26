import { getTranslations } from 'next-intl/server'
import { queryMany } from '@/lib/shared/db'
import OpsEmailCard, { type OpsEmailAdmin } from '@/components/admin/site-controls/OpsEmailCard'
import { loadOpsEmail } from '@/lib/shared/ops-email'
import { OPS_ATTACHMENTS, OPS_SECTIONS, OPS_SECTION_IDS } from '@/lib/shared/ops-email-config'
import { planGate } from '@/lib/auth/plan-gate'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'

// The daily email card: its settings, the admins it can go to, and what the plan leaves locked (with the plan that has it).
async function loadOpsEmailCard() {
  const [{ cfg, planHas }, admins, tenantId] = await Promise.all([
    loadOpsEmail(),
    queryMany<OpsEmailAdmin>(
      `SELECT a.id::text, TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS name, u.email, a.role
         FROM admins a JOIN users u ON u.id = a.user_id
        WHERE a.is_active = TRUE AND u.email IS NOT NULL ORDER BY u.first_name, u.email`
    ),
    resolveTenantId().catch(() => null),
  ])
  const t = await getTranslations('admin.core')
  const lockLabel = async (scope: string | null | undefined) => {
    if (!scope || planHas(scope) || !tenantId) return null
    const plan = (await planGate(tenantId, scope)).upgradeRequired
    return plan ? t('siteControls.dailyEmail.planLock', { plan: `${plan[0].toUpperCase()}${plan.slice(1)}` }) : t('siteControls.dailyEmail.notInPlan')
  }
  const lockedSections: Record<string, string> = {}
  for (const id of OPS_SECTION_IDS) {
    const l = await lockLabel((OPS_SECTIONS[id] as { scope?: string }).scope)
    if (l) lockedSections[id] = l
  }
  const lockedAttachments: Record<string, string> = {}
  for (const k of Object.keys(OPS_ATTACHMENTS) as Array<keyof typeof OPS_ATTACHMENTS>) {
    const l = await lockLabel(OPS_ATTACHMENTS[k].scope)
    if (l) lockedAttachments[k] = l
  }
  return { cfg, admins, lockedSections, lockedAttachments }
}

// Settings → Daily email: the staff ops digest (moved from Site Controls; same settings:write gate, via the hub tab).
export default async function DailyEmailPanel() {
  const opsEmail = await loadOpsEmailCard()
  return (
    <div className="p-4 sm:p-6 space-y-6 max-md:space-y-4">
      <OpsEmailCard
        initial={opsEmail.cfg}
        admins={opsEmail.admins}
        lockedSections={opsEmail.lockedSections}
        lockedAttachments={opsEmail.lockedAttachments}
      />
    </div>
  )
}
