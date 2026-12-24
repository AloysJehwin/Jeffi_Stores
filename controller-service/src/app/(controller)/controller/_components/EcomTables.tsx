'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { Receipt, Server, Trash2, Radar } from 'lucide-react'
import { DataTable, badgeCls, StatusBadge, useActionToast, type DataCol } from '@/components/admin/kit'
import { usePrompt } from '@/contexts/ConfirmContext'
import IconButton from '@/components/ui/IconButton'
import {
  CostCell,
  FlagshipBadge,
  JOB_STATUS,
  PlacementCell,
  RunningCell,
  ServersCell,
  SpendCell,
  StoreCell,
  TenantStatus,
  bytes,
  dateIN,
  dateTimeIN,
  abroadText,
  inr,
  inrHr,
  money,
  statusMapIn,
  storeHost,
} from '@controller/components/admin/ecom/cells'
import { purgeCustomers, usePurgeCustomer } from '@controller/components/admin/ecom/PurgeCustomerButton'
import type { EcomRow } from '@controller/lib/ecom/rows'
import type { Translate } from '@controller/components/controller/infrastructure/format'

// Client tables for the Ecom Store list pages (columns hold functions, so they live here).
// `fleetKnown` is false outside the cluster: fleet columns then show "—".

type Props = { rows: EcomRow[]; fleetKnown: boolean }

const num = (v: number | null | undefined) => (v == null ? -Infinity : Number(v))
const priceMonth = (t: EcomRow) => t.price_inr_month ?? t.cost.priceMonth
const muted = (s: ReactNode = '—') => <span className="text-foreground-muted">{s}</span>
const store = (t: EcomRow) => (
  <div className="max-w-[14rem] xl:max-w-[18rem]">
    <StoreCell t={t} />
  </div>
)

/** Rupees, red with a leading minus when negative. */
function Money({ v, signed }: { v: number | null | undefined; signed?: boolean }) {
  if (v == null) return muted()
  const neg = signed && v < 0
  return <span className={`tabular-nums ${neg ? 'text-red-600 dark:text-red-400' : 'text-foreground-secondary'}`}>{neg ? `−${inr(-v)}` : inr(v)}</span>
}

/** 30-day sales: rupees, then each other currency the store sold in, in its own. */
function Gmv({ t }: { t: EcomRow }) {
  const others = Object.entries(t.gmv_30d_other ?? {})
  if (!others.length) return <Money v={t.gmv_30d} />
  const parts = [...(t.gmv_30d ? [inr(t.gmv_30d)] : []), ...others.map(([c, v]) => money(v, c))]
  return <span className="tabular-nums text-foreground-secondary">{parts.join(' · ')}</span>
}

/** The country column, only when some store is abroad: a fleet in India reads as before. */
const regionCol = (tr: Translate, rows: EcomRow[], locale: string): DataCol<EcomRow>[] =>
  rows.some(r => abroadText(r))
    ? [{ key: 'country', label: tr('tables.columns.country'), hideBelow: 'lg', sort: t => abroadText(t, locale) ?? '', render: t => <span className="text-foreground-secondary">{abroadText(t, locale) ?? '—'}</span> }]
    : []

const reviewChip = (tr: Translate) => <span className={badgeCls('amber')}>{tr('tables.needsReview')}</span>

/** Mobile card: the body links to the detail page; an optional icon action sits top-right, outside the link. */
function Card({ href, title, sub, badges, left, right, action }: { href: string; title: string; sub: string; badges: ReactNode; left?: ReactNode; right?: ReactNode; action?: ReactNode }) {
  return (
    <div className="relative rounded-xl border border-border-default bg-surface-elevated">
      <Link href={href} className="block p-3 space-y-2 rounded-xl active:bg-surface-secondary">
        <div className={`flex items-start justify-between gap-2 ${action ? 'pr-9' : ''}`}>
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground truncate" title={title}>{title}</p>
            <p className="text-xs text-foreground-muted truncate" title={sub}>{sub}</p>
          </div>
          <div className="shrink-0 flex flex-col items-end gap-1">{badges}</div>
        </div>
        {(left || right) && (
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="min-w-0 truncate text-foreground-muted">{left}</span>
            <span className="shrink-0 font-semibold text-foreground tabular-nums">{right}</span>
          </div>
        )}
      </Link>
      {action && <div className="absolute right-1.5 top-1.5">{action}</div>}
    </div>
  )
}

const sub = (tr: Translate, t: EcomRow) => (t.isStore ? storeHost(t) : tr('tables.apiWorkspace'))

