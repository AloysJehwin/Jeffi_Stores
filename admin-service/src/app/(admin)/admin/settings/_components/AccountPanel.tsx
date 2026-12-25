import { queryOne, queryMany } from '@/lib/shared/db'
import TwoFactorCard from '@/components/admin/TwoFactorCard'
import MobileNumberCard from '@/components/admin/MobileNumberCard'
import ExtensionTokenCard from '@/components/admin/ExtensionTokenCard'
import { headers } from 'next/headers'
import { getLocale, getTranslations } from 'next-intl/server'
import { ADMIN_SCOPES, hasScope, roleMayHold } from '@/lib/auth/scopes'
import { getStoreIdentity } from '@/lib/catalog/site-controls'
import SettingsHub from '@/components/admin/SettingsHub'
import { Card } from '@/components/admin/kit/layout'
import PreferredLanguageField from '@/components/i18n/PreferredLanguageField'
import { regionFormatters } from '@/lib/i18n/store-formatters'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import Ltr from '@/components/ui/Ltr'

async function getAdminInfo(adminId: string) {
  return queryOne(
    `SELECT a.id, a.role, a.scopes, a.created_at, a.last_login,
      u.first_name, u.last_name, u.email,
      COALESCE(NULLIF(TRIM(u.first_name || ' ' || u.last_name), ''), u.email) AS username
     FROM admins a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.id = $1`,
    [adminId]
  )
}

async function getAllAdmins() {
  return queryMany(`SELECT id, is_active FROM admins WHERE role IS DISTINCT FROM 'service_account'`)
}

