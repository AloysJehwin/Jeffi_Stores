import { queryOne } from '@/lib/shared/db'
import { certStatus, getAllAdmins, overlayPortalState } from '@/lib/auth/team-members'
import { ExportButton } from '@/components/admin/export/ExportButton'
import CreateAdminForm from '@/components/admin/CreateAdminForm'
import TeamTable from './TeamTable'
import { Card } from '@/components/admin/kit/layout'
import TeamTabs from './TeamTabs'
import { Suspense } from 'react'
import { ChevronRight } from 'lucide-react'
import { headers } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import { ADMIN_SCOPES, hasScope, assignableScopes } from '@/lib/auth/scopes'
import { redirect } from 'next/navigation'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import SettingsHub from '@/components/admin/SettingsHub'

async function getAdminInfo(adminId: string) {
  return queryOne(
    `SELECT a.id, a.role, a.scopes, a.created_at, a.last_login,
      u.first_name, u.last_name,
      COALESCE(NULLIF(TRIM(u.first_name || ' ' || u.last_name), ''), u.email) AS username
     FROM admins a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.id = $1`,
    [adminId]
  )
}

/** Team Members tab of the Settings hub. */
export default async function TeamPanel() {
  const headersList = await headers()
  const adminId = headersList.get('x-user-id') || ''
  const host = await getHost()
  // Control-plane scopes live in the controller, never here. On a tenant the list narrows
  // again to what its plan actually sells, so nobody is offered a scope the gate would refuse.
  const tenantId = headersList.get('x-tenant-id')
  let visibleScopes = assignableScopes(false)
  let planSlug: string | null = null
  if (tenantId) {
    const { getTenantPlan } = await import('@/lib/auth/plan-gate')
    const { plan, scopes } = await getTenantPlan(tenantId)
    planSlug = plan
    if (scopes.size > 0) visibleScopes = visibleScopes.filter(s => scopes.has(s.key))
  }
  const allowedScopeKeys = visibleScopes.map(s => s.key)
  const adminInfo = await getAdminInfo(adminId)
  let sessionScopes: string[] = []
  try {
    sessionScopes = JSON.parse(headersList.get('x-user-scopes') || '[]')
  } catch {}
  if (!hasScope(headersList.get('x-user-role') || '', sessionScopes, 'team:read')) redirect(ap('/admin/settings', host))

  const allAdmins = await getAllAdmins()
  await overlayPortalState(allAdmins as any[])

  const t = await getTranslations('admin.core')
  // The catalogue's English stands in for a scope or group with no message yet.
  // i18n-keys: admin.core.scopes.*
  const word = (key: string, english: string) => (t.has(`scopes.${key}`) ? t(`scopes.${key}`) : english)
  const scopeId = (key: string) => key.replace(/[:_](\w)/g, (_, c) => c.toUpperCase())
  const scopeLabels: Record<string, string> = {}
  ADMIN_SCOPES.forEach(s => {
    scopeLabels[s.key] = word(`${scopeId(s.key)}.label`, s.label)
  })

  return (
    <>
      <SettingsHub active="team" />
      <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
        <Suspense fallback={null}>
          <TeamTabs>
            {/* Add member */}
            <Card title={t('team.add.title')} hint={t('team.add.hint')}>
              <CreateAdminForm allowedScopeKeys={allowedScopeKeys} />
            </Card>

            <Card
              title={t('team.members.title')}
              hint={t('team.members.hint', { active: allAdmins.filter((a: any) => a.is_active !== false).length, total: allAdmins.length })}
              action={<ExportButton exportKey="team.members" />}
              flush
            >
              <TeamTable
                admins={allAdmins}
                currentAdminId={adminInfo.id}
                allowedScopeKeys={allowedScopeKeys}
                scopeLabels={scopeLabels}
                certStatuses={Object.fromEntries(allAdmins.map((a: any) => [a.id, certStatus(a)]))}
              />
            </Card>

            <Card
              title={t('team.available.title')}
              hint={planSlug ? t('team.available.planHint', { count: visibleScopes.length, plan: planSlug }) : t('team.available.hint', { count: visibleScopes.length })}
            >
              <div className="space-y-2">
                {Array.from(new Set(visibleScopes.map(s => s.group || 'General'))).map(groupName => {
                  const groupScopes = visibleScopes.filter(s => (s.group || 'General') === groupName)
                  return (
                    <details key={groupName} className="group rounded-lg border border-border-default bg-surface">
                      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 [&::-webkit-details-marker]:hidden">
                        <ChevronRight className="w-4 h-4 shrink-0 text-foreground-muted transition-transform group-open:rotate-90" aria-hidden />
                        <span className="text-sm font-semibold text-foreground">{word(`groups.${groupName.toLowerCase()}`, groupName)}</span>
                        <span className="text-xs text-foreground-muted tabular-nums">{groupScopes.length}</span>
                      </summary>
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-2.5 px-4 pb-4">
                        {groupScopes.map(scope => (
                          <div key={scope.key} className="flex flex-wrap items-start gap-2.5 sm:flex-nowrap">
                            <span className="shrink-0 max-w-full sm:max-w-none mt-px px-1.5 py-0.5 rounded text-xs font-semibold bg-surface-secondary border border-border-default text-foreground-secondary font-mono leading-tight">
                              {scopeLabels[scope.key] || scope.label}
                            </span>
                            <span className="text-xs text-foreground-muted leading-relaxed">{word(`${scopeId(scope.key)}.description`, scope.description)}</span>
                          </div>
                        ))}
                      </div>
                    </details>
                  )
                })}
              </div>
            </Card>
          </TeamTabs>
        </Suspense>
      </div>
    </>
  )
}
