'use client'

import { useState } from 'react'
import { ExternalLink, Download, Mail, Trash2, FileText } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { moneyText } from '@/lib/orders/store-money'
import { useAp } from '@/contexts/AdminHostContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import { type Quotation, STATUS_COLORS } from '../QuotationsClient'
import { badgeCls } from '@/components/admin/kit/tones'
import { DraftLockBadge } from '@/components/admin/kit/draft-lock'
import Ltr from '@/components/ui/Ltr'

interface Props {
  quotations: Quotation[]
  canWrite: boolean
  sendingEmailId: string | null
  onSendEmail: (id: string) => void
  onDelete: (id: string) => void
  onConvert: (q: Quotation) => void
}

function fmt2(n: number | string) {
  return formatNumber(Number(n), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-foreground-muted">{label}</p>
      <p className="text-sm text-foreground font-medium [overflow-wrap:anywhere]">{value}</p>
    </div>
  )
}

export default function QuotationsMobileList({
  quotations,
  canWrite,
  sendingEmailId,
  onSendEmail,
  onDelete,
  onConvert,
}: Props) {
  const ap = useAp()
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const currency = useStoreConfig().region?.currency
  const cur = (v: number | string) => moneyText(Number(v), currency, fmt2(v))
  const fmtDate = (d: string) => (d ? f.date(d) : '')
  const statusLabel = (status: string) => (status === 'final' ? t('quotations.status.final') : t('quotations.status.draft'))
  const [selected, setSelected] = useState<Quotation | null>(null)
  // The action sheet takes the details sheet's place: one sheet at a time.
  const [actionsFor, setActionsFor] = useState<Quotation | null>(null)
  const confirm = useConfirm()

  async function deleteQuote(q: Quotation) {
    if (!(await confirm({ title: t('quotations.mobile.deleteTitle'), message: t('quotations.mobile.deleteMessage', { number: q.quote_number }), confirmLabel: tc('actions.delete'), variant: 'danger' }))) return
    onDelete(q.id)
  }

  function buildActions(q: Quotation): MobileAction[] {
    const actions: MobileAction[] = [
      {
        key: 'view',
        label: t('quotations.mobile.viewDetail'),
        icon: <ExternalLink className="w-4 h-4" />,
        href: ap(`/admin/quotations/${q.id}/view`),
      },
      {
        key: 'pdf',
        label: t('quotations.downloadPdf'),
        icon: <Download className="w-4 h-4" />,
        onSelect: () => window.open(`/api/admin/quotations/${q.id}/pdf`, '_blank', 'noopener,noreferrer'),
      },
    ]
    if (q.status === 'final' && q.consignee_email) {
      actions.push({
        key: 'email',
        label: t('quotations.mobile.sendEmail'),
        icon: <Mail className="w-4 h-4" />,
        disabled: sendingEmailId === q.id,
        onSelect: () => onSendEmail(q.id),
      })
    }
    if (q.status === 'final' && !q.converted_order_id && canWrite) {
      actions.push({
        key: 'convert',
        label: t('quotations.mobile.convert'),
        icon: <FileText className="w-4 h-4" />,
        onSelect: () => onConvert(q),
      })
    }
    if (q.status === 'final' && q.converted_order_id) {
      actions.push({
        key: 'invoiced',
        label: t('quotations.mobile.viewInvoice'),
        icon: <ExternalLink className="w-4 h-4" />,
        href: ap(`/admin/invoices/${q.converted_order_id}/view`),
      })
    }
    if (q.status === 'draft' && canWrite) {
      actions.push({
        key: 'delete',
        label: t('quotations.mobile.delete'),
        icon: <Trash2 className="w-4 h-4" />,
        danger: true,
        onSelect: () => deleteQuote(q),
      })
    }
    return actions
  }

  return (
    <div className="md:hidden space-y-3">
      {quotations.map(q => (
        <div key={q.id}>
          <MobileListCard ownId={q.id} ariaLabel={t('quotations.mobile.open', { number: q.quote_number })} href={ap(`/admin/quotations/${q.id}/view`)} name={q.quote_number} onTap={() => setSelected(q)}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 font-mono font-semibold text-sm text-foreground [overflow-wrap:anywhere]"><Ltr>{q.quote_number}</Ltr></div>
              <span className="font-semibold text-foreground text-sm shrink-0 tabular-nums">{cur(q.total_amount)}</span>
            </div>
            <div className="flex items-center justify-between gap-2 mt-2">
              <span className="text-sm text-foreground font-medium truncate" title={q.consignee_name || undefined}>{q.consignee_name || '—'}</span>
              <span className="text-xs text-foreground-muted shrink-0">{fmtDate(q.quote_date)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <span className={STATUS_COLORS[q.status] || badgeCls()}>
                {statusLabel(q.status)}
              </span>
              {q.converted_order_id && (
                <span className={badgeCls('blue')}>
                  {t('quotations.mobile.invoiced')}
                </span>
              )}
              <DraftLockBadge lock={q.lock} mine={q.lock?.mine} />
            </div>
          </MobileListCard>
        </div>
      ))}

      <MobileDetailSheet
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.quote_number}
        subtitle={selected ? fmtDate(selected.quote_date) : undefined}
        footer={
          <button
            type="button"
            onClick={() => {
              setActionsFor(selected)
              setSelected(null)
            }}
            className="w-full bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold py-3 max-md:min-h-control rounded-lg transition-colors"
          >
            {t('quotations.cols.actions')}
          </button>
        }
      >
        {selected && (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap gap-2">
              <span
                className={STATUS_COLORS[selected.status] || badgeCls()}
              >
                {statusLabel(selected.status)}
              </span>
              {selected.converted_order_id && (
                <span className={badgeCls('blue')}>
                  {t('quotations.mobile.invoiced')}
                </span>
              )}
            </div>
            <div>
              <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1">{t('quotations.cols.total')}</p>
              <p className="text-xl font-bold text-primary-500">{cur(selected.total_amount)}</p>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border-default pt-4">
              <Field label={t('quotations.cols.consignee')} value={selected.consignee_name || '—'} />
              <Field label={t('quotations.cols.phone')} value={selected.consignee_phone || '—'} />
              <Field
                label={t('quotations.cols.city')}
                value={
                  selected.consignee_city
                    ? `${selected.consignee_city}${selected.consignee_state ? `, ${selected.consignee_state}` : ''}`
                    : '—'
                }
              />
              <Field label={t('quotations.detail.email')} value={selected.consignee_email || '—'} />
            </div>
          </div>
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={!!actionsFor}
        onClose={() => setActionsFor(null)}
        title={actionsFor?.quote_number}
        actions={actionsFor ? buildActions(actionsFor) : []}
      />
    </div>
  )
}
