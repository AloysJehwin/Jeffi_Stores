'use client'

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { DataTable, type DataCol } from '@/components/admin/kit'
import { Badge } from '@/components/admin/kit/core'
import { DeltaChip } from '@/components/admin/dashboard'
import { TenantStatus } from '@controller/components/admin/ecom/cells'
import { SPEND_CATEGORIES, type SpendCategory, type TenantSpendRow } from '@controller/lib/overviews/tenant-spend-types'
import { asPct } from '../../_components/overview/palette'
import { inr } from '../../billing/_components/profitability/palette'
import { categoryText, spendHref } from './palette'
import Ltr from '@/components/ui/Ltr'

const HIDE: Partial<Record<SpendCategory, 'lg' | 'xl'>> = { sms: 'lg', email: 'lg', push: 'xl', apis: 'xl', delivery: 'lg', other: 'xl' }

const money = (v: number) => (v ? <span className="tabular-nums text-foreground-secondary">{inr(v)}</span> : <span className="text-foreground-muted">–</span>)

/** One row per store, Jeffi Stores among them: the period's spend, each category and the change. A row opens the
 *  store's Spend page with the period kept. */
export default function SpendTable({ rows, category }: { rows: TenantSpendRow[]; category?: SpendCategory | null }) {
  const t = useTranslations('controller.console')
  const router = useRouter()
  const sp = useSearchParams()
  const view = (r: TenantSpendRow) => spendHref(`/spend/${r.id}`, { from: sp?.get('from'), to: sp?.get('to') }, category ? { tab: category } : {})
  const name = (r: TenantSpendRow) => (
    <div className="min-w-0 max-w-[14rem] xl:max-w-[18rem]">
      <p className="flex items-center gap-1.5 font-medium text-foreground">
        <span className="truncate" title={r.name}>{r.name}</span>
        {r.flagship && <Badge tone="blue">{t('spend.flagship')}</Badge>}
      </p>
      <p className="truncate text-xs text-foreground-muted" title={r.slug}><Ltr>{r.slug}</Ltr></p>
    </div>
  )
  const cols: DataCol<TenantSpendRow>[] = [
    { key: 'name', label: t('tables.columns.store'), sort: r => r.name.toLowerCase(), render: name },
    { key: 'status', label: t('tables.columns.status'), hideBelow: 'md', sort: r => r.status, render: r => <TenantStatus status={r.status} /> },
    { key: 'total', label: t('spend.table.total'), num: true, sort: r => r.total.cur, render: r => <span className="font-semibold tabular-nums text-foreground">{inr(r.total.cur)}</span> },
    ...SPEND_CATEGORIES.map<DataCol<TenantSpendRow>>(c => ({ key: c, label: categoryText(t, c), num: true, hideBelow: HIDE[c], sort: r => r.by[c], render: r => money(r.by[c]) })),
    { key: 'change', label: t('spend.table.change'), num: true, sortType: 'number', sort: r => r.total.delta ?? -Infinity, render: r => <DeltaChip value={asPct(r.total.delta)} invert /> },
  ]
  return (
    <DataTable
      rows={rows}
      cols={cols}
      rowKey={r => r.id}
      noun={t('tables.nouns.stores')}
      empty={t('spend.table.empty')}
      onRowClick={r => router.push(view(r))}
      mobileCard={r => (
        <Link href={view(r)} className="block rounded-xl border border-border-default bg-surface-elevated p-3 space-y-2 active:bg-surface-secondary">
          <div className="flex items-start justify-between gap-2">
            {name(r)}
            <TenantStatus status={r.status} />
          </div>
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="min-w-0 truncate text-foreground-muted">
              {SPEND_CATEGORIES.filter(c => r.by[c] > 0)
                .map(c => categoryText(t, c))
                .join(' · ') || t('spend.table.none')}
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-foreground">{inr(r.total.cur)}</span>
          </div>
        </Link>
      )}
    />
  )
}
