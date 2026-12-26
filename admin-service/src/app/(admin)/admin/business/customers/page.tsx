export const dynamic = 'force-dynamic'

import { listKey } from '@/lib/admin/list-key'
import { Suspense } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { formatNumber } from '@jeffi/i18n'
import { normalizeParams } from '@jeffi/list-filters/client'
import { normalizeQuery, type FilterQuery } from '@jeffi/list-filters'
import { Kpi, ListFilters, PageBody, PageHeader, TabActionsHost, TabLinks } from '@/components/admin/kit'
import { LoadingTable, Sk } from '@/components/admin/kit/skeleton'
import { cookies } from 'next/headers'
import { verifyToken } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { redirect } from 'next/navigation'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { adminCookieName } from '@/lib/auth/admin-cookie'
import { isListUrl, tabHref } from '@/lib/admin/filter-url'
import { getBusinessCustomerCounts, listBusinessCustomers } from '@/lib/admin/business-customers'
import { B2B_ENTITY } from '@/lib/filters/entities/business-customers'
import { B2B_ALIASES, B2B_FIELDS, B2B_SEARCH } from '@/lib/filters/fields/business-customers'
import BusinessCustomersTable from './_components/BusinessCustomersTable'
import B2bCustomersOverview from './_components/B2bCustomersOverview'
import { requireListAccess } from '@/lib/admin/list-access'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

const PAGE_SIZE = 25

type SP = { [key: string]: string | undefined }

const CARDS = ['all', 'pending', 'approved', 'rejected'] as const

// Approval cards over the other filters; each links to the list with that approval picked.
// i18n-keys: admin.customers.business.customers.card.*
// i18n-keys: admin.customers.business.col.*
async function BusinessCustomersStats({ q, resolved, host }: { q: FilterQuery; resolved: SP; host: string }) {
  const t = await getTranslations('admin.customers')
  const counts = await getBusinessCustomerCounts(q)
  const picked = q.approval ?? 'all'
  const cardHref = (s: (typeof CARDS)[number]) => {
    const p = normalizeParams(resolved, B2B_ALIASES).params
    p.delete('page')
    p.set('tab', 'list')
    if (s === 'all') p.delete('approval')
    else p.set('approval', s)
    return ap(`/admin/business/customers?${p}`, host)
  }

  return (
    <WidgetArea area="business.customers.list.kpis" tour="businessCustomers.cards" className="animate-fade-in grid grid-cols-2 gap-3 sm:grid-cols-4">
      {CARDS.map(s => {
        const active = picked === s
        return (
          <Link
            key={s}
            href={cardHref(s)}
            className={`rounded-xl transition-shadow ${active ? 'ring-1 ring-accent-500' : 'hover:ring-1 hover:ring-border-default'}`}
          >
            <Kpi label={t(`business.customers.card.${s}`)} value={formatNumber(counts[s])} highlight={active} />
          </Link>
        )
      })}
    </WidgetArea>
  )
}

async function customerPage(q: FilterQuery, page: number, sp: SP, host: string) {
  const { rows, total } = await listBusinessCustomers(q, page, PAGE_SIZE, { get: k => sp[k] ?? null })
  return {
    total,
    rows: rows.map(c => ({
      user_id: c.user_id,
      email: c.email,
      first_name: c.first_name,
      last_name: c.last_name,
      company_name: c.company_name,
      gst_number: c.gst_number,
      industry: c.industry,
      approval_status: c.approval_status,
      created_at: c.created_at,
      href: ap(`/admin/business/customers/${c.user_id}/view`, host),
    })),
  }
}

async function BusinessCustomersListContent({ q, page: pageParam, sp, host }: { q: FilterQuery; page?: string; sp: SP; host: string }) {
  const page = Math.max(1, parseInt(pageParam || '1', 10) || 1)
  const { rows: customers, total } = await customerPage(q, page, sp, host)
  async function loadPage(p: number) {
    'use server'
    await requireListAccess('/admin/business/customers')
    return customerPage(q, p, sp, host)
  }

  return <BusinessCustomersTable total={total} page={page} pageSize={PAGE_SIZE} customers={customers} loadPage={loadPage} />
}

