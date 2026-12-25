'use client'

import { useTranslations } from 'next-intl'
import { Empty, Kpi, Section, change, pct, type Col } from '@/components/admin/channels/ui'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import type { SearchData, SearchTerm } from '@/lib/traffic/types'
import { Note, rateText, ratio } from './shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

type ZeroTerm = SearchData['zeroTerms'][number]

export default function SearchTab({ data }: { data: SearchData }) {
  const t = useTranslations('admin.marketing')
  const { count, when } = useStoreKpiFormats()
  const c = data.current
  const p = data.previous
  if (!c.searches) return <Empty msg={t('traffic.search.empty')} />
  const d = (a: number | null, b: number | null) => (a == null || b == null || !b ? null : (a - b) / b)

  const termCols: Col<SearchTerm>[] = [
    { key: 'term', label: t('traffic.columns.term'), sort: r => r.term, render: r => <span className="break-all">&quot;{r.term}&quot;</span> },
    { key: 'searches', label: t('traffic.columns.searches'), num: true, sort: r => r.searches, render: r => count(r.searches) },
    { key: 'searchers', label: t('traffic.columns.searchers'), num: true, sort: r => r.searchers, render: r => count(r.searchers) },
    { key: 'avg', label: t('traffic.columns.avgResults'), num: true, sort: r => r.avgResults, render: r => r.avgResults.toFixed(1) },
    { key: 'zero', label: t('traffic.columns.zeroResult'), num: true, sort: r => ratio(r.zeroResults, r.searches) ?? -1, render: r => rateText(r.zeroResults, r.searches, 0) },
    { key: 'clicked', label: t('traffic.columns.clicked'), num: true, sort: r => ratio(r.clickedSearchers, r.signedInSearchers) ?? -1, render: r => (r.signedInSearchers ? `${r.clickedSearchers} / ${r.signedInSearchers}` : '-') },
    { key: 'ordered', label: t('traffic.columns.ordered'), num: true, sort: r => ratio(r.orderedSearchers, r.signedInSearchers) ?? -1, render: r => (r.signedInSearchers ? `${r.orderedSearchers} / ${r.signedInSearchers}` : '-') },
  ]
  const zeroCols: Col<ZeroTerm>[] = [
    { key: 'term', label: t('traffic.columns.term'), sort: r => r.term, render: r => <span className="break-all">&quot;{r.term}&quot;</span> },
    { key: 'searches', label: t('traffic.columns.searches'), num: true, sort: r => r.searches, render: r => count(r.searches) },
    { key: 'last', label: t('traffic.columns.lastSearched'), sort: r => r.lastSearched, render: r => when(r.lastSearched) },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="traffic.search.kpis">
        <Kpi label={t('traffic.columns.searches')} value={count(c.searches)} delta={change(c.searches, p.searches)} />
        <Kpi label={t('traffic.kpi.uniqueSearchers')} value={count(c.searchers)} delta={change(c.searchers, p.searchers)} />
        <Kpi
          label={t('traffic.kpi.zeroRate')}
          value={pct(ratio(c.zeroResults, c.searches))}
          delta={d(ratio(c.zeroResults, c.searches), ratio(p.zeroResults, p.searches))}
          invert
          sub={t('traffic.search.searchesSub', { count: count(c.zeroResults) })}
        />
        <Kpi
          label={t('traffic.kpi.searchToPurchase')}
          value={pct(ratio(c.purchasers, c.signedInSearchers))}
          delta={d(ratio(c.purchasers, c.signedInSearchers), ratio(p.purchasers, p.signedInSearchers))}
          sub={t('traffic.search.purchaseSub', { purchasers: count(c.purchasers), searchers: count(c.signedInSearchers) })}
          highlight
        />
      </WidgetArea>

      <Section title={t('traffic.sections.topTerms')}>
        <Table rows={data.terms} cols={termCols} rowKey={r => r.term} />
      </Section>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 max-md:gap-4">
        <Section title={t('traffic.sections.zeroTerms')}>
          <Table rows={data.zeroTerms} cols={zeroCols} rowKey={r => r.term} empty={t('traffic.search.allFound')} pageSize={10} />
        </Section>
        <Section title={t('traffic.sections.noEngagement')}>
          <Table
            rows={data.noEngagement}
            cols={termCols.filter(col => ['term', 'searches', 'avg', 'clicked'].includes(col.key))}
            rowKey={r => r.term}
            empty={t('traffic.search.noneUnclicked')}
            pageSize={10}
          />
        </Section>
      </div>

      <Note>
        {t('traffic.search.note')}
      </Note>
    </div>
  )
}
