import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import type { TenantSocialAccount, IntegrationCredential } from '@/lib/tenant-registry'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { Section } from '../EcomUI'
import { known } from './tabs-text'

// i18n-keys: controller.console.tenantTabs.access.linkStatus.*

type Integration = Omit<IntegrationCredential, 'config_enc'>

/** Days until `when`, negative once past. */
function daysUntil(when: string | Date | null): number | null {
  if (!when) return null
  const ms = new Date(when).getTime() - Date.now()
  return Math.floor(ms / 86_400_000)
}

function Expiry({ at }: { at: string | Date | null }) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  const d = daysUntil(at)
  if (d === null) return <span className="text-foreground-muted">—</span>
  const cls =
    d < 0 ? 'text-red-600 dark:text-red-400' : d < 30 ? 'text-amber-600 dark:text-amber-400' : 'text-foreground'
  return (
    <span className={cls}>
      {f.date(at!, {})}
      <span className="text-xs ms-1.5">{d < 0 ? t('tenantTabs.shared.expiredAgo', { days: String(-d) }) : t('tenantTabs.shared.daysLeft', { days: String(d) })}</span>
    </span>
  )
}

const LINK_STATUS: StatusMap = {
  active: { label: 'Active', tone: 'green' },
  connected: { label: 'Connected', tone: 'green' },
  expired: { label: 'Expired', tone: 'red' },
  revoked: { label: 'Revoked', tone: 'red' },
  error: { label: 'Error', tone: 'red' },
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-foreground-muted">{children}</p>
}

/** The store's connected accounts. Admin certificates have their own tab (CertificatesTab). */
export default function AccessTab({ social, integrations }: { social: TenantSocialAccount[]; integrations: Integration[] }) {
  const t = useTranslations('controller.console')
  return (
    <div className="space-y-5 sm:space-y-6 max-md:space-y-4 min-w-0">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6 max-md:gap-4">
        <Section title={t('tenantTabs.access.socialAccounts')}>
          {social.length === 0 ? (
            <Empty>{t('tenantTabs.access.noMeta')}</Empty>
          ) : (
            <ul className="space-y-3">
              {social.map(s => (
                <li key={s.id} className="flex items-start justify-between gap-3 min-w-0">
                  <div className="min-w-0">
                    <div className="text-sm text-foreground capitalize">{s.provider}</div>
                    <div className="text-xs text-foreground-muted break-all">
                      {s.page_name || s.page_id || s.ig_user_id || '—'}
                    </div>
                  </div>
                  <div className="text-end shrink-0">
                    <StatusBadge status={s.status} map={LINK_STATUS} label={known(t, 'tenantTabs.access.linkStatus', s.status)} />
                    <div className="text-xs">
                      <Expiry at={s.token_expiry} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title={t('tenantTabs.access.integrations')}>
          {integrations.length === 0 ? (
            <Empty>{t('tenantTabs.access.noIntegrations')}</Empty>
          ) : (
            <ul className="space-y-3">
              {integrations.map(i => (
                <li key={i.id} className="flex items-start justify-between gap-3 min-w-0">
                  <div className="min-w-0">
                    <div className="break-words text-sm text-foreground">{i.label || i.provider}</div>
                    <div className="text-xs text-foreground-muted break-all">{i.provider}</div>
                  </div>
                  <div className="text-end shrink-0">
                    <StatusBadge status={i.status} map={LINK_STATUS} label={known(t, 'tenantTabs.access.linkStatus', i.status)} />
                    <div className="text-xs">
                      <Expiry at={i.expires_at} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  )
}