// ── Customers ────────────────────────────────────────────────────────────────

export function EcomCustomersTable({ rows, fleetKnown }: Props) {
  const tr = useTranslations('controller.console')
  const common = useTranslations('common')
  const locale = useLocale()
  const router = useRouter()
  const toast = useActionToast()
  const prompt = usePrompt()
  const purge = usePurgeCustomer()
  const [busy, setBusy] = useState<string | null>(null)
  const view = (t: EcomRow) => `/tenants/${t.id}?tab=overview`
  const deletable = (t: EcomRow) => t.isStore && t.purgeable

  const del = async (t: EcomRow) => {
    setBusy(t.id)
    try {
      await purge(t)
    } finally {
      setBusy(null)
    }
  }

  const bulkDelete = async (sel: EcomRow[]) => {
    const go = sel.filter(deletable)
    const skipped = sel.length - go.length
    if (!go.length) {
      toast.warning(tr('tables.purge.noneDeletable'))
      return
    }
    const names = go.map(t => t.slug)
    const list = names.length > 12 ? tr('tables.purge.andMore', { names: names.slice(0, 12).join(', '), count: names.length - 12 }) : names.join(', ')
    const skip = skipped ? `\n\n${tr('tables.purge.skipped', { count: skipped })}` : ''
    const typed = await prompt({
      title: tr('tables.purge.title', { count: go.length }),
      message: `${list}\n\n${tr('tenants.purge.warning')}${skip}\n\n${tr('tables.purge.typeToConfirm', { word: 'DELETE' })}`,
      placeholder: 'DELETE',
      confirmLabel: tr('tables.purge.confirm', { count: go.length }),
    })
    if (typed == null) return
    if (typed !== 'DELETE') {
      toast.error(tr('tables.purge.notTyped', { word: 'DELETE' }))
      return
    }
    const results = await purgeCustomers(go)
    const ok = results.filter(r => r.ok)
    const failed = results.filter(r => !r.ok)
    if (ok.length) {
      const done = { count: ok.length, slugs: ok.map(r => r.slug).join(', ') }
      toast.success(skipped ? tr('tables.purge.deletedSkipped', { ...done, skipped }) : tr('tables.purge.deleted', done))
    }
    if (failed.length) toast.error(tr('tables.purge.notDeleted', { list: failed.map(r => `${r.slug} (${r.error})`).join('; ') }))
    if (ok.length) router.refresh()
  }

  const cols: DataCol<EcomRow>[] = [
    { key: 'name', label: tr('tables.columns.customer'), sort: t => t.display_name.toLowerCase(), render: store },
    {
      key: 'plan',
      label: tr('tables.columns.plan'),
      hideBelow: 'lg',
      sort: t => (t.isStore ? t.plan || '' : '~'),
      render: t => (t.isStore ? <span className="capitalize text-foreground-secondary">{t.plan || '—'}</span> : <span className={badgeCls('blue')}>{tr('tables.payAsYouGo')}</span>),
    },
    ...regionCol(tr, rows, locale),
    {
      key: 'running',
      label: tr('tables.columns.running'),
      hideBelow: 'lg',
      sortType: 'number',
      sort: t => (t.isStore ? num(t.serversRunning) * 1000 + (t.fleet?.pods.ready ?? 0) : -Infinity),
      render: t => (t.isStore ? <RunningCell fleet={t.fleet} known={fleetKnown} servers={t.serversRunning} /> : muted()),
    },
    {
      key: 'price',
      label: tr('tables.columns.priceMonth'),
      num: true,
      sort: t => (t.isStore ? num(priceMonth(t)) : -Infinity),
      render: t => (t.isStore ? <CostCell price={priceMonth(t)} aws={t.cost.awsMonth} actual={t.cost.actualMonth} /> : muted()),
    },
    {
      key: 'spend',
      label: tr('tables.columns.spendMtd'),
      num: true,
      hideBelow: 'xl',
      sort: t => num(t.cost.mtdEstimate),
      render: t => (t.isStore ? <SpendCell mtd={t.cost.mtdEstimate} actual={t.cost.actualMtd} /> : muted()),
    },
    {
      key: 'status',
      label: tr('tables.columns.status'),
      sort: t => (t.needs_review ? ' ' : '') + t.status,
      render: t => (
        <span className="inline-flex flex-wrap items-center gap-1">
          <TenantStatus status={t.status} />
          {t.needs_review && reviewChip(tr)}
          {t.store_request && <span className={badgeCls('amber')}>{tr('tables.storeUpgrade')}</span>}
        </span>
      ),
    },
    { key: 'created', label: tr('tables.columns.created'), hideBelow: 'xl', sortParam: 'created_at', sortType: 'date', sort: t => new Date(t.created_at).getTime(), render: t => muted(dateIN(t.created_at, locale)) },
  ]

  return (
    <DataTable
      rows={rows}
      cols={cols}
      rowKey={t => t.id}
      noun={tr('tables.nouns.customers')}
      empty={tr('tables.noCustomers')}
      onRowClick={t => router.push(view(t))}
      selectable
      bulkActions={[{ key: 'delete', label: common('actions.delete'), icon: <Trash2 className="w-4 h-4" />, danger: true, onRun: bulkDelete }]}
      rowActions={t => [
        { key: 'view', kind: 'view', href: view(t) },
        { key: 'instance', label: tr('tables.actions.instance'), icon: Server, href: `/instances/${t.id}`, hidden: !t.isStore },
        { key: 'billing', label: tr('tables.actions.billing'), icon: Receipt, href: `/billing/${t.id}`, hidden: !t.isStore },
        { key: 'support', label: tr('tables.actions.tenant360'), icon: Radar, href: `/support/tenants/${t.id}` },
        // Not `danger`: that would add a second confirm before the type-the-slug prompt.
        { key: 'delete', label: common('actions.delete'), icon: Trash2, variant: 'danger', hidden: !deletable(t), busy: busy === t.id, onSelect: () => del(t) },
      ]}
      mobileCard={t => (
        <Card
          href={view(t)}
          title={t.display_name}
          sub={sub(tr, t)}
          badges={
            <>
              {t.kind === 'flagship' && <FlagshipBadge />}
              <TenantStatus status={t.status} />
              {t.needs_review && reviewChip(tr)}
            </>
          }
          left={t.isStore ? <span className="capitalize">{t.plan || tr('tables.noPlan')}</span> : tr('tables.payAsYouGoServices')}
          right={t.isStore ? (priceMonth(t) == null ? '—' : tr('tables.perMonth', { amount: inr(priceMonth(t)) })) : null}
          action={
            deletable(t) ? <IconButton icon={Trash2} label={common('actions.delete')} variant="danger" size="sm" busy={busy === t.id} onClick={() => del(t)} /> : null
          }
        />
      )}
    />
  )
}

