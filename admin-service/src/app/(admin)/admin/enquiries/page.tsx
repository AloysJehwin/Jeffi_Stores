export const dynamic = 'force-dynamic'

import { Suspense } from 'react'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Plug } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { formatNumber } from '@jeffi/i18n'
import { normalizeQuery, type FilterQuery } from '@jeffi/list-filters'
import { Kpi, ListFilters, PageBody, PageHeader } from '@/components/admin/kit'
import { LoadingKpis, LoadingTable } from '@/components/admin/kit/skeleton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { requireListAccess } from '@/lib/admin/list-access'
import { listKey } from '@/lib/admin/list-key'
import { adminCookieName } from '@/lib/auth/admin-cookie'
import { verifyToken } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { enquiryCounts, listEnquiries } from '@/lib/enquiries/list'
import { ENQUIRIES_PATH, ENQUIRY_SOURCES_PATH } from '@/lib/enquiries/sources'
import { sourceStates } from '@/lib/enquiries/state'
import { ENQUIRIES_ENTITY } from '@/lib/filters/entities/enquiries'
import { ENQUIRY_FIELDS, ENQUIRY_SEARCH } from '@/lib/filters/fields/enquiries'
import { istToday } from '@/lib/overview/period'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import EnquiriesTable from './_components/EnquiriesTable'

const PAGE_SIZE = 25

type SP = { [key: string]: string | undefined }

// The other filters stay; each card sets the status itself.
async function Cards({ q, host }: { q: FilterQuery; host: string }) {
  const t = await getTranslations('admin.customers')
  const { status, waiting, changed_from: since, changed_to: _until, ...rest } = q
  const n = await enquiryCounts(rest)
  const link = (own: Record<string, string>) => ap(`${ENQUIRIES_PATH}?${new URLSearchParams({ ...rest, ...own })}`, host)
  const month = `${istToday().slice(0, 8)}01`
  return (
    <WidgetArea area="enquiries.list.kpis">
      <Kpi key="new" label={t('enquiries.kpi.new')} value={formatNumber(n.fresh)} href={link({ status: 'new' })} highlight={status === 'new' && !waiting} />
      <Kpi key="waiting" label={t('enquiries.kpi.waiting')} value={formatNumber(n.waiting)} href={link({ waiting: 'true' })} highlight={!!waiting} />
      <Kpi key="quoted" label={t('enquiries.kpi.quoted')} value={formatNumber(n.quoted)} href={link({ status: 'quoted' })} highlight={status === 'quoted'} />
      <Kpi key="won" label={t('enquiries.kpi.won')} value={formatNumber(n.won)} href={link({ status: 'won', changed_from: month })} highlight={status === 'won' && since === month} />
    </WidgetArea>
  )
}

function CardsLoading() {
  const t = useTranslations('admin.customers')
  return <LoadingKpis labels={[t('enquiries.kpi.new'), t('enquiries.kpi.waiting'), t('enquiries.kpi.quoted'), t('enquiries.kpi.won')]} />
}

function TableLoading() {
  const t = useTranslations('admin.customers')
  return <LoadingTable columns={[t('enquiries.col.received'), t('enquiries.col.buyer'), t('enquiries.col.product'), t('enquiries.col.source'), t('enquiries.col.status'), t('enquiries.col.assigned'), '']} />
}

async function loadRows(q: FilterQuery, page: number, sp: SP, host: string) {
  const { rows, total } = await listEnquiries(q, page, PAGE_SIZE, { get: k => sp[k] ?? null })
  return { total, rows: rows.map(r => ({ ...r, href: ap(`${ENQUIRIES_PATH}/${r.id}/view`, host) })) }
}

async function List({ q, sp, host }: { q: FilterQuery; sp: SP; host: string }) {
  const page = Math.max(1, parseInt(sp.page || '1', 10) || 1)
  const { rows, total } = await loadRows(q, page, sp, host)
  const connected = total > 0 || (await sourceStates()).size > 0
  async function loadPage(p: number) {
    'use server'
    await requireListAccess(ENQUIRIES_PATH)
    return loadRows(q, p, sp, host)
  }
  return <EnquiriesTable rows={rows} total={total} page={page} pageSize={PAGE_SIZE} loadPage={loadPage} filtered={Object.keys(q).length > 0} connected={connected} />
}

export default async function EnquiriesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [t, sp, cookieStore, host] = await Promise.all([getTranslations('admin.customers'), searchParams, cookies(), getHost()])
  const token = cookieStore.get(await adminCookieName())
  if (!token) redirect(ap('/admin/login', host))
  const session = await verifyToken(token.value).catch(() => null)
  if (!session || !hasScope(session.role, session.scopes || [], 'enquiries:read')) redirect(ap('/admin/home', host))
  const q = normalizeQuery(ENQUIRIES_ENTITY, sp)

  return (
    <PageBody>
      <PageHeader
        title={t('enquiries.title')}
        description={t('enquiries.description')}
        actions={
          <Link
            href={ap(ENQUIRY_SOURCES_PATH, host)}
            aria-label={t('enquiries.sourcesLink')}
            title={t('enquiries.sourcesLink')}
            className="control-md control-icon border border-border-default bg-surface-elevated text-foreground-muted hover:bg-surface-secondary hover:text-foreground"
          >
            <Plug className="h-4 w-4" />
          </Link>
        }
      />

      <Suspense key={JSON.stringify(q)} fallback={<CardsLoading />}>
        <Cards q={q} host={host} />
      </Suspense>

      <ListFilters entity="enquiries" fields={ENQUIRY_FIELDS} search={ENQUIRY_SEARCH} noun={t('enquiries.noun')} exportable />

      <Suspense key={listKey(sp)} fallback={<TableLoading />}>
        <List q={q} sp={sp} host={host} />
      </Suspense>
    </PageBody>
  )
}
