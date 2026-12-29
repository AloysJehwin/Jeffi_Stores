'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { Eye, Trash2 } from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { useToast } from '@/contexts/ToastContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { moneyText } from '@/lib/orders/store-money'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useHasScope } from '@/contexts/AdminScopesContext'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import { StatusBadge, ACTIVE_STATUS, badgeCls } from '@/components/admin/kit'
import Ltr from '@/components/ui/Ltr'

interface CouponRow {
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
  generated_for_campaign: string | null
}

interface Props {
  coupons: CouponRow[]
  backUrl: string
}

export default function CouponsMobileList({ coupons, backUrl }: Props) {
  const router = useRouter()
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const india = useStoreIsIndia()
  const currency = useStoreConfig().region?.currency
  const money = (n: number | string) => moneyText(n, currency, String(n))
  const discountLabel = (c: CouponRow) =>
    c.discount_type === 'percentage'
      ? t('coupons.mobile.percentOff', { value: c.discount_value })
      : india
        ? t('coupons.mobile.rupeesOff', { value: c.discount_value })
        : t('coupons.table.amountOff', { value: money(c.discount_value) })
  const shortDate = (d: string) => f.date(d, { day: 'numeric', month: 'numeric', year: 'numeric' })
  const { showToast } = useToast()
  const confirm = useConfirm()
  const canWrite = useHasScope('coupons:write')

  const [selected, setSelected] = useState<CouponRow | null>(null)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  async function deleteCoupon(c: CouponRow) {
    const ok = await confirm({
      title: t('coupons.table.deleteTitle'),
      message: t('coupons.table.deleteMessage', { code: c.code }),
      confirmLabel: tc('actions.delete'),
      variant: 'danger',
    })
    if (!ok || busy) return
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/coupons/${c.id}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        showToast(data.error || t('coupons.table.deleteFailed'), 'error')
        return
      }
      setSelected(null)
      showToast(t('coupons.mobile.deleted', { code: c.code }), 'success')
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  function buildActions(c: CouponRow): MobileAction[] {
    const actions: MobileAction[] = [
      {
        key: 'view',
        label: t('coupons.mobile.view'),
        icon: <Eye className="w-4 h-4" />,
        onSelect: () => router.push(ap(`/admin/coupons/${c.id}?back=${encodeURIComponent(backUrl)}`)),
      },
    ]
    if (canWrite) {
      actions.push({
        key: 'delete',
        label: t('coupons.mobile.delete'),
        icon: <Trash2 className="w-4 h-4" />,
        danger: true,
        disabled: busy,
        onSelect: () => deleteCoupon(c),
      })
    }
    return actions
  }

  return (
    <div className="space-y-2">
      {coupons.map(c => (
        <div key={c.id}>
          <MobileListCard ownId={c.id} ariaLabel={t('coupons.mobile.open', { code: c.code })} onTap={() => setSelected(c)}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-mono font-bold text-accent-500 truncate" title={c.code}><Ltr>{c.code}</Ltr></div>
                {c.generated_for_campaign && (
                  <span className={`${badgeCls('blue')} mt-1 w-fit`}>{c.generated_for_campaign}</span>
                )}
              </div>
              <StatusBadge status={String(c.is_active)} map={ACTIVE_STATUS} />
            </div>
            {c.description && <p className="text-sm text-foreground-secondary mt-2 line-clamp-2" title={c.description}>{c.description}</p>}
            <div className="text-xs text-foreground-muted mt-1">
              {discountLabel(c)}
              {c.valid_until && ` · ${t('coupons.mobile.expiresOn', { date: shortDate(c.valid_until) })}`}
            </div>
          </MobileListCard>
        </div>
      ))}

      <MobileDetailSheet
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.code}
        subtitle={selected ? discountLabel(selected) : undefined}
        footer={
          <button
            type="button"
            onClick={() => setActionsOpen(true)}
            className="control-md w-full bg-accent-500 font-semibold text-white hover:bg-accent-600"
          >
            {t('coupons.mobile.actions')}
          </button>
        }
      >
        {selected && (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap gap-2">
              <StatusBadge status={String(selected.is_active)} map={ACTIVE_STATUS} />
              {selected.generated_for_campaign && (
                <span className={badgeCls('blue')}>{selected.generated_for_campaign}</span>
              )}
            </div>
            {selected.description && <p className="text-sm text-foreground">{selected.description}</p>}
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border-default pt-4">
              <div>
                <p className="text-xs text-foreground-muted">{t('coupons.columns.discount')}</p>
                <p className="text-sm text-foreground font-medium">{discountLabel(selected)}</p>
              </div>
              <div>
                <p className="text-xs text-foreground-muted">{t('coupons.mobile.minPurchase')}</p>
                <p className="text-sm text-foreground font-medium">
                  {selected.min_purchase_amount
                    ? india ? t('coupons.mobile.rupees', { amount: selected.min_purchase_amount }) : money(selected.min_purchase_amount)
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-foreground-muted">{t('coupons.columns.usage')}</p>
                <p className="text-sm text-foreground font-medium">
                  {selected.times_used}
                  {selected.usage_limit ? ` / ${selected.usage_limit}` : ''}
                </p>
              </div>
              <div>
                <p className="text-xs text-foreground-muted">{t('coupons.columns.expires')}</p>
                <p className="text-sm text-foreground font-medium">
                  {selected.valid_until ? shortDate(selected.valid_until) : t('coupons.mobile.noExpiry')}
                </p>
              </div>
            </div>
          </div>
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={actionsOpen && !!selected}
        onClose={() => setActionsOpen(false)}
        title={selected?.code}
        actions={selected ? buildActions(selected) : []}
      />
    </div>
  )
}