// ── Instances ────────────────────────────────────────────────────────────────

function PodsCell({ t, known }: { t: EcomRow; known: boolean }) {
  const tr = useTranslations('controller.console')
  if (!known) return muted()
  const p = t.fleet?.pods
  if (!p?.total) return muted(tr('tables.none'))
  return <span className={`tabular-nums ${p.ready === p.total ? 'text-foreground-secondary' : 'text-amber-600 dark:text-amber-400'}`}>{p.ready}/{p.total}</span>
}

/** On-server Postgres, or the RDS instance (first label of the endpoint) the store's database lives on. */
function DbCell({ t }: { t: EcomRow }) {
  const tr = useTranslations('controller.console')
  const db = t.applied?.db
  const pg = t.fleet?.postgresReady
  if (db?.mode === 'node' || pg != null)
    return (
      <span className="text-foreground-secondary">
        {pg === false
          ? tr.rich('tables.db.onServerNotReady', { warn: c => <span className="text-amber-600 dark:text-amber-400">{c}</span> })
          : tr('tables.db.onServer')}
      </span>
    )
  if (!t.rds_endpoint) return muted()
  const kind = db?.mode === 'shared' ? tr('tables.db.shared') : db?.class || 'RDS'
  return (
    <div className="max-w-[12rem]">
      <p className="text-foreground-secondary">{kind}</p>
      <p className="font-mono text-xs text-foreground-muted truncate" title={t.rds_endpoint}>{t.rds_endpoint.split('.')[0]}</p>
    </div>
  )
}

const dbSort = (t: EcomRow) => (t.applied?.db?.mode === 'node' || t.fleet?.postgresReady != null ? 'a' : t.rds_endpoint ? `b${t.rds_endpoint}` : 'z')

