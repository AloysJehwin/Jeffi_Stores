import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import type { TenantDetail, TenantOwner, ServiceApproval } from '@/lib/tenant-registry'
import type { TenantDetailData } from '@controller/lib/ecom/detail'
import { StatusBadge } from '@/components/admin/kit/status'
import { Field, FieldGrid, Section, Mono, NOT_PROVISIONED } from '../EcomUI'
import { CLOUD_LABEL, JOB_STATUS, TenantStatus, inr } from '../cells'
import RunningNow from '../detail/RunningNow'
import CostSummary from '../detail/CostSummary'
import { instanceStateLabel, isDeployed, placementLabel } from '../detail/labels'
import { ADDON_INFO, isAddonId } from '@/lib/billing/addons'
import { dateIn, dateTimeIn, known } from './tabs-text'
import RegionCard from './RegionCard'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import Ltr from '@/components/ui/Ltr'
import type { CustomerBusiness } from '@controller/lib/customers/types'
import BusinessLinks from '../BusinessLinks'

// i18n-keys: controller.console.tenantTabs.overview.*

function surfaces(slug: string, plan: string | null, kind?: string): string[] {
  if (kind === 'flagship') return ['jeffistores.in', 'admin.jeffistores.in']
  const hosts = [`${slug}.jeffistores.in`, `admin-${slug}.jeffistores.in`, `invoice-${slug}.jeffistores.in`]
  if (plan && ['growth', 'pro', 'enterprise'].includes(plan)) {
    hosts.push(`quotation-${slug}.jeffistores.in`, `purchaseorder-${slug}.jeffistores.in`)
  }
  if (plan && ['pro', 'enterprise'].includes(plan)) {
    hosts.push(`forms-${slug}.jeffistores.in`, `${slug}.business.jeffistores.in`)
  }
  return hosts
}

export const isServing = (t: TenantDetail) => t.status === 'active' && (!!t.rds_endpoint || t.kind === 'flagship')

/** One-line live / not-serving banner. */
export function ServingBanner({ t }: { t: TenantDetail }) {
  const tr = useTranslations('controller.console')
  const serving = isServing(t)
  return (
    <div className={`rounded-xl border p-4 sm:p-5 ${serving ? 'border-green-500/40 bg-green-500/5' : 'border-amber-500/40 bg-amber-500/5'}`}>
      <div className="flex items-center gap-2.5 flex-wrap">
        <TenantStatus status={t.status} />
        <span className="text-sm text-foreground-muted">{serving ? tr('tenantTabs.overview.live') : tr('tenantTabs.overview.notServing')}</span>
      </div>
    </div>
  )
}

/** owners' other businesses, by owner id: one person may run a store and a Showcase site under two names. */
type Others = Record<string, CustomerBusiness[]>

