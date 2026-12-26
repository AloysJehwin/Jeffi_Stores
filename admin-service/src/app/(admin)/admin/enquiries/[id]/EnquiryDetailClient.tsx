'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { FileText, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { ChangeLog } from '@/components/admin/change-log'
import { api, Badge, Card, DetailHeader, EntityPage, Field, Fields, QUOTATION_STATUS, StatusBadge, useActionToast, type KitAction } from '@/components/admin/kit'
import ShareMenu from '@/components/admin/share/ShareMenu'
import { useAp } from '@/contexts/AdminHostContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import type { EnquiryDetail } from '@/lib/enquiries/detail'
import { ENQUIRIES_PATH, sourceName } from '@/lib/enquiries/sources'
import type { Person } from '@/lib/tasks/types'
import { enquiryKind, enquiryStatus } from '../_status'
import EnquiryAsk from './_components/EnquiryAsk'
import EnquiryBuyer from './_components/EnquiryBuyer'
import EnquiryHistory from './_components/EnquiryHistory'
import EnquiryProduct from './_components/EnquiryProduct'
import EnquiryWork from './_components/EnquiryWork'

export type ChangeEnquiry = (change: Record<string, unknown>) => Promise<boolean>

export default function EnquiryDetailClient({ initial, people, me }: { initial: EnquiryDetail; people: Person[]; me: string | null }) {
  const t = useTranslations('admin.customers')
  const tc = useTranslations('common')
  const ap = useAp()
  const router = useRouter()
  const sf = useStoreFormatters()
  const toast = useActionToast()
  const canWrite = useCanWrite('enquiries')
  const canQuote = useCanWrite('quotations') && canWrite
  const [e, setE] = useState(initial)
  const [version, setVersion] = useState(0)
  const url = `/api/admin/enquiries/${e.id}`
  const source = sourceName(e.source)

  const show = (next: EnquiryDetail) => {
    setE(next)
    setVersion(v => v + 1)
  }
  const reload = () =>
    void api<{ enquiry?: EnquiryDetail }>(url)
      .then(({ ok, data }) => ok && data.enquiry && show(data.enquiry))
      .catch(() => {})
  useLiveRefresh(reload)

  const change: ChangeEnquiry = async json => {
    try {
      const { ok, data } = await api<{ enquiry?: EnquiryDetail }>(url, { method: 'PATCH', json })
      if (ok && data.enquiry) {
        show(data.enquiry)
        return true
      }
      toast.error(data.error || t('enquiries.detail.saveFailed'))
    } catch {
      toast.error(t('enquiries.detail.saveFailed'))
    }
    return false
  }

  const quote = async () => {
    try {
      const { ok, data } = await api<{ quotationId?: string }>(`${url}/quotation`, { method: 'POST' })
      if (!ok || !data.quotationId) return toast.error(data.error || t('enquiries.detail.quoteFailed'))
      router.push(ap(`/admin/quotations?view=editor&edit=${data.quotationId}`))
    } catch {
      toast.error(t('enquiries.detail.quoteFailed'))
    }
  }

  const remove = async () => {
    try {
      const { ok, data } = await api(url, { method: 'DELETE' })
      if (!ok) return toast.error(data.error || t('enquiries.detail.deleteFailed'))
      toast.success(t('enquiries.detail.deleted'))
      router.push(ap(ENQUIRIES_PATH))
    } catch {
      toast.error(t('enquiries.detail.deleteFailed'))
    }
  }

  const q = e.quotation
  const quoteHref = q && ap(q.status === 'draft' && canQuote ? `/admin/quotations?view=editor&edit=${q.id}` : `/admin/quotations/${q.id}/view`)
  const primary: KitAction | undefined = q
    ? q.number
      ? { label: t('enquiries.detail.openQuotation'), icon: FileText, href: quoteHref!, compact: true }
      : undefined
    : canQuote
      ? { label: t('enquiries.detail.makeQuotation'), icon: FileText, onClick: quote, compact: true }
      : undefined
  const title = e.product_name || e.category_name || e.subject || t('enquiries.detail.from', { source })

  return (
    <EntityPage
      header={
        <DetailHeader
          back={{ href: ap(ENQUIRIES_PATH), label: t('enquiries.title') }}
          title={title}
          subtitle={[e.buyer_name, e.buyer_company, e.buyer_city].filter(Boolean).join(' · ') || undefined}
          status={
            <>
              <StatusBadge status={e.status} map={enquiryStatus(t)} />
              <Badge>{enquiryKind(t)[e.kind]}</Badge>
            </>
          }
          identifiers={[
            { label: t('enquiries.col.received'), value: sf.dateTime(e.received_at) },
            { label: t('enquiries.detail.numberAt', { source }), value: e.external_id, copy: true },
          ]}
          primary={primary}
          secondary={
            canWrite
              ? [
                  {
                    key: 'delete',
                    label: tc('actions.delete'),
                    icon: Trash2,
                    danger: true,
                    compact: true,
                    onClick: remove,
                    confirm: { title: t('enquiries.detail.deleteTitle'), message: t('enquiries.detail.deleteBody', { source }), confirmLabel: tc('actions.delete'), variant: 'danger' },
                  },
                ]
              : []
          }
          actions={<ShareMenu record={{ kind: 'enquiry', id: e.id }} title={title} />}
        />
      }
      main={
        <>
          <EnquiryAsk e={e} canWrite={canWrite} onSent={reload} />
          <EnquiryProduct e={e} canWrite={canWrite} change={change} />
          <EnquiryHistory e={e} />
        </>
      }
      aside={
        <>
          <EnquiryWork e={e} people={people} me={me} canWrite={canWrite} change={change} />
          {q && (
            <Card title={t('enquiries.detail.outcome')}>
              <Fields cols={1}>
                <Field
                  label={t('enquiries.detail.quotation')}
                  value={
                    q.number ? (
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <Link href={quoteHref!} className="font-mono text-xs font-semibold text-foreground hover:text-accent-500 hover:underline">
                          {q.number}
                        </Link>
                        <StatusBadge status={q.status} map={QUOTATION_STATUS} />
                      </span>
                    ) : (
                      t('enquiries.detail.quotationMade')
                    )
                  }
                />
                {e.order && (
                  <Field
                    label={t('enquiries.detail.order')}
                    value={
                      <Link href={ap(`/admin/orders/${e.order.id}/view`)} className="font-mono text-xs font-semibold text-foreground hover:text-accent-500 hover:underline">
                        {e.order.number}
                      </Link>
                    }
                  />
                )}
              </Fields>
            </Card>
          )}
          <EnquiryBuyer e={e} canWrite={canWrite} change={change} />
          <ChangeLog kind="enquiry" id={e.id} variant="compact" version={version} />
        </>
      }
    />
  )
}
