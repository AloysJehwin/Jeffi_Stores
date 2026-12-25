import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { TabLinks } from '@/components/admin/channels/ui'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { MONEY_STATUS, TENANT_STATUS, statusMapIn } from './cells'

// The hero, plan-mix and side cards read their area slot, so they live in a client file.
export { EcomHero, EcomStatCard, PlanMixChart } from './EcomCards'

// Status/plan/search filter bar (client, URL-param driven).
export { default as EcomFilters } from './EcomFilters'

// Tenant, KYC, money and domain/bank statuses on one map; unknown ones fall back to a muted humanised chip.
const PILL_STATUS: StatusMap = {
  ...MONEY_STATUS,
  ...TENANT_STATUS,
  approved: { label: 'Approved', tone: 'green' },
  verified: { label: 'Verified', tone: 'green' },
}

/** Status chip for statuses reused across pages (kit StatusBadge). */
export function StatusPill({ status, map }: { status: string; map?: StatusMap }) {
  const t = useTranslations('controller.console')
  return <StatusBadge status={status} map={map ?? statusMapIn(t, 'status', PILL_STATUS)} />
}

export function DetailLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="text-accent-600 hover:underline">
      {children}
    </Link>
  )
}

/** Label/value pair used by every tenant detail section. */
export function Field({ label, value, wide }: { label: string; value: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'col-span-full sm:col-span-2' : undefined}>
      <dt className="text-xs text-foreground-muted">{label}</dt>
      <dd className="text-sm text-foreground mt-0.5 min-w-0 break-words">{value ?? '-'}</dd>
    </div>
  )
}

export function Mono({ children }: { children: React.ReactNode }) {
  return <span dir="ltr" className="font-mono text-xs break-all">{children}</span>
}

function NotProvisioned() {
  const t = useTranslations('controller.console')
  return <span className="text-amber-500">{t('tenants.notProvisioned')}</span>
}

export const NOT_PROVISIONED = <NotProvisioned />

export function Section({
  title,
  action,
  children,
  className = '',
}: {
  title: string
  action?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section className={`rounded-xl border border-border-default p-4 sm:p-5 bg-surface-elevated min-w-0 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

export function FieldGrid({ children }: { children: React.ReactNode }) {
  return <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-0">{children}</dl>
}

export const TENANT_TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'provisioning', label: 'Provisioning' },
  { key: 'infrastructure', label: 'Infrastructure' },
  { key: 'commerce', label: 'Commerce' },
  { key: 'shipments', label: 'Shipments' },
  { key: 'access', label: 'Access' },
  { key: 'certificates', label: 'Certificates' },
  { key: 'kyc', label: 'KYC' },
  { key: 'messaging', label: 'Messaging' },
  { key: 'numbers', label: 'SMS & WhatsApp numbers' },
] as const

export type TenantTab = (typeof TENANT_TABS)[number]['key']

export function isTenantTab(v: string | undefined): v is TenantTab {
  return !!v && TENANT_TABS.some(t => t.key === v)
}

/**
 * Tab strip for the tenant object page. Plain links rather than client state so each tab is
 * a real URL — an alert email can point straight at ?tab=provisioning.
 */
export function TenantTabNav({
  tenantId,
  active,
  badges,
  hidden = [],
}: {
  tenantId: string
  active: TenantTab
  badges?: Partial<Record<TenantTab, React.ReactNode>>
  hidden?: TenantTab[]
}) {
  const t = useTranslations('controller.console')
  // i18n-keys: controller.console.tenantDetail.tabs.*
  return (
    <TabLinks
      tabs={TENANT_TABS.filter(tab => !hidden.includes(tab.key)).map(({ key, label }) => ({
        id: key,
        label: (
          <>
            {t.has(`tenantDetail.tabs.${key}`) ? t(`tenantDetail.tabs.${key}`) : label}
            {badges?.[key] ? <span className="ms-0.5">{badges[key]}</span> : null}
          </>
        ),
        href: `/tenants/${tenantId}?tab=${key}`,
      }))}
      value={active}
    />
  )
}
