import { Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { buildWhere, normalizeQuery, sortClause, withColumnSorts, type FilterQuery, type SortDef } from '@jeffi/list-filters'
import { listKey } from '@/lib/admin/list-key'
import { isListUrl, tabHref } from '@/lib/admin/filter-url'
import { Plus } from 'lucide-react'
import { TabAction } from '@/components/admin/channels/ui'
import { queryMany, queryCount } from '@/lib/shared/db'
import ReviewFormsTable, { type FormRow } from './_components/ReviewFormsTable'
import { ListFilters, PageBody, PageHeader, TabActionsHost, TabLinks } from '@/components/admin/kit'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { formsHostForHost } from '@/lib/tenant-registry'
import { REVIEW_FORMS_ENTITY } from '@/lib/filters/entities/review-forms'
import { REVIEW_FORM_FIELDS, REVIEW_FORM_SEARCH } from '@/lib/filters/fields/review-forms'
import ReviewFormsOverview from './_components/ReviewFormsOverview'
import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import { requireListAccess } from '@/lib/admin/list-access'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const PAGE_SIZE = 25

type SP = { [key: string]: string | undefined }

const FORM_SORT: SortDef = withColumnSorts({
  sorts: {
    title: 'rf.title',
    template: 'rf.template_type',
    link: 'rf.slug',
    coupon: 'c.code',
    subs: 'rf.submissions_count',
    status: '(NOT rf.is_active)',
  },
  defaultSql: 'rf.created_at DESC',
  tiebreak: 'rf.id DESC',
}, REVIEW_FORMS_ENTITY)

async function getForms(q: FilterQuery, page = 1, sp: SP = {}) {
  const w = buildWhere(REVIEW_FORMS_ENTITY, q)
  const offset = (page - 1) * PAGE_SIZE
  const [forms, total] = await Promise.all([
    queryMany(
      `SELECT rf.*, c.code AS coupon_code FROM review_forms rf LEFT JOIN coupons c ON rf.coupon_id = c.id ${w.where} ${sortClause({ get: k => sp[k] ?? null }, FORM_SORT)} LIMIT $${w.nextIdx} OFFSET $${w.nextIdx + 1}`,
      [...w.params, PAGE_SIZE, offset]
    ),
    queryCount(`SELECT COUNT(*) FROM review_forms rf ${w.where}`, w.params),
  ])

  return { forms, total }
}

export default async function ReviewFormsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const t = await getTranslations('admin.customers')
  const host = await getHost()
  const sp = await searchParams
  const tab = sp.tab === 'drafts' ? 'drafts' : isListUrl(sp, REVIEW_FORM_FIELDS) ? 'list' : 'overview'
  const href = (id: string) => ap(tabHref('/admin/review-forms', id, sp, REVIEW_FORM_FIELDS), host)

  return (
    <PageBody>
      <PageHeader title={t('reviewForms.title')} description={t('reviewForms.description')} />

      <TabActionsHost>
      <div data-tour="reviewForms.tabs" className="mb-5">
        <TabLinks
          tabs={[
            { id: 'overview', label: t('reviewForms.tabs.overview'), href: href('overview') },
            { id: 'list', label: t('reviewForms.forms'), href: href('list') },
            { id: 'drafts', label: <DraftsTabLabel type="review_form" />, href: href('drafts') },
          ]}
          value={tab}
          actions={
            <RequireWrite scope="review_forms:write">
              <span className="hidden md:inline-flex">
                <TabAction
                  href={ap('/admin/review-forms/add', host)}
                  icon={<Plus className="w-4 h-4" />}
                  label={t('reviewForms.createForm')}
                  tour="reviewForms.add"
                />
              </span>
            </RequireWrite>
          }
        />
      </div>

      {tab === 'overview' ? (
        <div data-tour="reviewForms.overview">
        <Suspense fallback={null}>
          <ReviewFormsOverview />
        </Suspense>
        </div>
      ) : tab === 'drafts' ? (
        <PageDrafts type="review_form" />
      ) : (
        <>
          <div data-tour="reviewForms.filters">
          <ListFilters
            entity="review_forms" cards="review_forms.list.kpis"
            fields={REVIEW_FORM_FIELDS}
            search={REVIEW_FORM_SEARCH}
            noun={t('reviewForms.forms')}
            tab="list"
            exportable
          />
          </div>

          <div data-tour="reviewForms.table">
          <ReviewFormsListSection resolvedSearchParams={sp} host={host} />
          </div>
        </>
      )}
      </TabActionsHost>
    </PageBody>
  )
}

// Keys the table Suspense on the query string so filter changes re-trigger the shimmer.
function ReviewFormsListSection({ resolvedSearchParams, host }: { resolvedSearchParams: SP; host: string }) {
  const t = useTranslations('admin.customers')
  const columns = [t('reviewForms.cols.title'), t('reviewForms.template'), t('reviewForms.cols.link'), t('reviewForms.coupon'), t('reviewForms.submissions'), t('reviewForms.status')]
  return (
    <Suspense key={listKey(resolvedSearchParams)} fallback={<LoadingTable columns={columns} />}>
      <ReviewFormsListContent resolvedSearchParams={resolvedSearchParams} host={host} />
    </Suspense>
  )
}

async function ReviewFormsListContent({ resolvedSearchParams, host }: { resolvedSearchParams: SP; host: string }) {
  const page = Math.max(1, parseInt(resolvedSearchParams.page || '1', 10))
  const q = normalizeQuery(REVIEW_FORMS_ENTITY, resolvedSearchParams)
  const { forms, total } = await getForms(q, page, resolvedSearchParams)
  async function loadPage(p: number) {
    'use server'
    await requireListAccess('/admin/review-forms')
    const res = await getForms(normalizeQuery(REVIEW_FORMS_ENTITY, resolvedSearchParams), p, resolvedSearchParams)
    return { rows: res.forms as FormRow[], total: res.total }
  }
  const formsBase = `https://${formsHostForHost(host)}`
  const listUrl = tabHref('/admin/review-forms', 'list', resolvedSearchParams, REVIEW_FORM_FIELDS)

  return (
    <ReviewFormsTable
      forms={forms as FormRow[]}
      total={total}
      page={page}
      pageSize={PAGE_SIZE}
      search={q.search}
      backUrl={page > 1 ? `${listUrl}&page=${page}` : listUrl}
      formsBase={formsBase}
      loadPage={loadPage}
    />
  )
}
