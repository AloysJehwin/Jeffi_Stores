'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { FileText, Layers, Palette } from 'lucide-react'
import DesignsPanel from './DesignsPanel'
import BulkDocuments, { type Seller } from './BulkDocuments'
import { SandTableLoading } from '../_components/Skeleton'
import { DOCUMENT_COLUMNS, isDocumentType } from './columns'
import Pager, { useCursorPages } from '../_components/Pager'
import { Card } from '../_components/Card'
import { EmptyState } from '../_components/EmptyState'
import { fmt, fmtDate } from '../_components/finance'
import { Segmented } from '../../_ui'
import PageHeader from '../_components/PageHeader'

interface Doc { id: string; type: string; number: string; template: string; totals: { total: number }; pdf_url: string; view_url: string; price_inr: number; created_at: string }

type Tab = 'documents' | 'designs' | 'bulk'

export default function DocumentsClient(props: { seller: Seller | null; prices: Record<string, number>; balance: number }) {
  const t = useTranslations('controller.ecom')
  const [tab, setTab] = useState<Tab>('documents')
  useEffect(() => { const h = location.hash.slice(1); if (h === 'designs' || h === 'bulk') setTab(h) }, [])
  const pick = (next: Tab) => { setTab(next); history.replaceState(null, '', next === 'documents' ? location.pathname : `#${next}`) }
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('documents.eyebrow')}
        title={t('documents.title')}
        description={t('documents.description')}
        actions={
          <Segmented<Tab> ariaLabel={t('documents.sectionsAria')} value={tab} onChange={pick}
            options={[{ value: 'documents', label: t('documents.tabs.documents'), icon: FileText }, { value: 'designs', label: t('documents.tabs.designs'), icon: Palette }, { value: 'bulk', label: t('documents.tabs.bulk'), icon: Layers }]} />
        }
      />
      {tab === 'documents' ? <DocumentList /> : tab === 'designs' ? <DesignsPanel seller={props.seller} prices={props.prices} /> : <BulkDocuments {...props} />}
    </div>
  )
}

// i18n-keys: controller.ecom.documents.columns.*, controller.ecom.documents.typeNames.*
function DocumentList() {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const { items: docs, page, hasNext, go } = useCursorPages<Doc>('/api/ecom/svc/documents/documents')
  const headers = DOCUMENT_COLUMNS.map(c => (c ? t(`documents.columns.${c}`) : ''))
  const typeName = (v: string) => (isDocumentType(v) ? t(`documents.typeNames.${v}`) : v.replace('_', ' '))
  return (
    <>
    <Card>
      {docs === null ? <SandTableLoading columns={headers} edge="-m-6" minWidth="min-w-[720px]" /> : docs.length === 0 ? (
        <EmptyState bare icon={FileText} title={t('documents.empty.title')} action={{ href: '/dashboard/api-keys', label: t('documents.empty.action') }}>
          {t.rich('documents.empty.body', { code: chunks => <code>{chunks}</code> })}
        </EmptyState>
      ) : (
        <div className="-m-6 overflow-x-auto"><table className="w-full text-sm min-w-[720px]"><thead className="org-sand text-foreground-secondary"><tr>{headers.map((h, i) => <th key={DOCUMENT_COLUMNS[i]} className="px-6 py-2 text-left text-xs font-semibold">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-border-default">{docs.map(d => <tr key={d.id}><td className="px-6 py-2.5 whitespace-nowrap text-foreground-secondary">{fmtDate(d.created_at, locale)}</td><td className="px-6 py-2.5 capitalize">{typeName(d.type)}</td><td className="px-6 py-2.5 font-mono text-xs">{d.number}</td><td className="px-6 py-2.5 text-xs">{d.template}</td><td className="px-6 py-2.5 tabular-nums">{fmt(d.totals.total)}</td><td className="px-6 py-2.5 tabular-nums">{fmt(d.price_inr)}</td><td className="px-6 py-2.5 text-right text-xs space-x-3"><a href={d.view_url} target="_blank" rel="noreferrer" className="org-brown font-semibold hover:underline">{t('documents.view')}</a><a href={d.pdf_url} target="_blank" rel="noreferrer" className="org-brown font-semibold hover:underline">PDF</a></td></tr>)}</tbody></table></div>
      )}
    </Card>
    <Pager page={page} hasNext={hasNext} onPage={go} />
    </>
  )
}