export function EcomInstancesTable({ rows, fleetKnown }: Props) {
  const tr = useTranslations('controller.console')
  const router = useRouter()
  const view = (t: EcomRow) => `/instances/${t.id}`
  const cols: DataCol<EcomRow>[] = [
    { key: 'name', label: tr('tables.columns.store'), sort: t => t.display_name.toLowerCase(), render: store },
    { key: 'placement', label: tr('tables.columns.placement'), hideBelow: 'lg', sort: t => t.fleet?.placement || '~', render: t => <PlacementCell fleet={t.fleet} known={fleetKnown} /> },
    { key: 'servers', label: tr('tables.columns.servers'), sortType: 'number', sort: t => num(t.serversRunning), render: t => <ServersCell fleet={t.fleet} known={fleetKnown} /> },
    { key: 'pods', label: tr('tables.columns.podsReady'), sortType: 'number', sort: t => (t.fleet ? t.fleet.pods.ready - t.fleet.pods.total : -Infinity), render: t => <PodsCell t={t} known={fleetKnown} /> },
    { key: 'db', label: tr('tables.columns.database'), hideBelow: 'lg', sort: dbSort, render: t => <DbCell t={t} /> },
    { key: 'storage', label: tr('tables.columns.storage'), num: true, hideBelow: 'xl', sort: t => num(t.s3_usage_bytes), render: t => <span className="text-foreground-secondary">{bytes(t.s3_usage_bytes)}</span> },
    { key: 'aws', label: tr('tables.columns.awsMonth'), num: true, sort: t => num(t.cost.awsMonth), render: t => <Money v={t.cost.awsMonth} /> },
    {
      key: 'rate',
      label: tr('tables.columns.priceHour'),
      num: true,
      hideBelow: 'lg',
      sort: t => num(t.rate_inr_hour ?? t.cost.priceHour),
      render: t => <span className="text-foreground-secondary">{inrHr(t.rate_inr_hour ?? t.cost.priceHour)}</span>,
    },
  ]
  return (
    <DataTable
      rows={rows}
      cols={cols}
      rowKey={t => t.id}
      noun={tr('tables.nouns.stores')}
      empty={tr('tables.noStores')}
      onRowClick={t => router.push(view(t))}
      mobileCard={t => (
        <Card
          href={view(t)}
          title={t.display_name}
          sub={sub(tr, t)}
          badges={
            <>
              {t.kind === 'flagship' && <FlagshipBadge />}
              <TenantStatus status={t.status} />
            </>
          }
          left={<RunningCell fleet={t.fleet} known={fleetKnown} servers={t.serversRunning} />}
          right={t.cost.awsMonth == null ? null : tr('tables.awsPerMonth', { amount: inr(t.cost.awsMonth) })}
        />
      )}
    />
  )
}

// ── Billing ──────────────────────────────────────────────────────────────────

export function EcomBillingTable({ rows }: { rows: EcomRow[] }) {
  const tr = useTranslations('controller.console')
  const locale = useLocale()
  const router = useRouter()
  const view = (t: EcomRow) => `/billing/${t.id}`
  const cols: DataCol<EcomRow>[] = [
    { key: 'name', label: tr('tables.columns.store'), sort: t => t.display_name.toLowerCase(), render: store },
    { key: 'plan', label: tr('tables.columns.plan'), hideBelow: 'lg', sort: t => t.plan || '', render: t => <span className="capitalize text-foreground-secondary">{t.plan || '—'}</span> },
    ...regionCol(tr, rows, locale),
    { key: 'price', label: tr('tables.columns.priceMonth'), num: true, sort: t => num(priceMonth(t)), render: t => <Money v={priceMonth(t)} /> },
    { key: 'aws', label: tr('tables.columns.awsMonth'), num: true, hideBelow: 'lg', sort: t => num(t.cost.awsMonth), render: t => <Money v={t.cost.awsMonth} /> },
    { key: 'margin', label: tr('tables.columns.marginMonth'), num: true, sort: t => num(t.cost.marginMonth), render: t => <Money v={t.cost.marginMonth} signed /> },
    { key: 'mtd', label: tr('tables.columns.spendMtd'), num: true, hideBelow: 'xl', sort: t => num(t.cost.actualMtd ?? t.cost.mtdEstimate), render: t => <SpendCell mtd={t.cost.mtdEstimate} actual={t.cost.actualMtd} /> },
    { key: 'gmv', label: tr('tables.columns.gmv30d'), num: true, hideBelow: 'xl', sort: t => t.gmv_30d, render: t => <Gmv t={t} /> },
    { key: 'commission', label: tr('tables.columns.commission30d'), num: true, hideBelow: 'lg', sort: t => t.commission_30d, render: t => <Money v={t.commission_30d} /> },
    { key: 'wallet', label: tr('tables.columns.wallet'), num: true, hideBelow: 'lg', sort: t => num(t.wallet_balance), render: t => <Money v={t.wallet_balance} signed /> },
    { key: 'payout', label: tr('tables.columns.payout'), hideBelow: 'xl', sort: t => (t.daily_payout ? 0 : 1), render: t => <span className="text-foreground-secondary">{t.daily_payout ? tr('tables.dailyPayout') : tr('tables.weeklyPayout')}</span> },
  ]
  return (
    <DataTable
      rows={rows}
      cols={cols}
      rowKey={t => t.id}
      noun={tr('tables.nouns.stores')}
      empty={tr('tables.noStores')}
      onRowClick={t => router.push(view(t))}
      mobileCard={t => (
        <Card
          href={view(t)}
          title={t.display_name}
          sub={sub(tr, t)}
          badges={
            <>
              {t.kind === 'flagship' && <FlagshipBadge />}
              <TenantStatus status={t.status} />
            </>
          }
          left={tr.rich('tables.margin', { amount: () => <Money v={t.cost.marginMonth} signed /> })}
          right={priceMonth(t) == null ? '—' : tr('tables.perMonth', { amount: inr(priceMonth(t)) })}
        />
      )}
    />
  )
}

