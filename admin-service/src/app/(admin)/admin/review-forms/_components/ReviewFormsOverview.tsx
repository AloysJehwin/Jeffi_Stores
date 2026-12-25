'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { reviewFormsInsights } from './review-forms-insights'
import Link from 'next/link'
import {
  AttentionList,
  PeriodBar,
  useOverviewData,
  usePeriod,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { Badge, Banner, Kpi, Section, pct } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { delta } from '@/lib/overview/period'
import type { ReviewFormState, ReviewFormTotals } from '@/lib/overviews/review-forms'
import { ap } from '@/lib/shared/admin-path'
import { ListFilters, useFilterQuery } from '@/components/admin/kit'
import { REVIEW_FORM_FIELDS, REVIEW_FORM_SEARCH } from '@/lib/filters/fields/review-forms'
import ReviewFormsOverviewLoading from './ReviewFormsOverviewLoading'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import Ltr from '@/components/ui/Ltr'

interface Form {
  id: string
  title: string
  active: boolean
  coupon_code: string | null
  all_time: number
  submissions: number
  pending: number
  approved: number
}
interface Data {
  current: ReviewFormTotals
  previous_totals: ReviewFormTotals
  forms: Form[]
  state: ReviewFormState
  attention: AttentionItem[]
}

export default function ReviewFormsOverview() {
  const t = useTranslations('admin.customers')
  const { count } = useStoreKpiFormats()
  const insights = useMemo(() => reviewFormsInsights(t), [t])
  const [period, setPeriod] = usePeriod()
  // Follows the list's filters; the PeriodBar owns from / to.
  const filters = useFilterQuery(REVIEW_FORM_FIELDS, { omit: ['from', 'to'] })
  const { data, error, loading, reload } = useOverviewData<Data>(
    `/api/admin/review-forms/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
  )
  const c = data?.current
  const p = data?.previous_totals

  return (
    <div className="space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={insights} />} />
      <ListFilters
        entity="review_forms"
        fields={REVIEW_FORM_FIELDS}
        search={REVIEW_FORM_SEARCH}
        noun={t('reviewForms.forms')}
        tab="overview"
        period
      />
      {error && <Banner ok={false}>{error}</Banner>}
      {loading || !data || !c || !p ? (
        !error && <ReviewFormsOverviewLoading />
      ) : (
        <>
          <WidgetArea area="review_forms.overview.kpis">
            <Kpi label={t('reviewForms.overview.activeForms')} value={count(data.state.active)} sub={t('reviewForms.overview.inTotal', { count: count(data.state.forms) })} />
            <Kpi
              label={t('reviewForms.submissions')}
              value={count(c.submissions)}
              delta={delta(c.submissions, p.submissions)}
              highlight
            />
            <Kpi
              label={t('reviewForms.overview.requestsSent')}
              value={count(c.requests)}
              delta={delta(c.requests, p.requests)}
              sub={t('reviewForms.overview.requestsSub')}
            />
            <Kpi
              label={t('reviewForms.overview.conversion')}
              value={pct(c.conversion)}
              delta={delta(c.conversion, p.conversion)}
              sub={t('reviewForms.overview.conversionSub')}
            />
            <Kpi
              label={t('reviewForms.overview.approved')}
              value={count(c.approved)}
              delta={delta(c.approved, p.approved)}
              sub={t('reviewForms.overview.approvalRate', { rate: pct(c.approval_rate) })}
            />
            <Kpi
              label={t('reviewForms.overview.couponsIssued')}
              value={count(c.coupons)}
              delta={delta(c.coupons, p.coupons)}
              sub={t('reviewForms.overview.pendingReview', { count: count(data.state.pending) })}
            />
          </WidgetArea>

          <WidgetArea area="review_forms.overview.attention" kind="blocks" cols={1} className="space-y-4" outside>
          <AttentionList items={data.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))} />

          <Section
            title={t('reviewForms.forms')}
            action={
              <Link href={ap('/admin/review-forms?tab=list')} className="text-xs text-accent-500 hover:underline">
                {t('reviewForms.overview.manage')}
              </Link>
            }
          >
            <Table
              rows={data.forms}
              rowKey={r => r.id}
              empty={t('reviewForms.overview.empty')}
              cols={[
                {
                  key: 'title',
                  wrap: true,
                  label: t('reviewForms.overview.cols.form'),
                  render: r => (
                    <span className="inline-flex items-center gap-2">
                      <Link
                        href={ap(`/admin/review-forms/${r.id}/submissions`)}
                        className="text-accent-500 hover:underline"
                      >
                        {r.title}
                      </Link>
                      {!r.active && <Badge>{t('reviewForms.overview.off')}</Badge>}
                    </span>
                  ),
                },
                {
                  key: 'coupon',
                  label: t('reviewForms.overview.cols.reward'),
                  render: r =>
                    r.coupon_code ? (
                      <span className="font-mono text-xs"><Ltr>{r.coupon_code}</Ltr></span>
                    ) : (
                      <Badge tone="amber">{t('reviewForms.none')}</Badge>
                    ),
                },
                {
                  key: 'subs',
                  label: t('reviewForms.submissions'),
                  num: true,
                  render: r => count(r.submissions),
                  sort: r => r.submissions,
                },
                {
                  key: 'pending',
                  label: t('reviewForms.overview.cols.pending'),
                  num: true,
                  render: r => (r.pending ? <span className="text-amber-600">{count(r.pending)}</span> : '-'),
                  sort: r => r.pending,
                },
                {
                  key: 'approved',
                  label: t('reviewForms.overview.approved'),
                  num: true,
                  render: r => count(r.approved),
                  sort: r => r.approved,
                },
                { key: 'all', label: t('reviewForms.overview.cols.allTime'), num: true, render: r => count(r.all_time), sort: r => r.all_time },
              ]}
            />
          </Section>
          </WidgetArea>
        </>
      )}
    </div>
  )
}