export default function OverviewTab({ d, owners, others = {} }: { d: TenantDetailData; owners: TenantOwner[]; others?: Others }) {
  const tr = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  const { t, job } = d
  if (!d.isStore) return <ApiOverview tenant={t} owners={owners} others={others} approvals={d.approvals} />

  return (
    <div className="space-y-5 sm:space-y-6 max-md:space-y-4 min-w-0">
      <ServingBanner t={t} />

      <WidgetArea area="console.tenant.overview.top" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6 max-md:gap-4">
        <RunningNow key="running" d={d} />
        <CostSummary key="cost" d={d} />
      </WidgetArea>

      <WidgetArea area="console.tenant.overview.details" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6 max-md:gap-4">
        <Section key="store" title={tr('tenantTabs.overview.store')}>
          <FieldGrid>
            <Field label={tr('tenantTabs.overview.subdomain')} value={<Mono>{t.slug}.jeffistores.in</Mono>} />
            <Field label={tr('tenantTabs.overview.customDomain')} value={t.custom_domain ? <span className="break-all"><Ltr>{t.custom_domain}</Ltr></span> : '—'} />
            <Field label={tr('tenantTabs.overview.plan')} value={<span className="capitalize">{t.plan || '—'}</span>} />
            <Field label={tr('tenantTabs.overview.planFee')} value={t.monthly_price_inr ? tr('tenantTabs.overview.perMonth', { amount: inr(t.monthly_price_inr) }) : '—'} />
            <Field label={tr('tenantTabs.overview.billing')} value={<span className="capitalize">{known(tr, 'tenantTabs.overview.billingInterval', t.billing_interval) ?? t.billing_interval}</span>} />
            <Field label={tr('tenantTabs.overview.payout')} value={t.daily_payout ? tr('tenantTabs.overview.payoutDaily') : tr('tenantTabs.overview.payoutWeekly')} />
            <Field label={tr('tenantTabs.overview.subscription')} value={<span className="capitalize">{known(tr, 'tenantTabs.overview.subscriptionStatus', t.subscription_status) ?? t.subscription_status}</span>} />
            <Field label={tr('tenantTabs.overview.created')} value={dateIn(f, t.created_at)} />
            {t.closes_at && !t.payment_required && <Field label={tr('tenantTabs.overview.closesOn')} value={dateIn(f, t.closes_at)} />}
            {!!t.requested_addons?.length && (
              <Field
                wide
                label={tr('tenantTabs.overview.addonsAtSignup')}
                value={tr('tenantTabs.overview.addonsFromWallet', { addons: t.requested_addons.map(id => known(tr, 'tenantTabs.overview.addonNames', id) ?? (isAddonId(id) ? ADDON_INFO[id].name : id)).join(', ') })}
              />
            )}
          </FieldGrid>
        </Section>

        <Section key="health" title={tr('tenantTabs.overview.health')}>
          <FieldGrid>
            <Field label={tr('tenantTabs.overview.instanceState')} value={instanceStateLabel(t, job, tr)} />
            <Field label={tr('tenantTabs.overview.database')} value={t.rds_endpoint || isDeployed(t) ? tr('tenantTabs.overview.provisioned') : NOT_PROVISIONED} />
            <Field label={tr('tenantTabs.overview.server')} value={d.fleet?.platform ? tr('tenantTabs.overview.platformCore') : placementLabel(d.spec, tr)} />
            <Field label={tr('tenantTabs.overview.ec2Target')} value={t.ec2_target ? <Mono>{t.ec2_target}</Mono> : tr('tenantTabs.overview.notAssigned')} />
            <Field label={tr('tenantTabs.overview.cloud')} value={CLOUD_LABEL[t.cloud] ?? t.cloud} />
            <Field label={tr('tenantTabs.overview.region')} value={t.region} />
            <Field label={tr('tenantTabs.overview.lastJob')} value={job ? <span className="inline-flex flex-wrap items-center gap-1.5"><StatusBadge status={job.status} map={JOB_STATUS} label={known(tr, 'tenantTabs.overview.jobStatus', job.status)} /><Mono>{job.step}</Mono></span> : '—'} />
            <Field label={tr('tenantTabs.overview.lastChange')} value={job ? dateTimeIn(f, job.updated_at) : '—'} />
            <Field wide label={tr('tenantTabs.overview.notificationEmail')} value={<Mono>{t.noreply_email}</Mono>} />
          </FieldGrid>
        </Section>
      </WidgetArea>

      <RegionCard tenantId={t.id} />
      <Owners owners={owners} others={others} />
      <Surfaces t={t} />
    </div>
  )
}

/** The store's hosts, linked once it is serving. */
export function Surfaces({ t }: { t: TenantDetail }) {
  const tr = useTranslations('controller.console')
  const serving = isServing(t)
  return (
    <Section title={tr('tenantTabs.overview.surfaces')}>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-md:gap-0">
        {surfaces(t.slug, t.plan, t.kind).map(host => (
          <li key={host} className="flex items-center gap-2 text-sm min-w-0">
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${serving ? 'bg-green-500' : 'bg-foreground-muted'}`} />
            {serving ? (
              <a href={`https://${host}`} target="_blank" rel="noopener noreferrer" className="font-mono text-xs text-accent-600 hover:underline break-all max-md:flex max-md:min-h-control max-md:items-center">
                {host} ↗
              </a>
            ) : (
              <span dir="ltr" className="font-mono text-xs text-foreground-muted break-all">{host}</span>
            )}
          </li>
        ))}
      </ul>
    </Section>
  )
}

