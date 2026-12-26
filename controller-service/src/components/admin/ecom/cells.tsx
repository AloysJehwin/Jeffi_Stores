import { useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY, INDIA_REGION, countryInfo, createFormatters, defaultsForCountry, formatMoney, intlTag } from '@jeffi/i18n'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { badgeCls } from '@/components/admin/kit/tones'
import type { EcomRow } from '@controller/lib/ecom/rows'
import type { TenantFleet } from '@controller/lib/ecom/fleet'
import type { Translate } from '@controller/components/controller/infrastructure/format'
import Ltr from '@/components/ui/Ltr'

// Formatters and cells shared by every Ecom Store list and detail page (server or client).

const n = (v: unknown) => (v == null || v === '' ? null : Number(v))

export const inr = (v: unknown, digits = 0) => {
  const x = n(v)
  if (x == null || Number.isNaN(x)) return '—'
  return (x < 0 ? '−₹' : '₹') + Math.abs(x).toLocaleString('en-IN', { maximumFractionDigits: digits, minimumFractionDigits: digits })
}
export const inrHr = (v: unknown) => (n(v) == null ? '—' : `${inr(v, 2)}/h`)

/** A store's own amount in its currency; rupees read exactly as inr(). */
export const money = (v: unknown, currency?: string | null, digits = 0, locale = 'en') => {
  const c = currency?.trim().toUpperCase() || DEFAULT_CURRENCY
  if (c === DEFAULT_CURRENCY) return inr(v, digits)
  const x = n(v)
  if (x == null || Number.isNaN(x)) return '—'
  return (x < 0 ? '−' : '') + formatMoney(Math.abs(x), { currency: c, fractionDigits: digits, locale })
}

/** A tenants row's country and currency as stored: no country is India, no currency the country's own. */
export const rowRegion = (r: { country?: string | null; currency?: string | null }) => {
  const country = r.country?.trim().toUpperCase() || INDIA_REGION.country
  return { country, currency: r.currency?.trim().toUpperCase() || defaultsForCountry(country).currency }
}

const countryName = (code: string, locale: string) => {
  try {
    return new Intl.DisplayNames([intlTag(locale)], { type: 'region' }).of(code) ?? code
  } catch {
    return countryInfo(code)?.english ?? code
  }
}

/** "Germany · EUR" for a store abroad; null in India, so its lists and header read as before. */
export const abroadText = (r: { country?: string | null; currency?: string | null }, locale = 'en') => {
  const { country, currency } = rowRegion(r)
  return country === INDIA_REGION.country ? null : `${countryName(country, locale)} · ${currency}`
}

export interface OtherSales {
  currency: string
  amount: number
  stores: number
}

/** Sales in currencies other than rupees, per currency across the rows, with how many stores made them. */
export function otherSales(rows: { gmv_30d_other?: Record<string, number> | null }[]): OtherSales[] {
  const by = new Map<string, OtherSales>()
  for (const r of rows)
    for (const [currency, v] of Object.entries(r.gmv_30d_other ?? {})) {
      const s = by.get(currency) ?? { currency, amount: 0, stores: 0 }
      by.set(currency, { currency, amount: s.amount + (Number(v) || 0), stores: s.stores + 1 })
    }
  return [...by.values()].sort((a, b) => a.currency.localeCompare(b.currency))
}

/** "€118.00 from 1 store · $40.00 from 2 stores": never converted, never added to a rupee figure. */
export const otherSalesText = (t: Translate, others: OtherSales[] | null | undefined, locale = 'en') =>
  (others ?? []).map(o => t('billing.otherCurrency', { amount: money(o.amount, o.currency, 2, locale), count: o.stores })).join(' · ')

/** CPU cores: whole or fractional cores from 1 up, millicores below. Shared by server and client components. */
export const cores = (v: number | null | undefined) => (v == null ? '—' : v >= 1 ? `${+v.toFixed(2)}` : `${Math.round(v * 1000)}m`)

export const bytes = (v: unknown) => {
  const x = n(v)
  if (!x) return '—'
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(u.length - 1, Math.floor(Math.log(x) / Math.log(1024)))
  return `${(x / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`
}

