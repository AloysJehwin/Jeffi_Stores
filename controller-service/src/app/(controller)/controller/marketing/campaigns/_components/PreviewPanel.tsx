'use client'

import { useTranslations } from 'next-intl'
import { Check, X } from 'lucide-react'
import { Kpi, Table, count, type Col } from '@/components/admin/kit'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { DatasetPreview } from '@controller/lib/ecom-campaigns/datasets'

type Row = DatasetPreview['rows'][number]

const Ok = ({ ok }: { ok: boolean }) => (ok ? <Check className="h-4 w-4 text-green-600" /> : <X className="h-4 w-4 text-red-500" />)

// i18n-keys: controller.marketing.campaigns.consent.*
export default function PreviewPanel({ preview }: { preview: DatasetPreview }) {
  const t = useTranslations('controller.marketing')
  const cols: Col<Row>[] = [
    { key: 'row', label: '#', render: r => r.row, num: true },
    { key: 'name', label: t('campaigns.fields.name'), render: r => r.name ?? '-', wrap: true },
    { key: 'email', label: t('campaigns.fields.email'), render: r => <span className="inline-flex items-center gap-1">{r.email ?? '-'}{r.email && <Ok ok={r.email_valid} />}</span> },
    { key: 'phone', label: t('campaigns.fields.phone'), render: r => <span className="inline-flex items-center gap-1">{r.phone ?? '-'}{r.phone && <Ok ok={r.phone_valid} />}</span>, hideUnder: 'sm' },
    { key: 'company', label: t('campaigns.fields.company'), render: r => r.company ?? '-', hideUnder: 'md' },
    { key: 'city', label: t('campaigns.fields.city'), render: r => r.city ?? '-', hideUnder: 'lg' },
    { key: 'consent', label: t('campaigns.fields.consent'), render: r => t(`campaigns.consent.${r.consent}`), hideUnder: 'md' },
  ]
  return (
    <div className="space-y-3">
      <WidgetArea area="console.marketing.campaigns.preview.kpis">
        <Kpi key="total" label={t('campaigns.preview.total')} value={count(preview.total)} />
        <Kpi key="valid" label={t('campaigns.preview.valid')} value={count(preview.valid)} />
        <Kpi key="invalid" label={t('campaigns.preview.invalid')} value={count(preview.invalid)} />
        <Kpi key="duplicates" label={t('campaigns.preview.duplicates')} value={count(preview.duplicates)} />
        <Kpi key="suppressed" label={t('campaigns.preview.suppressed')} value={count(preview.suppressed)} />
      </WidgetArea>
      <Table rows={preview.rows} cols={cols} rowKey={r => String(r.row)} empty={t('campaigns.preview.empty')} pageSize={20} noun={t('campaigns.preview.noun')} />
      {preview.errors.length > 0 && (
        <details className="text-xs text-foreground-muted">
          <summary className="cursor-pointer max-md:relative max-md:hit-44">{t('campaigns.preview.errors', { n: preview.errors.length })}</summary>
          <ul className="mt-1 space-y-0.5">
            {preview.errors.slice(0, 50).map(e => <li key={`${e.row}-${e.reason}`}>{t('campaigns.preview.errorRow', { row: e.row, reason: e.reason })}</li>)}
          </ul>
        </details>
      )}
    </div>
  )
}
