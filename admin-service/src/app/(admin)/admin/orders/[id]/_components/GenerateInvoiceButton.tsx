'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { Download, FilePlus, FileText, Loader2 } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { usePhoneConfirm } from '@/components/admin/kit/dialog'

export default function GenerateInvoiceButton({ orderId }: { orderId: string }) {
  const t = useTranslations('admin.commerce')
  const [loading, setLoading] = useState(false)
  const [invoiceNumber, setInvoiceNumber] = useState<string | null>(null)
  const toast = useActionToast()

  const handleGenerate = async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/orders/${orderId}/invoice`, {
        method: 'POST',
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error || t('orders.generateInvoice.failed'))
        return
      }
      setInvoiceNumber(data.invoiceNumber)
      toast.success(t('orders.generateInvoice.generated', { number: data.invoiceNumber }))
    } catch {
      toast.error(t('orders.generateInvoice.failed'))
    } finally {
      setLoading(false)
    }
  }

  const confirm = usePhoneConfirm({
    title: t('orders.generateInvoice.confirmTitle'),
    message: t('orders.generateInvoice.confirmMessage'),
    confirmLabel: t('orders.generateInvoice.confirmLabel'),
    run: handleGenerate,
  })

  if (invoiceNumber) {
    return (
      <a
        href={`/api/orders/${orderId}/invoice`}
        target="_blank"
        rel="noopener noreferrer"
        className={`control-md border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary ${phoneIcon}`}
        aria-label={t('orders.generateInvoice.numbered', { number: invoiceNumber })}
        title={t('orders.generateInvoice.numbered', { number: invoiceNumber })}
      >
        <Download className="h-4 w-4 max-md:h-5 max-md:w-5" />
        {t('orders.generateInvoice.invoice')}
      </a>
    )
  }

  const label = loading ? t('orders.generateInvoice.generating') : t('orders.generateInvoice.generate')

  return (
    <RequireWrite scope="orders:write">
      <button type="button" onClick={confirm.trigger} disabled={loading} aria-label={label} title={label} className={`control-md bg-accent-500 font-medium text-white hover:bg-accent-600 disabled:opacity-50 ${phoneIcon}`}>
        <FileText className="h-4 w-4 max-md:hidden" />
        {loading ? <Loader2 className="h-5 w-5 animate-spin md:hidden" /> : <FilePlus className="h-5 w-5 md:hidden" />}
        {label}
      </button>
      {confirm.dialog}
    </RequireWrite>
  )
}