export const dateIN = (v: string | null | undefined, locale = 'en') => (v ? createFormatters(locale).date(v, { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
export const dateTimeIN = (v: string | null | undefined, locale = 'en') =>
  v ? createFormatters(locale).date(v, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'

/** An enum value as a key segment: pending_approval → pendingApproval. */
export const camel = (s: string) => s.replace(/[_-](\w)/g, (_, c: string) => c.toUpperCase())

/** A status map with its labels in the reader's language; the exported maps stay English. */
// i18n-keys: controller.console.tenants.status.*
// i18n-keys: controller.console.tenants.jobStatus.*
export const statusMapIn = (t: Translate, group: 'status' | 'jobStatus', map: StatusMap): StatusMap =>
  Object.fromEntries(Object.entries(map).map(([k, v]) => [k, t.has(`tenants.${group}.${camel(k)}`) ? { ...v, label: t(`tenants.${group}.${camel(k)}`) } : v]))

export const TENANT_STATUS: StatusMap = {
  active: { label: 'Active', tone: 'green' },
  provisioning: { label: 'Provisioning', tone: 'amber' },
  pending_approval: { label: 'Pending approval', tone: 'amber' },
  awaiting_payment: { label: 'Awaiting payment', tone: 'blue' },
  suspended: { label: 'Suspended', tone: 'red' },
  rejected: { label: 'Rejected', tone: 'red' },
  terminated: { label: 'Terminated', tone: 'muted' },
}

export const KYC_STATUS: StatusMap = {
  pending: { label: 'KYC pending', tone: 'amber' },
  approved: { label: 'KYC approved', tone: 'green' },
  rejected: { label: 'KYC rejected', tone: 'red' },
}

export const JOB_STATUS: StatusMap = {
  pending: { label: 'Queued', tone: 'blue' },
  running: { label: 'Running', tone: 'amber' },
  done: { label: 'Done', tone: 'green' },
  failed: { label: 'Failed', tone: 'red' },
}

export const MONEY_STATUS: StatusMap = {
  settled: { label: 'Settled', tone: 'green' },
  captured: { label: 'Captured', tone: 'blue' },
  split: { label: 'Split', tone: 'blue' },
  refunded: { label: 'Refunded', tone: 'red' },
  pending: { label: 'Pending', tone: 'amber' },
  failed: { label: 'Failed', tone: 'red' },
}

export function TenantStatus({ status }: { status: string }) {
  const t = useTranslations('controller.console')
  return <StatusBadge status={status} map={statusMapIn(t, 'status', TENANT_STATUS)} />
}

export const CLOUD_LABEL: Record<string, string> = { aws: 'AWS', azure: 'Azure' }

/** Jeffi Stores' slug is reserved and resolves to no host: it serves the apex. */
export const storeHost = (t: Pick<EcomRow, 'slug' | 'custom_domain'> & { kind?: string }) =>
  t.custom_domain?.split(', ')[0] || (t.kind === 'flagship' ? 'jeffistores.in' : `${t.slug}.jeffistores.in`)

/** Marks Jeffi Stores (kind 'flagship') wherever a store is listed or counted. */
export function FlagshipBadge() {
  const t = useTranslations('controller.console')
  return <span className={badgeCls('blue')}>{t('tenants.cells.flagship')}</span>
}

/** Name, host (custom domain first) and owner email. */
export function StoreCell({ t }: { t: Pick<EcomRow, 'display_name' | 'slug' | 'custom_domain' | 'owner_email' | 'isStore' | 'service_types'> & { kind?: string } }) {
  const tr = useTranslations('controller.console')
  // i18n-keys: controller.console.tenants.cells.services.*
  const services = (t.service_types ?? [])
    .filter(x => x !== 'store')
    .map(x => (tr.has(`tenants.cells.services.${x}`) ? tr(`tenants.cells.services.${x}`) : x))
    .join(' + ')
  const host = t.isStore ? storeHost(t) : tr('tenants.cells.apiWorkspace', { services: services || tr('tenants.cells.none') })
  return (
    <div className="min-w-0">
      <p className="flex min-w-0 items-center gap-1.5">
        <span className="font-medium text-foreground truncate" title={t.display_name}>{t.display_name}</span>
        {t.kind === 'flagship' && <FlagshipBadge />}
      </p>
      <p className="text-xs text-foreground-muted truncate" title={host}>
        {host}
      </p>
      {t.owner_email && <p className="text-xs text-foreground-muted truncate" title={t.owner_email}><Ltr>{t.owner_email}</Ltr></p>}
    </div>
  )
}

/** "2 servers · 7/7 pods"; amber when pods aren't all ready, "—" when the fleet is unknown. */
export function RunningCell({ fleet, known, servers }: { fleet: TenantFleet | null; known: boolean; servers: number | null }) {
  const t = useTranslations('controller.console')
  if (!known) return <span className="text-foreground-muted">—</span>
  if (!fleet || (!fleet.pods.total && !servers && !fleet.platform)) return <span className="text-foreground-muted">{t('tenants.cells.nothingRunning')}</span>
  const ok = fleet.pods.ready === fleet.pods.total
  const where = fleet.platform ? t('tenants.cells.nodes', { count: fleet.platform.nodes }) : fleet.placement === 'pool' ? t('tenants.cells.inSharedPool') : t('tenants.cells.servers', { count: servers ?? 0 })
  return (
    <span className={ok ? 'text-foreground-secondary' : 'text-amber-600 dark:text-amber-400'}>
      {t('tenants.cells.runningPods', { where, ready: fleet.pods.ready, total: fleet.pods.total })}
    </span>
  )
}

/** Monthly price with AWS's cost under it; `actual` (real bills, Jeffi Stores) is shown as what it costs, the price as the plan fee. */
export function CostCell({ price, aws, actual }: { price: number | null; aws: number | null; actual?: number | null }) {
  const t = useTranslations('controller.console')
  return (
    <div className="tabular-nums">
      <p className="text-foreground-secondary">{price == null ? '—' : actual != null ? t('tenants.cells.perMonthFee', { amount: inr(price) }) : t('tenants.cells.perMonth', { amount: inr(price) })}</p>
      {actual != null ? <p className="text-xs text-foreground-muted">{t('tenants.cells.actualProjected', { amount: inr(actual) })}</p> : aws != null && <p className="text-xs text-foreground-muted">{t('tenants.cells.awsAmount', { amount: inr(aws) })}</p>}
    </div>
  )
}

/** This month's infra so far (estimate). */
export function SpendCell({ mtd, actual }: { mtd: number | null; actual?: number | null }) {
  const t = useTranslations('controller.console')
  if (actual != null) return <span className="tabular-nums text-foreground-secondary">{inr(actual)}</span>
  return <span className="tabular-nums text-foreground-secondary">{mtd == null ? '—' : t('tenants.cells.estimate', { amount: inr(mtd) })}</span>
}

export function PlacementCell({ fleet, known }: { fleet: TenantFleet | null; known: boolean }) {
  const t = useTranslations('controller.console')
  if (!known) return <span className="text-foreground-muted">—</span>
  if (fleet?.platform) return <span className="text-foreground-secondary">{t('tenants.cells.platformCore')}</span>
  if (!fleet?.placement) return <span className="text-foreground-muted">{t('tenants.cells.noPlacement')}</span>
  return <span className="text-foreground-secondary">{fleet.placement === 'pool' ? t('tenants.cells.sharedPool') : t('tenants.cells.ownServer')}</span>
}

/** Server types grouped, e.g. "t4g.medium × 2 · running". */
export function ServersCell({ fleet, known }: { fleet: TenantFleet | null; known: boolean }) {
  const t = useTranslations('controller.console')
  if (!known) return <span className="text-foreground-muted">—</span>
  const servers = fleet?.servers ?? []
  if (fleet?.platform) return <span className="text-foreground-secondary">{t('tenants.cells.clusterNodes', { count: fleet.platform.nodes })}</span>
  if (!servers.length) return <span className="text-foreground-muted">{fleet?.placement === 'pool' ? t('tenants.cells.pool') : t('tenants.cells.noPlacement')}</span>
  const byType = new Map<string, number>()
  for (const s of servers) byType.set(s.type, (byType.get(s.type) ?? 0) + 1)
  // i18n-keys: controller.console.tenants.cells.serverState.*
  const states = [...new Set(servers.map(s => s.state))]
    .map(s => (t.has(`tenants.cells.serverState.${camel(s)}`) ? t(`tenants.cells.serverState.${camel(s)}`) : s))
    .join(', ')
  return (
    <span className="text-foreground-secondary">
      {[...byType].map(([type, c]) => (c > 1 ? `${type} × ${c}` : type)).join(', ')} · {states}
    </span>
  )
}

/** Placeholder note shown where live fleet data would be (outside the cluster). */
export const FLEET_UNKNOWN = 'Live servers and pods are read from the cluster; unavailable here.'
