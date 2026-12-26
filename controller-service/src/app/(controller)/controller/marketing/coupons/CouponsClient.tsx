'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { Plus, TicketPercent } from 'lucide-react'
import { CopyValue, DataTable, DataToolbar, Kpi, StackedCard, TabAction, count, type DataCol } from '@/components/admin/kit'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { dateIN } from '@controller/components/admin/ecom/cells'
import type { CouponRow, CouponTotals } from '@controller/lib/platform-coupons/admin'
import type { CouponState } from '@controller/lib/platform-coupons/schema'
import { HOME, STATE_TONES, StateBadge, useGives, useRupees, useTakenOf } from './_components/shared'

const STATES = Object.keys(STATE_TONES) as CouponState[]

/** Marketing > Coupons. The server filters by ?state and ?search; `filtered` says that it did. */
export default function CouponsClient({ coupons, totals, filtered }: { coupons: CouponRow[]; totals: CouponTotals; filtered: boolean }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const locale = useLocale()
  const router = useRouter()
  const canWrite = useCanWrite('marketing:write')
  const rupees = useRupees()
  const gives = useGives()
  const takenOf = useTakenOf()
  const view = (c: CouponRow) => `${HOME}/${c.id}`

  const coupon = (c: CouponRow) => (
    <span className="flex min-w-0 flex-col md:max-w-[16rem]">
      <span className="flex min-w-0 items-center gap-1.5">
        <Link href={view(c)} onClick={e => e.stopPropagation()} className="min-w-0 max-md:relative max-md:hit-44 font-mono font-semibold text-foreground hover:text-accent-600">
          <bdi className="block truncate">{c.code}</bdi>
        </Link>
        <CopyValue value={c.code} />
      </span>
      <span className="truncate text-xs text-foreground-muted" title={c.name}>{c.name}</span>
    </span>
  )
  const benefits = (c: CouponRow) => c.benefits.map((b, i) => <span key={i} className="block">{gives(b)}</span>)
  const discount = (c: CouponRow) => (
    <>
      {rupees(c.discountInr)}
      {c.creditInr > 0 && <span className="block text-xs text-foreground-muted">{t('coupons.list.andCredit', { amount: rupees(c.creditInr) })}</span>}
    </>
  )

  const cols: DataCol<CouponRow>[] = [
    { key: 'code', label: t('coupons.list.coupon'), sort: c => c.code, render: coupon },
    { key: 'gives', label: t('coupons.list.gives'), wrap: true, render: c => <div className="min-w-[12rem] text-foreground-secondary">{benefits(c)}</div> },
    { key: 'state', label: t('tables.columns.status'), sort: c => STATES.indexOf(c.state), render: c => <StateBadge state={c.state} /> },
    { key: 'taken', label: t('coupons.list.taken'), num: true, sort: c => c.taken, render: takenOf },
    { key: 'used', label: t('coupons.list.used'), num: true, hideBelow: 'lg', sort: c => c.used, render: c => count(c.used) },
    { key: 'discount', label: t('coupons.list.discount'), num: true, sort: c => c.discountInr + c.creditInr, render: discount },
    { key: 'lastDay', label: t('coupons.list.lastDay'), hideBelow: 'lg', sort: c => c.endsAt ?? '9', render: c => dateIN(c.endsAt, locale) },
  ]
  // On phones the state and what it gives stand under the code, the figures below them.
  const head: DataCol<CouponRow> = {
    key: 'head',
    label: '',
    render: c => (
      <span className="flex flex-col gap-2">
        <span className="flex items-start justify-between gap-2">
          {coupon(c)}
          <StateBadge state={c.state} />
        </span>
        <span className="font-normal text-foreground-secondary">{benefits(c)}</span>
      </span>
    ),
  }

  return (
    <div className="space-y-5 max-md:space-y-4">
      {canWrite && <TabAction href={`${HOME}/new`} icon={<Plus className="h-4 w-4" />} label={t('coupons.new')} />}
      <WidgetArea area="console.marketing.coupons.kpis">
        <Kpi key="running" label={t('coupons.kpis.running')} value={count(totals.running)} />
        <Kpi key="owners" label={t('coupons.kpis.owners')} value={count(totals.owners)} />
        <Kpi key="discount" label={t('coupons.kpis.discount')} value={rupees(totals.discountInr)} />
        <Kpi key="wallet_credit" label={t('coupons.kpis.walletCredit')} value={rupees(totals.creditInr)} />
      </WidgetArea>
      <DataToolbar
        search={{ placeholder: t('coupons.list.search') }}
        filters={[{ name: 'state', label: t('tables.columns.status'), options: STATES.map(s => ({ value: s, label: t(`coupons.states.${s}`) })) }]}
      />
      <DataTable
        rows={coupons}
        cols={cols}
        rowKey={c => c.id}
        noun={t('coupons.noun')}
        onRowClick={c => router.push(view(c))}
        empty={
          filtered
            ? tc('empty.noResults')
            : { icon: <TicketPercent className="h-5 w-5" />, title: t('coupons.list.emptyTitle'), body: t('coupons.list.emptyBody'), action: canWrite ? { label: t('coupons.new'), href: `${HOME}/new` } : undefined }
        }
        mobileCard={c => <StackedCard r={c} cols={[head, ...cols.slice(3)]} onClick={() => router.push(view(c))} />}
      />
    </div>
  )
}
