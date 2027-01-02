'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { motion, useReducedMotion } from 'motion/react'
import { ClipboardList, FileText, Layers, Package, Palette, Quote, Receipt, Tag, type LucideIcon } from 'lucide-react'
import DesignsPanel from './DesignsPanel'
import BulkDocuments, { type Seller } from './BulkDocuments'
import { SandTableLoading } from '../_components/Skeleton'
import { DOCUMENT_COLUMNS, DOCUMENT_TYPES, isDocumentType } from './columns'
import Pager, { useCursorPages } from '../_components/Pager'
import { Card } from '../_components/Card'
import { EmptyState } from '../_components/EmptyState'
import { fmt, fmtDate, fmtIn } from '../_components/finance'
import { useStoreCurrency, useStoreZone } from '@controller/components/ecom/StoreRegion'
import { Segmented } from '../../_ui'
import PageHeader from '../_components/PageHeader'
import DocumentsHero from './DocumentsHero'
import LivePrices from '../messaging/LivePrices'
import CopyButton from '../api-keys/CopyButton'
import PdfLink from './PdfLink'
import { useIsMobile } from '@/hooks/useIsMobile'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import Ltr from '@/components/ui/Ltr'

interface Doc { id: string; type: string; number: string; template: string; totals: { total: number }; pdf_url: string; view_url: string; price_inr: number; created_at: string }

type Tab = 'documents' | 'designs' | 'bulk'

const TYPE_ICON: Record<(typeof DOCUMENT_TYPES)[number], LucideIcon> = { invoice: FileText, quotation: Quote, receipt: Receipt, packing_slip: Package, label: Tag, purchase_order: ClipboardList }

export default function DocumentsClient(props: { seller: Seller | null; prices: Record<string, number>; balance: number; wallet?: { balance: number; currency: string; perInr: number } }) {
  const t = useTranslations('controller.ecom')
  const [tab, setTab] = useState<Tab>('documents')
  useEffect(() => { const h = location.hash.slice(1); if (h === 'designs' || h === 'bulk') setTab(h) }, [])
  const pick = (next: Tab) => { setTab(next); history.replaceState(null, '', next === 'documents' ? location.pathname : `#${next}`) }
  return (
    <div className="space-y-6 max-md:space-y-4">
      <PageHeader
        eyebrow={t('documents.eyebrow')}
        title={t('documents.title')}
        description={t('documents.description')}
        actions={
          <Segmented<Tab> ariaLabel={t('documents.sectionsAria')} value={tab} onChange={pick}
            options={[{ value: 'documents', label: t('documents.tabs.documents'), icon: FileText }, { value: 'designs', label: t('documents.tabs.designs'), icon: Palette }, { value: 'bulk', label: t('documents.tabs.bulk'), icon: Layers }]} />
        }
      />
      {tab === 'documents' ? <DocumentList prices={props.prices} /> : tab === 'designs' ? <DesignsPanel seller={props.seller} prices={props.prices} /> : <BulkDocuments {...props} />}
    </div>
  )
}