// ── Store status ─────────────────────────────────────────────────────────────

function JobCell({ t }: { t: EcomRow }) {
  const tr = useTranslations('controller.console')
  if (!t.job_status) return muted()
  return (
    <span className="inline-flex items-center gap-1.5">
      <StatusBadge status={t.job_status} map={statusMapIn(tr, 'jobStatus', JOB_STATUS)} title={t.job_status === 'failed' ? t.job_error : null} />
      {t.job_step && t.job_status !== 'done' && <span className="max-w-[10rem] truncate text-xs text-foreground-muted" title={t.job_step}>{t.job_step}</span>}
    </span>
  )
}

const domains = (t: EcomRow) => {
  const all = t.custom_domain?.split(', ').filter(Boolean) ?? []
  return all.length ? `${all[0]}${all.length > 1 ? ` +${all.length - 1}` : ''}` : null
}

export function EcomStoreStatusTable({ rows, fleetKnown }: Props) {
  const tr = useTranslations('controller.console')
  const locale = useLocale()
  const router = useRouter()
  const view = (t: EcomRow) => `/store-status/${t.id}`
  const cols: DataCol<EcomRow>[] = [
    { key: 'name', label: tr('tables.columns.store'), sort: t => t.display_name.toLowerCase(), render: store },
    { key: 'status', label: tr('tables.columns.status'), sort: t => t.status, render: t => <TenantStatus status={t.status} /> },
    {
      key: 'serving',
      label: tr('tables.columns.serving'),
      sortType: 'number',
      sort: t => (t.fleet?.pods.total ? t.fleet.pods.ready / t.fleet.pods.total : -1),
      render: t => <RunningCell fleet={t.fleet} known={fleetKnown} servers={t.serversRunning} />,
    },
    { key: 'job', label: tr('tables.columns.provisioning'), sort: t => t.job_status || '~', render: t => <JobCell t={t} /> },
    { key: 'kyc', label: tr('tables.columns.kyc'), hideBelow: 'lg', sort: t => (t.needs_review ? 0 : 1), render: t => (t.needs_review ? reviewChip(tr) : muted()) },
    { key: 'domain', label: tr('tables.columns.domain'), hideBelow: 'xl', sort: t => domains(t) || '~', render: t => <span className="text-foreground-secondary">{domains(t) ?? '—'}</span> },
    {
      key: 'updated',
      label: tr('tables.columns.updated'),
      hideBelow: 'lg',
      sortType: 'date',
      sort: t => (t.job_updated_at ? new Date(t.job_updated_at).getTime() : 0),
      render: t => muted(dateTimeIN(t.job_updated_at, locale)),
    },
  ]
  return (
    <DataTable
      rows={rows}
      cols={cols}
      rowKey={t => t.id}
      noun={tr('tables.nouns.stores')}
      empty={tr('tables.noStores')}
      onRowClick={t => router.push(view(t))}
      mobileCard={t => (
        <Card
          href={view(t)}
          title={t.display_name}
          sub={sub(tr, t)}
          badges={
            <>
              {t.kind === 'flagship' && <FlagshipBadge />}
              <TenantStatus status={t.status} />
              {t.job_status && t.job_status !== 'done' && <StatusBadge status={t.job_status} map={statusMapIn(tr, 'jobStatus', JOB_STATUS)} />}
            </>
          }
          left={<RunningCell fleet={t.fleet} known={fleetKnown} servers={t.serversRunning} />}
          right={t.needs_review ? <span className="text-amber-600 dark:text-amber-400">{tr('tables.needsReview')}</span> : null}
        />
      )}
    />
  )
}
