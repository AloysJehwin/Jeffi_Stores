'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import HoverCard from '@/components/ui/HoverCard'
import DraftConfirmModal from '@/components/admin/DraftConfirmModal'
import { useToast } from '@/contexts/ToastContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { moneyText } from '@/lib/orders/store-money'
import { ap } from '@/lib/shared/admin-path'
import {
  DataTable,
  Dialog,
  Field,
  Fields,
  StatusBadge,
  ACTIVE_STATUS,
  badgeCls,
  type DataCol, type LoadPage,
} from '@/components/admin/kit'
import CouponsMobileList from './CouponsMobileList'
import Ltr from '@/components/ui/Ltr'

export interface CouponRow {
  id: string
  code: string
  description: string | null
  discount_type: string
  discount_value: number
  min_purchase_amount: number | null
  usage_limit: number | null
  times_used: number
  valid_until: string | null
  is_active: boolean
  auto_generated: boolean
  generated_for_campaign: string | null
}

const expired = (c: CouponRow) => !!c.valid_until && new Date(c.valid_until) < new Date()
const uses = (c: CouponRow) => `${c.times_used}${c.usage_limit ? `/${c.usage_limit}` : ''}`

export default function CouponsTable({
  coupons,
  total,
  page,
  pageSize,
  loadPage,
  query,
  backUrl,
}: {
  coupons: CouponRow[]
  total: number
  page: number
  pageSize: number
  loadPage?: LoadPage<CouponRow>
  /** The list's own params, carried on page links as before. */
  query: Record<string, string | undefined>
  backUrl: string
}) {
  const router = useRouter()
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const india = useStoreIsIndia()
  const currency = useStoreConfig().region?.currency
  const money = (n: number | string) => moneyText(n, currency, String(n))
  const off = (c: CouponRow) =>
    c.discount_type === 'percentage'
      ? t('coupons.table.percentOff', { value: c.discount_value })
      : india
        ? t('coupons.table.rupeesOff', { value: c.discount_value })
        : t('coupons.table.amountOff', { value: money(c.discount_value) })
  const typeLabel = (type: string) =>
    type === 'percentage' ? t('coupons.types.percentage') : type === 'fixed' ? t('coupons.types.fixed') : type
  const shortDate = (d: string) => f.date(d, { day: 'numeric', month: 'numeric', year: 'numeric' })
  const { showToast } = useToast()
  const [open, setOpen] = useState<CouponRow | null>(null)
  const [editing, setEditing] = useState<CouponRow | null>(null)
  const viewHref = (c: CouponRow) => ap(`/admin/coupons/${c.id}?back=${encodeURIComponent(backUrl)}`)

  // Clone every param so advancing page keeps tab/filters/sort; otherwise the parent Suspense re-keys.
  const sp = useSearchParams()
  const pageHref = (p: number) => {
    const params = new URLSearchParams(sp.toString())
    if (p > 1) params.set('page', String(p))
    else params.delete('page')
    const qs = params.toString()
    return ap(`/admin/coupons${qs ? `?${qs}` : ''}`)
  }

  const [gone, setGone] = useState<Set<string>>(new Set())

  async function deleteCoupon(c: CouponRow) {
    const res = await fetch(`/api/admin/coupons/${c.id}`, { method: 'DELETE' })
    if (!res.ok) {
      showToast((await res.json().catch(() => ({})))?.error || t('coupons.table.deleteFailed'), 'error')
      return
    }
    setGone(g => new Set(g).add(String(c.id)))
    router.refresh()
  }

  const cols: DataCol<CouponRow>[] = [
    {
      key: 'code',
      label: t('coupons.columns.code'),
      sortParam: 'code',
      render: c => (
        <div className="flex flex-col gap-1">
          <HoverCard
            trigger={
              <Link
                href={viewHref(c)}
                className="font-mono font-bold text-accent-500 hover:text-accent-600 hover:underline"
                onClick={e => e.stopPropagation()}
              >
                {c.code}
              </Link>
            }
            align="left"
            side="bottom"
            width="270px"
          >
            <div className="space-y-2 p-3">
              <p className="break-all font-mono text-sm font-bold text-accent-500"><Ltr>{c.code}</Ltr></p>
              {c.description && <p className="text-xs text-foreground-secondary [overflow-wrap:anywhere]">{c.description}</p>}
              <div className="space-y-1 text-xs text-foreground-secondary">
                <div className="flex justify-between gap-4">
                  <span>{t('coupons.columns.discount')}</span>
                  <span className="font-semibold text-foreground">{off(c)}</span>
                </div>
                {c.min_purchase_amount && (
                  <div className="flex justify-between gap-4">
                    <span>{t('coupons.table.minPurchase')}</span>
                    <span className="text-foreground">{money(c.min_purchase_amount)}</span>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <span>{t('coupons.columns.usage')}</span>
                  <span className="text-foreground">{t('coupons.table.usesCount', { uses: uses(c) })}</span>
                </div>
                {c.valid_until && (
                  <div className="flex justify-between gap-4">
                    <span>{t('coupons.table.validUntil')}</span>
                    <span className={expired(c) ? 'text-red-500' : 'text-foreground'}>
                      {expired(c) ? t('coupons.table.dateExpired', { date: shortDate(c.valid_until) }) : shortDate(c.valid_until)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <span>{t('coupons.columns.status')}</span>
                  <StatusBadge status={String(c.is_active)} map={ACTIVE_STATUS} />
                </div>
              </div>
            </div>
          </HoverCard>
          {c.generated_for_campaign && <span className={`${badgeCls('blue')} w-fit`}>{c.generated_for_campaign}</span>}
        </div>
      ),
    },
    {
      key: 'type', exportKey: 'discount_type',
      label: t('coupons.columns.type'),
      sortParam: 'type',
      render: c => <span className="capitalize text-foreground-secondary">{typeLabel(c.discount_type)}</span>,
    },
    {
      key: 'value', exportKey: 'discount_value',
      label: t('coupons.columns.value'),
      sortParam: 'value',
      num: true,
      render: c => (
        <span className="font-medium">
          {c.discount_type === 'percentage' ? `${c.discount_value}%` : money(c.discount_value)}
        </span>
      ),
    },
    {
      key: 'min', exportKey: 'min_purchase',
      label: t('coupons.columns.minPurchase'),
      sortParam: 'min_purchase',
      num: true,
      hideBelow: 'lg',
      render: c => (
        <span className="text-foreground-secondary">{c.min_purchase_amount ? money(c.min_purchase_amount) : '—'}</span>
      ),
    },
    {
      key: 'usage', exportKey: 'times_used',
      label: t('coupons.columns.usage'),
      sortParam: 'usage',
      num: true,
      render: c => <span className="text-foreground-secondary">{uses(c)}</span>,
    },
    {
      key: 'valid', exportKey: 'valid_until',
      label: t('coupons.columns.validUntil'),
      sortParam: 'valid_until',
      sortType: 'date',
      hideBelow: 'lg',
      render: c =>
        c.valid_until ? (
          <span className={expired(c) ? 'text-red-500' : 'text-foreground-secondary'}>
            {shortDate(c.valid_until)}
          </span>
        ) : (
          <span className="text-foreground-muted">—</span>
        ),
    },
    {
      key: 'status', exportKey: 'active',
      label: t('coupons.columns.status'),
      sortParam: 'status',
      render: c => <StatusBadge status={String(c.is_active)} map={ACTIVE_STATUS} />,
    },
  ]

  return (
    <>
      <DataTable<CouponRow>
        mode="server"
        loadPage={loadPage}
        hide={r => gone.has(String(r.id))}
        rows={coupons}
        cols={cols}
        rowKey={c => c.id}
        exportKey="coupons"
        ownColumns={{ list: 'coupons' }}
        cardHead={{ title: 'code', status: 'status', amount: 'value' }}
        total={total}
        page={page}
        pageSize={pageSize}
        pageHref={pageHref}
        onRowClick={setOpen}
        mobile={rows => <CouponsMobileList coupons={rows} backUrl={backUrl} />}
        empty={{ title: t('coupons.table.emptyTitle'), body: t('coupons.table.emptyBody') }}
        rowActions={c => [
          {
            key: 'edit',
            kind: 'edit',
            label: t('coupons.table.edit'),
            onSelect: () => setEditing(c),
            scope: 'coupons:write',
          },
          {
            key: 'delete',
            kind: 'delete',
            label: t('coupons.table.deleteTitle'),
            scope: 'coupons:write',
            onSelect: () => deleteCoupon(c),
            confirm: {
              title: t('coupons.table.deleteTitle'),
              message: t('coupons.table.deleteMessage', { code: c.code }),
              confirmLabel: tc('actions.delete'),
              variant: 'danger',
            },
          },
        ]}
      />

      {editing && (
        <DraftConfirmModal
          entity="coupons"
          productId={editing.id}
          productName={editing.code}
          productSku={null}
          existingDraftId={null}
          backUrl={backUrl}
          onClose={() => setEditing(null)}
        />
      )}

      <Dialog
        open={!!open}
        onClose={() => setOpen(null)}
        title={open && <span className="font-mono"><Ltr>{open.code}</Ltr></span>}
        description={open?.description}
        zIndex="z-[300]"
        footer={
          open && (
            <Link
              href={viewHref(open)}
              onClick={() => setOpen(null)}
              className="control-md bg-accent-500 font-medium text-white hover:bg-accent-600"
            >
              {t('coupons.table.view')}
            </Link>
          )
        }
      >
        {open && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <StatusBadge status={String(open.is_active)} map={ACTIVE_STATUS} />
              {expired(open) && <span className={badgeCls('amber')}>{t('coupons.table.expired')}</span>}
              {open.generated_for_campaign && (
                <span className={badgeCls('blue')}>{t('coupons.table.campaign', { name: open.generated_for_campaign })}</span>
              )}
            </div>
            <Fields>
              <Field label={t('coupons.columns.discount')} value={off(open)} />
              <Field label={t('coupons.columns.type')} value={<span className="capitalize">{typeLabel(open.discount_type)}</span>} />
              {open.min_purchase_amount && <Field label={t('coupons.columns.minPurchase')} value={money(open.min_purchase_amount)} />}
              <Field label={t('coupons.columns.usage')} value={t('coupons.table.usesCount', { uses: uses(open) })} />
              {open.valid_until && (
                <Field
                  label={t('coupons.columns.validUntil')}
                  value={
                    <span className={expired(open) ? 'text-red-500' : ''}>
                      {shortDate(open.valid_until)}
                    </span>
                  }
                />
              )}
            </Fields>
          </div>
        )}
      </Dialog>
    </>
  )
}