function Owners({ owners, others = {} }: { owners: TenantOwner[]; others?: Others }) {
  const tr = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  return (
    <Section title={tr('tenantTabs.overview.owners')}>
      {owners.length === 0 ? (
        <p className="text-sm text-foreground-muted">{tr('tenantTabs.overview.noOwner')}</p>
      ) : (
        <ul className="space-y-3">
          {owners.map(o => (
            <li key={o.id} className="flex items-start justify-between gap-3 min-w-0">
              <div className="min-w-0">
                <div className="text-sm text-foreground break-all">{o.name || o.email}</div>
                {o.name && <div className="text-xs text-foreground-muted break-all"><Ltr>{o.email}</Ltr></div>}
                {others[o.id]?.length ? (
                  <div className="mt-1 space-y-0.5">
                    <div className="text-xs text-foreground-secondary">{tr('tenantTabs.overview.otherBusinesses')}</div>
                    <BusinessLinks list={others[o.id]} />
                  </div>
                ) : null}
              </div>
              <div className="text-end shrink-0">
                <div className="text-xs capitalize text-foreground-secondary">{known(tr, 'tenantTabs.overview.ownerRole', o.role) ?? o.role}</div>
                <div className="text-xs text-foreground-muted">{tr('tenantTabs.overview.since', { date: dateIn(f, o.linked_at) })}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

const API_TONE: Record<string, string> = { approved: 'bg-green-500', pending: 'bg-amber-500', rejected: 'bg-red-500' }

/** Messaging/Documents-only workspace: no store, database or instance, just its services. */
export function ApiOverview({ tenant: t, owners, others, approvals }: { tenant: TenantDetail; owners?: TenantOwner[]; others?: Others; approvals: ServiceApproval[] }) {
  const tr = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  const services = (t.service_types ?? []).filter(s => s !== 'store')
  const statusOf = (s: string) => approvals.find(a => a.service === s)?.status ?? 'approved'
  return (
    <div className="space-y-5 sm:space-y-6 max-md:space-y-4 min-w-0">
      <div className="rounded-xl border border-sky-500/40 bg-sky-500/5 p-4 sm:p-5">
        <span className="font-semibold text-foreground">{tr('tenantTabs.overview.apiWorkspace')}</span>
        <span className="ms-2 text-sm text-foreground-muted">
          {tr('tenantTabs.overview.apiWorkspaceNote')}
        </span>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6 max-md:gap-4">
        <Section title={tr('tenantTabs.overview.workspace')}>
          <FieldGrid>
            <Field label={tr('tenantTabs.overview.consoleSlug')} value={<Mono>{t.slug}</Mono>} />
            <Field label={tr('tenantTabs.overview.status')} value={<TenantStatus status={t.status} />} />
            <Field label={tr('tenantTabs.overview.created')} value={dateIn(f, t.created_at)} />
            <Field label={tr('tenantTabs.overview.notificationEmail')} value={<Mono>{t.noreply_email}</Mono>} />
          </FieldGrid>
        </Section>
        <Section title={tr('tenantTabs.overview.services')}>
          {services.length === 0 ? (
            <p className="text-sm text-foreground-muted">{tr('tenantTabs.overview.noServices')}</p>
          ) : (
            <ul className="space-y-2">
              {services.map(s => (
                <li key={s} className="flex items-center gap-2 text-sm">
                  <span className={`w-2 h-2 rounded-full ${API_TONE[statusOf(s)]}`} />
                  <span className="text-foreground">{s === 'messaging' ? tr('tenantTabs.shared.messagingApi') : tr('tenantTabs.shared.documentsApi')}</span>
                  <span className="text-xs capitalize text-foreground-muted">{known(tr, 'tenantTabs.overview.apiStatus', statusOf(s)) ?? statusOf(s)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
      {owners && <Owners owners={owners} others={others} />}
    </div>
  )
}