export default async function BusinessCustomersPage({ searchParams }: { searchParams: Promise<SP> }) {
  // Auth gate runs synchronously in the shell — an unauthorized user is
  // redirected before any content (stats or list) is rendered/streamed.
  const resolvedSearchParams = await searchParams
  const cookieStore = await cookies()
  const token = cookieStore.get(await adminCookieName())
  const host = await getHost()
  if (!token) redirect(ap('/admin/login', host))
  const session = await verifyToken(token.value).catch(() => null)
  if (!session || !hasScope(session.role, session.scopes || [], 'business_customers:read'))
    redirect(ap('/admin/home', host))

  // Overview by default; any list filter (old ?status included) or ?page opens the list.
  const showList = isListUrl(resolvedSearchParams, B2B_FIELDS, { aliases: B2B_ALIASES })
  const href = (tab: string) =>
    ap(tabHref('/admin/business/customers', tab, resolvedSearchParams, B2B_FIELDS, { aliases: B2B_ALIASES }), host)
  const q = normalizeQuery(B2B_ENTITY, resolvedSearchParams)
  const t = await getTranslations('admin.customers')
  // Abroad a buyer's tax ID is not a GST number.
  const india = (await getStoreRegion().catch(() => INDIA_REGION)).isIndia
  const columns = [...(['company', 'contact', 'gst', 'industry', 'status', 'joined'] as const).map(c => (c === 'gst' && !india ? t('business.abroad.taxId') : t(`business.col.${c}`))), '']

  return (
    <PageBody>
      <PageHeader title={t('business.customers.title')} description={t('business.customers.description')} />

      <TabActionsHost keepLine={showList}>
      <div data-tour="businessCustomers.tabs">
      <TabLinks
        tabs={[
          { id: 'overview', label: t('business.overviewTab'), href: href('overview') },
          { id: 'list', label: t('business.customers.allAccounts'), href: href('list') },
        ]}
        value={showList ? 'list' : 'overview'}
      />
      </div>

      {!showList ? (
        <div data-tour="businessCustomers.overview">
        <Suspense fallback={null}>
          <B2bCustomersOverview />
        </Suspense>
        </div>
      ) : (
        <>
          <Suspense key={JSON.stringify(q)} fallback={<KpiRowSkeleton />}>
            <BusinessCustomersStats q={q} resolved={resolvedSearchParams} host={host} />
          </Suspense>

          <div data-tour="businessCustomers.filters">
          <ListFilters
            entity="business_customers"
            fields={B2B_FIELDS}
            aliases={B2B_ALIASES}
            search={india ? B2B_SEARCH : { ...B2B_SEARCH, placeholder: t('business.abroad.search') }}
            noun={t('business.customers.noun')}
            tab="list"
            exportable
          />
          </div>

          {/* Table re-shimmers on filter/pagination change while the shell stays mounted */}
          <div data-tour="businessCustomers.table">
          <Suspense key={listKey(resolvedSearchParams)} fallback={<LoadingTable columns={columns} />}>
            <BusinessCustomersListContent q={q} page={resolvedSearchParams.page} sp={resolvedSearchParams} host={host} />
          </Suspense>
          </div>
        </>
      )}
      </TabActionsHost>
    </PageBody>
  )
}

function KpiRowSkeleton() {
  const t = useTranslations('admin.customers')
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {CARDS.map(s => (
        <div key={s} className="flex flex-col gap-0.5 rounded-xl border border-border-default bg-surface-elevated px-3 py-2.5 sm:px-4">
          <p className="text-xs font-medium uppercase leading-tight tracking-wide text-foreground-muted">{t(`business.customers.card.${s}`)}</p>
          <Sk className="my-1 h-5 w-16" />
        </div>
      ))}
    </div>
  )
}
