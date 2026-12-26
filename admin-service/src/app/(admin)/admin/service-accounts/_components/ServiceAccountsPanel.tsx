import { listServiceAccounts } from '@/lib/auth/service-accounts-list'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { headers } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import { ADMIN_SCOPES, assignableScopes, hasScope } from '@/lib/auth/scopes'
import { regionMaskedScopes } from '@/lib/region/country-policy'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { redirect } from 'next/navigation'
import { ap } from '@/lib/shared/admin-path'
import { Plus } from 'lucide-react'
import { Kpi, TabAction } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { EmptyState } from '@/components/admin/kit/states'
import { badgeCls } from '@/components/admin/kit/tones'
import ServiceAccountsTable from './ServiceAccountsTable'
import SettingsHub from '@/components/admin/SettingsHub'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

/** Service accounts tab of the Settings hub. */
export default async function ServiceAccountsPanel() {
  const headersList = await headers()
  const role = headersList.get('x-user-role') || ''
  let scopes: string[] = []
  try {
    scopes = JSON.parse(headersList.get('x-user-scopes') || '[]')
  } catch {}

  if (!hasScope(role, scopes, 'service_accounts:read')) redirect(ap('/admin/settings'))

  const canWrite = hasScope(role, scopes, 'service_accounts:write')
  const accounts = await listServiceAccounts()

  const t = await getTranslations('admin.core')
  const tc = await getTranslations('common')
  const scopeLabels: Record<string, string> = {}
  // i18n-keys: admin.core.scopes.*
  ADMIN_SCOPES.forEach(s => {
    const key = `scopes.${s.key.replace(/[:_](\w)/g, (_, c) => c.toUpperCase())}.label`
    scopeLabels[s.key] = t.has(key) ? t(key) : s.label
  })

  const masked = regionMaskedScopes(await getStoreRegion())
  const offered = assignableScopes(false).filter(s => !masked.has(s.key))
  const active = accounts.filter((a: any) => !a.is_revoked).length
  const revoked = accounts.length - active
  const neverUsed = accounts.filter((a: any) => !a.last_used_at && !a.is_revoked).length

  const createLink = canWrite ? (
    <TabAction href={ap('/admin/service-accounts/add')} icon={<Plus className="w-4 h-4" />} label={t('serviceAccounts.create')} />
  ) : undefined

  return (
    <>
      <SettingsHub active="service-accounts" actions={createLink} />
      <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
        <WidgetArea area="service_accounts.list.kpis">
          <Kpi label={t('serviceAccounts.kpis.total')} value={String(accounts.length)} />
          <Kpi label={tc('status.active')} value={String(active)} />
          <Kpi label={t('serviceAccounts.revoked')} value={String(revoked)} />
          <Kpi label={t('serviceAccounts.kpis.neverUsed')} value={String(neverUsed)} sub={neverUsed > 0 ? t('serviceAccounts.kpis.neverCalled') : undefined} />
        </WidgetArea>

        <Card
          title={t('serviceAccounts.all.title')}
          hint={t('serviceAccounts.all.hint')}
          action={
            <div className="flex items-center gap-2">
              {!canWrite && <span className={badgeCls('muted')}>{t('serviceAccounts.readOnlyAccess')}</span>}
              <ExportButton exportKey="service-accounts.list" />
            </div>
          }
          flush
        >
          {accounts.length === 0 ? (
            <EmptyState
              bare
              title={t('serviceAccounts.empty.title')}
              body={t('serviceAccounts.empty.body')}
              actionNode={
                canWrite ? (
                  <TabAction inline href={ap('/admin/service-accounts/add')} icon={<Plus className="w-4 h-4" />} label={t('serviceAccounts.empty.action')} />
                ) : undefined
              }
            />
          ) : (
            <ServiceAccountsTable accounts={accounts as any[]} scopeLabels={scopeLabels} canWrite={canWrite} />
          )}
        </Card>

        {/* Scope reference */}
        <Card title={t('serviceAccounts.roles.title')} hint={t('serviceAccounts.roles.hint')}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div data-card="" className="bg-surface rounded-lg border border-border-default p-4 space-y-3">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-surface-secondary border border-foreground-muted shrink-0" />
                <p className="text-xs font-semibold text-foreground-muted uppercase tracking-wider">{t('serviceAccounts.roles.readTitle')}</p>
              </div>
              <p className="text-xs text-foreground-muted">
                {t('serviceAccounts.roles.readBody')}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {offered.filter(s => s.key.endsWith(':read')).map(s => (
                  <span
                    key={s.key}
                    className={badgeCls('muted')}
                  >
                    {scopeLabels[s.key] || s.label}
                  </span>
                ))}
              </div>
            </div>
            <div data-card="" className="bg-surface rounded-lg border border-border-default p-4 space-y-3">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                <p className="text-xs font-semibold text-foreground-muted uppercase tracking-wider">{t('serviceAccounts.roles.writeTitle')}</p>
              </div>
              <p className="text-xs text-foreground-muted">
                {t('serviceAccounts.roles.writeBody')}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {offered.filter(s => !s.key.endsWith(':read')).map(s => (
                  <span
                    key={s.key}
                    className={badgeCls('amber')}
                  >
                    {scopeLabels[s.key] || s.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </Card>
      </div>
    </>
  )
}