// i18n-keys: controller.ecom.documents.columns.*, controller.ecom.documents.typeNames.*
function DocumentList({ prices }: { prices: Record<string, number> }) {
  const t = useTranslations('controller.ecom')
  const phone = useIsMobile()
  const locale = useLocale()
  const zone = useStoreZone()
  const reduce = useReducedMotion()
  // The store's documents are in its currency; Jeffi's price for each is in rupees.
  const currency = useStoreCurrency()
  const { items: docs, page, hasNext, go } = useCursorPages<Doc>('/api/ecom/svc/documents/documents')
  const headers = DOCUMENT_COLUMNS.map(c => (c ? t(`documents.columns.${c}`) : ''))
  const typeName = (v: string) => (isDocumentType(v) ? t(`documents.typeNames.${v}`) : v.replace('_', ' '))
  const link = 'inline-flex min-h-11 max-md:min-h-control items-center gap-1 rounded-full px-2 font-semibold org-ink-soft hover:underline ecom-focus'
  return (
    <>
    <DocumentsHero />
    <div>
    <Card title={t('documents.recent')}>
      {docs === null ? <SandTableLoading columns={headers} edge="-mx-6 -mb-6 max-md:-mx-4 max-md:-mb-4" minWidth="min-w-[760px]" /> : docs.length === 0 ? (
        <EmptyState bare icon={FileText} title={t('documents.empty.title')} action={{ href: '/dashboard/api-keys', label: t('documents.empty.action') }}>
          {t.rich('documents.empty.body', { code: chunks => <code className="[overflow-wrap:anywhere]">{chunks}</code> })}
        </EmptyState>
      ) : (
        phone ? (
        <ul className="-mx-6 -mb-6 max-md:-mx-4 max-md:-mb-4 divide-y divide-border-default border-t border-border-default">
          {docs.map(d => (
            <li key={d.id} className="px-6 max-md:px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium capitalize">{typeName(d.type)}</p>
                  <p className="font-mono text-xs text-foreground-muted [overflow-wrap:anywhere]"><Ltr>{d.number}</Ltr></p>
                </div>
                <span className="shrink-0 text-sm font-semibold tabular-nums">{fmtIn(d.totals.total, currency, locale)}</span>
              </div>
              <p className="mt-1 text-xs text-foreground-muted [overflow-wrap:anywhere]">{fmtDate(d.created_at, locale, zone)} · {d.template} · {headers[5]} {fmt(d.price_inr)}</p>
              <div className="-ms-2 mt-1 flex flex-wrap items-center gap-1 text-xs">
                <a href={d.view_url} target="_blank" rel="noreferrer" className={link}>{t('documents.view')}</a>
                <PdfLink href={d.pdf_url} className={link} />
                <CopyButton iconOnly value={d.view_url} label={t('documents.copyLink')} copiedLabel={t('apiKeys.copied')} className="org-ink-soft ecom-hover" />
              </div>
            </li>
          ))}
        </ul>
        ) : (
        <div className="-mx-6 -mb-6 max-md:-mx-4 max-md:-mb-4 overflow-x-auto rounded-b-2xl"><table className="w-full text-sm min-w-[760px]"><thead className="org-mist text-foreground-secondary"><tr>{headers.map((h, i) => <th key={DOCUMENT_COLUMNS[i]} className="px-6 py-2 text-start text-xs font-semibold">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-border-default">{docs.map((d, i) => (
            <motion.tr key={d.id} className="ecom-hover" initial={reduce ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: Math.min(i, 10) * 0.07, ease: [0.2, 0.7, 0.2, 1] }}>
              <td className="px-6 py-2.5 whitespace-nowrap text-foreground-secondary">{fmtDate(d.created_at, locale, zone)}</td>
              <td className="px-6 py-2.5 capitalize">{typeName(d.type)}</td>
              <td className="px-6 py-2.5 font-mono text-xs"><span className="block max-w-[14rem] truncate" title={d.number}><Ltr>{d.number}</Ltr></span></td>
              <td className="px-6 py-2.5 text-xs"><span className="block max-w-[10rem] truncate" title={d.template}>{d.template}</span></td>
              <td className="px-6 py-2.5 tabular-nums">{fmtIn(d.totals.total, currency, locale)}</td>
              <td className="px-6 py-2.5 tabular-nums">{fmt(d.price_inr)}</td>
              <td className="px-4 py-1 text-xs">
                <div className="flex items-center justify-end gap-1">
                  <a href={d.view_url} target="_blank" rel="noreferrer" className={link}>{t('documents.view')}</a>
                  <PdfLink href={d.pdf_url} className={link} />
                  <CopyButton iconOnly value={d.view_url} label={t('documents.copyLink')} copiedLabel={t('apiKeys.copied')} className="org-ink-soft ecom-hover" />
                </div>
              </td>
            </motion.tr>
          ))}</tbody></table></div>
        )
      )}
    </Card>
    <Pager page={page} hasNext={hasNext} onPage={go} />
    </div>
    {/* LivePrices draws nothing without a price: no area then. */}
    {DOCUMENT_TYPES.some(type => typeof prices[type] === 'number') && (
      <WidgetArea area="portal.documents.prices" kind="blocks" cols={1} className="max-md:space-y-4">
        <LivePrices
          key="prices"
          title={t('documents.pricesTitle')}
          columns="grid-cols-2 sm:grid-cols-3 xl:grid-cols-6"
          items={DOCUMENT_TYPES.map(type => ({ key: type, label: t(`documents.typeNames.${type}`), price: prices[type], icon: TYPE_ICON[type] }))}
          notes={[t('site.api.perDocumentNote')]}
        />
      </WidgetArea>
    )}
    </>
  )
}
