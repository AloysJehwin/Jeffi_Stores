import { Suspense } from 'react'
import { getLocale, getTranslations } from 'next-intl/server'
import { formatList } from '@jeffi/i18n'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { normalizeQuery } from '@jeffi/list-filters'
import { listKey } from '@/lib/admin/list-key'
import { Plus } from 'lucide-react'
import { TabAction } from '@/components/admin/channels/ui'
import { ListFilters, PageBody, PageHeader, TabActionsHost, TabLinks } from '@/components/admin/kit'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import { TONE_CLS } from '@/components/admin/kit/tones'
import MessagingTable, { type Campaign } from './_components/MessagingTable'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import MessagingOverview from './_components/MessagingOverview'
import { MessagingOverviewTabLoading } from './_components/MessagingLoading'
import { isListUrl, tabHref } from '@/lib/admin/filter-url'
import { listCampaigns } from '@/lib/admin/messaging'
import { MESSAGING_ENTITY } from '@/lib/filters/entities/messaging'
import { MESSAGING_FIELDS, MESSAGING_SEARCH } from '@/lib/filters/fields/messaging'
import { getDraftLockMap } from '@/lib/admin/draft-locks'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { requireListAccess } from '@/lib/admin/list-access'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const PAGE_SIZE = 20

const TEMPLATE_KEYS = ['review_form_share', 'promotion', 'event', 'announcement', 'custom']

const STATUS_STYLES: Record<string, string> = {
  draft: TONE_CLS.muted,
  scheduled: TONE_CLS.blue,
  sending: TONE_CLS.amber,
  sent: TONE_CLS.green,
  failed: TONE_CLS.red,
}

type SP = Record<string, string | undefined>

export default async function MailerPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [host, sp, flags] = await Promise.all([getHost(), searchParams, getFeatureFlags()])
  const t = await getTranslations('admin.marketing')
  const locale = await getLocale()
  // Only the channels Site Controls leaves on.
  const sends = [
    t('messaging.emailWord'),
    ...(flags.smsEnabled ? [t('messaging.channels.sms')] : []),
    ...(flags.whatsappEnabled ? [t('messaging.channels.whatsapp')] : []),
  ]
  const tab = sp.tab === 'drafts' ? 'drafts' : isListUrl(sp, MESSAGING_FIELDS) ? 'list' : 'overview'
  const href = (id: string) => ap(tabHref('/admin/marketing/messaging', id, sp, MESSAGING_FIELDS), host)
  return (
    <PageBody>
      <PageHeader title={t('messaging.title')} description={t('messaging.description', { channels: formatList(sends, locale) })} />

      <TabActionsHost>
      <div data-tour="messaging.tabs">
      <TabLinks
        tabs={[
          { id: 'overview', label: t('messaging.tabs.overview'), href: href('overview') },
          { id: 'list', label: t('messaging.tabs.messages'), href: href('list') },
          { id: 'drafts', label: <DraftsTabLabel type="mailer" />, href: href('drafts') },
        ]}
        value={tab}
        actions={
          <RequireWrite scope="mailer:write">
            <TabAction
              href={ap('/admin/marketing/messaging/new', host)}
              icon={<Plus className="w-4 h-4" />}
              label={t('messaging.newMessage')}
              tour="messaging.new"
            />
          </RequireWrite>
        }
      />
      </div>

      {tab === 'overview' ? (
        <div data-tour="messaging.overview">
        <Suspense fallback={<MessagingOverviewTabLoading />}>
          <MessagingOverview />
        </Suspense>
        </div>
      ) : tab === 'drafts' ? (
        <PageDrafts type="mailer" />
      ) : (
        <>
          <div data-tour="messaging.filters">
          <ListFilters entity="messaging" cards="marketing.messaging.list.kpis" fields={MESSAGING_FIELDS} search={{ ...MESSAGING_SEARCH, placeholder: t('messaging.searchPlaceholder') }} noun={t('messaging.noun')} tab="list" exportable />
          </div>
          <div data-tour="messaging.table">
          <Suspense
            key={listKey(sp)}
            fallback={
              <LoadingTable
                columns={[t('messaging.columns.title'), t('messaging.columns.template'), t('messaging.columns.audience'), t('messaging.columns.recipients'), t('messaging.columns.status'), t('messaging.columns.date'), '']}
                numeric={[t('messaging.columns.recipients')]}
              />
            }
          >
            <MailerListContent resolvedSearchParams={sp} />
          </Suspense>
          </div>
        </>
      )}
      </TabActionsHost>
    </PageBody>
  )
}

async function MailerListContent({ resolvedSearchParams }: { resolvedSearchParams: SP }) {
  const host = await getHost()
  const page = Math.max(1, parseInt(resolvedSearchParams.page || '1', 10) || 1)
  const q = normalizeQuery(MESSAGING_ENTITY, resolvedSearchParams)
  const search = q.search ?? ''

  let campaigns: Campaign[] = []
  let total = 0
  let migrationPending = false

  try {
    ;({ campaigns, total } = await listCampaigns<Campaign>(q, page, PAGE_SIZE, { get: k => resolvedSearchParams[k] ?? null }))
  } catch {
    migrationPending = true
  }
  // Who is editing each draft (owner badge).
  const [locks, session] = await Promise.all([
    getDraftLockMap('mailer', campaigns.filter(c => c.status === 'draft').map(c => c.id)),
    getAdminSession(),
  ])

  // Back link from a message: this tab, these filters, this page.
  const currentListUrl = (() => {
    const params = new URLSearchParams({ tab: 'list', ...q })
    if (page > 1) params.set('page', String(page))
    return `/admin/marketing/messaging?${params}`
  })()

  const t = await getTranslations('admin.marketing')

  if (migrationPending) {
    return (
      <div className="max-w-xl rounded-xl border border-amber-500/40 bg-amber-500/5 p-5 max-md:p-4">
        <h2 className="font-semibold text-amber-700 dark:text-amber-400 mb-2">{t('messaging.migration.title')}</h2>
        <p className="text-sm text-foreground mb-3">
          {t.rich('messaging.migration.body', { code: chunks => <code dir="ltr" className="font-mono bg-amber-500/10 px-1 rounded">{chunks}</code> })}
        </p>
        <pre dir="ltr" className="bg-amber-500/10 rounded-lg px-4 py-3 text-xs font-mono text-amber-700 dark:text-amber-400 overflow-x-auto">
          {'admin-service/database/tables/marketing.sql'}
        </pre>
      </div>
    )
  }

  async function loadPage(p: number) {
    'use server'
    await requireListAccess('/admin/marketing/messaging')
    const res = await listCampaigns<Campaign>(normalizeQuery(MESSAGING_ENTITY, resolvedSearchParams), p, PAGE_SIZE, { get: k => resolvedSearchParams[k] ?? null })
    const pageLocks = await getDraftLockMap('mailer', res.campaigns.filter(c => c.status === 'draft').map(c => c.id))
    return { rows: res.campaigns.map(c => ({ ...c, lock: pageLocks[c.id] })), total: res.total }
  }

  return (
    <MessagingTable
      loadPage={loadPage}
      campaigns={campaigns}
      total={total}
      page={page}
      pageSize={PAGE_SIZE}
      search={search}
      host={host}
      currentListUrl={currentListUrl}
      // i18n-keys: admin.marketing.messaging.template.*
      templateLabels={Object.fromEntries(TEMPLATE_KEYS.map(k => [k, t(`messaging.template.${k}`)]))}
      statusStyles={STATUS_STYLES}
      locks={locks}
      meId={session?.adminId ?? null}
    />
  )
}