/** Account tab of the Settings hub: account, language, 2FA and system. */
export default async function AccountPanel() {
  const { name: storeName } = await getStoreIdentity()
  const headersList = await headers()
  const adminId = headersList.get('x-user-id') || ''

  const adminInfo = await getAdminInfo(adminId)
  const allAdmins = await getAllAdmins()

  const t = await getTranslations('admin.core')
  const tc = await getTranslations('common')
  // Abroad the dates and the login time are on the store's clock; India's lines read as before.
  const region = await getStoreRegion().catch(() => INDIA_REGION)
  const sf = regionFormatters(await getLocale(), region)
  const scopeLabels: Record<string, string> = {}
  // i18n-keys: admin.core.scopes.*
  ADMIN_SCOPES.forEach(s => {
    const key = `scopes.${s.key.replace(/[:_](\w)/g, (_, c) => c.toUpperCase())}.label`
    scopeLabels[s.key] = t.has(key) ? t(key) : s.label
  })
  // i18n-keys: admin.core.team.roles.*
  const roleName = (role: string) => {
    const key = `team.roles.${role.replace(/_(\w)/g, (_, c) => c.toUpperCase())}`
    return t.has(key) ? t(key) : role.replace('_', ' ')
  }

  let sessionScopes: string[] = []
  try {
    sessionScopes = JSON.parse(headersList.get('x-user-scopes') || '[]')
  } catch {}
  // Team counts are the owner's (team:read).
  const isSuperAdmin = hasScope(headersList.get('x-user-role') || '', sessionScopes, 'team:read')
  // A stored scope above the role is not held (roleMayHold).
  const ownScopes: string[] = (adminInfo?.scopes || []).filter((s: string) => roleMayHold(String(adminInfo?.role ?? ''), s))

  return (
    <>
      <SettingsHub active="account" />
      <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
        {/* ── Account ─────────────────────────────────────────────── */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div data-tour="settings.account">
          <Card title={t('account.title')}>
            {adminInfo && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
                <div>
                  <p className="text-foreground-muted text-xs mb-0.5">{t('account.name')}</p>
                  <p className="font-medium text-foreground">
                    {adminInfo.first_name && adminInfo.last_name
                      ? `${adminInfo.first_name} ${adminInfo.last_name}`
                      : adminInfo.email}
                  </p>
                </div>
                <div>
                  <p className="text-foreground-muted text-xs mb-0.5">{t('account.email')}</p>
                  <p className="font-medium text-foreground break-words"><Ltr>{adminInfo.email}</Ltr></p>
                </div>
                <div>
                  <p className="text-foreground-muted text-xs mb-0.5">{t('account.role')}</p>
                  <p className="font-medium text-foreground capitalize">{roleName(adminInfo.role)}</p>
                </div>
                <div>
                  <p className="text-foreground-muted text-xs mb-0.5">{t('account.joined')}</p>
                  <p className="font-medium text-foreground">
                    {region.isIndia ? new Date(adminInfo.created_at).toLocaleDateString('en-IN') : sf.date(adminInfo.created_at)}
                  </p>
                </div>
                <div>
                  <p className="text-foreground-muted text-xs mb-0.5">{t('account.lastLogin')}</p>
                  <p className="font-medium text-foreground">
                    {adminInfo.last_login
                      ? region.isIndia
                        ? `${new Date(adminInfo.last_login).toLocaleDateString('en-IN')} · ${new Date(adminInfo.last_login).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}`
                        : `${sf.date(adminInfo.last_login)} · ${sf.time(adminInfo.last_login)}`
                      : t('account.never')}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-foreground-muted text-xs mb-1.5">{t('account.scopes')}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {isSuperAdmin ? (
                      <span className="px-2 py-0.5 bg-purple-500/10 text-purple-700 dark:text-purple-400 rounded-md text-xs font-medium">
                        {t('account.allAccess')}
                      </span>
                    ) : ownScopes.length > 0 ? (
                      ownScopes.map((scope: string) => (
                        <span
                          key={scope}
                          className="px-2 py-0.5 bg-surface-secondary border border-border-default text-foreground rounded-md text-xs"
                        >
                          {scopeLabels[scope] || scope}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-foreground-muted">{t('account.noScopes')}</span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </Card>
          </div>

          <Card title={tc('language')}>
            <PreferredLanguageField hint={t('account.language.hint')} />
          </Card>

          <div data-tour="settings.security">
          <Card title={t('account.twoFactor.title')}>
            <TwoFactorCard />
          </Card>
          </div>

          {/* Verified by a WhatsApp or SMS code, which reach Indian numbers only; it serves the certificate portal
              and the WhatsApp assistant. */}
          {region.isIndia && (
          <Card title={t('account.mobile.title')}>
            <MobileNumberCard />
          </Card>
          )}

          <ExtensionTokenCard />
        </section>

        {/* ── System info ─────────────────────────────────────────── */}
        <Card title={t('account.system.title')}>
          <div className="flex flex-wrap gap-x-8 gap-y-4 text-sm">
            <div>
              <p className="text-xs text-foreground-muted mb-0.5">{t('account.system.platform')}</p>
              <p className="font-medium text-foreground">{t('account.system.platformName', { store: storeName })}</p>
            </div>
            <div>
              <p className="text-xs text-foreground-muted mb-0.5">{t('account.system.version')}</p>
              <p className="font-medium text-foreground">1.0.0</p>
            </div>
            <div>
              <p className="text-xs text-foreground-muted mb-0.5">{t('account.system.environment')}</p>
              <p className="font-medium text-foreground">
                {process.env.NODE_ENV === 'production' ? t('account.system.production') : t('account.system.development')}
              </p>
            </div>
            {isSuperAdmin && (
              <>
                <div>
                  <p className="text-xs text-foreground-muted mb-0.5">{t('account.system.totalAdmins')}</p>
                  <p className="font-medium text-foreground">{allAdmins.length}</p>
                </div>
                <div>
                  <p className="text-xs text-foreground-muted mb-0.5">{t('account.system.activeAdmins')}</p>
                  <p className="font-medium text-green-600 dark:text-green-400">
                    {allAdmins.filter((a: any) => a.is_active !== false).length}
                  </p>
                </div>
              </>
            )}
          </div>
        </Card>
      </div>
    </>
  )
}
