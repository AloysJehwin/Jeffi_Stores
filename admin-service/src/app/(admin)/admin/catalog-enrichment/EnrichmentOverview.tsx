'use client'

import { useTranslations } from 'next-intl'
import { Kpi, Section, pct } from '@/components/admin/channels/ui'
import { delta, ratio } from '@/lib/overview/period'
import type { AttentionItem } from '@/components/admin/overview/kit'
import { OverviewTab } from '../products/_components/catalog-overview'
import EnrichmentOverviewSkeleton from './EnrichmentOverviewSkeleton'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

interface Stats {
  proposed: number
  products: number
  approved: number
  rejected: number
  failed: number
  tokens: number
  approvalRate: number | null
}

interface EnrichmentOverviewData {
  current: Stats
  previousStats: Stats
  state: {
    pending: number
    pendingStale: number
    active: number
    enriched: number
    fields: Record<string, number>
    fieldsFilled: number | null
  }
  attention: AttentionItem[]
}

export default function EnrichmentOverview() {
  const { count } = useStoreKpiFormats()
  const t = useTranslations('admin.commerce')
  const fieldLabel: Record<string, string> = {
    ai_description: t('enrichment.fields.description'),
    ai_use_cases: t('enrichment.fields.useCases'),
    ai_keywords: t('enrichment.fields.keywords'),
    ai_who_uses_it: t('enrichment.fields.whoUsesIt'),
    ai_application: t('enrichment.fields.application'),
    ai_product_type: t('enrichment.fields.productType'),
    ai_features: t('enrichment.fields.features'),
    ai_search_tags: t('enrichment.fields.searchTags'),
  }
  return (
    <OverviewTab<EnrichmentOverviewData>
      endpoint="/api/admin/catalog-enrichment/overview"
      skeleton={<EnrichmentOverviewSkeleton />}
      kpis={d => (
        <>
          <Kpi
            key="products_enriched"
            label={t('enrichment.overview.productsEnriched')}
            value={count(d.current.products)}
            delta={delta(d.current.products, d.previousStats.products)}
            sub={t('enrichment.overview.suggestions', { count: count(d.current.proposed) })}
          />
          <Kpi
            key="pending_approval"
            label={t('enrichment.overview.pendingApproval')}
            value={count(d.state.pending)}
            sub={d.state.pendingStale ? t('enrichment.overview.stale', { count: count(d.state.pendingStale) }) : undefined}
          />
          <Kpi
            key="approval_rate"
            label={t('enrichment.overview.approvalRate')}
            value={pct(d.current.approvalRate, 0)}
            sub={t('enrichment.overview.decided', { approved: count(d.current.approved), rejected: count(d.current.rejected) })}
          />
          <Kpi
            key="failed"
            label={t('enrichment.overview.failed')}
            value={count(d.current.failed)}
            delta={delta(d.current.failed, d.previousStats.failed)}
            invert
          />
          <Kpi
            key="coverage"
            label={t('enrichment.overview.coverage')}
            value={pct(ratio(d.state.enriched, d.state.active), 0)}
            sub={t('enrichment.overview.coverageOf', { enriched: count(d.state.enriched), active: count(d.state.active) })}
            highlight
          />
          <Kpi
            key="fields_filled"
            label={t('enrichment.overview.fieldsFilled')}
            value={pct(d.state.fieldsFilled, 0)}
            sub={t('enrichment.overview.tokens', { count: count(d.current.tokens) })}
          />
        </>
      )}
      extra={d => (
        <Section title={t('enrichment.overview.aiFields')}>
          <div className="space-y-2">
            {Object.entries(d.state.fields).map(([k, v]) => {
              const share = ratio(v, d.state.active) ?? 0
              return (
                <div key={k} className="flex items-center gap-3 text-xs">
                  <span className="w-28 shrink-0 text-foreground-secondary">{fieldLabel[k] ?? k}</span>
                  <div className="flex-1 h-2 bg-surface-secondary rounded-full overflow-hidden">
                    <div className="h-full bg-accent-500 rounded-full" style={{ width: `${share * 100}%` }} />
                  </div>
                  <span className="w-12 text-end tabular-nums text-foreground">{pct(share, 0)}</span>
                </div>
              )
            })}
          </div>
        </Section>
      )}
    />
  )
}
