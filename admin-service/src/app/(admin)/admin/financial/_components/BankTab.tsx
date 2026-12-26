'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Upload } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Banner, Kpi, ListPeriodBar, Section, TabAction, TableSkeleton, count } from '@/components/admin/kit'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { Pager } from '@/components/admin/kit/pager'
import { useOverviewData } from '@/components/admin/overview/kit'
import type { SupportedBank } from '@/lib/finance/bank-statements/types'
import type { BankAccountRow, BankSummary, BankTxnRow } from '@/lib/finance/bank-reconciliation/types'
import { AccountDialog } from './bank/AccountDialog'
import { AccountsStrip } from './bank/AccountsStrip'
import { BankEmpty } from './bank/BankEmpty'
import { BankFilterRow, EMPTY_FILTERS, filterQuery, summaryQuery, type BankFilters } from './bank/BankFilterRow'
import { BankToolsDialog } from './bank/BankToolsDialog'
import { MonthsTable } from './bank/MonthsTable'
import { TxnDrawer } from './bank/TxnDrawer'
import { TxnList } from './bank/TxnList'
import { UploadDialog } from './bank/UploadDialog'
import { errorKey, rupees, useDay, useLast } from './bank/bank-ui'

interface AccountsData {
  accounts: BankAccountRow[]
  banks: SupportedBank[]
}

interface TxnPage {
  rows: BankTxnRow[]
  total: number
  page: number
  pageSize: number
}

const PAGE_SIZE = 50

/** Finance → Bank: statements in, every line matched to what the books know. */
export function BankTab() {
  const t = useTranslations('admin.commerce.financial.bank')
  const canWrite = useCanWrite('financial:write')
  const day = useDay()
  const [showArchived, setShowArchived] = useState(false)
  const [filters, setFilters] = useState<BankFilters>(EMPTY_FILTERS)
  const [page, setPage] = useState(1)
  const [openId, setOpenId] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [tools, setTools] = useState(false)
  const [editing, setEditing] = useState<BankAccountRow | 'new' | null>(null)

  const accounts = useOverviewData<AccountsData>(`/api/admin/financial/bank/accounts${showArchived ? '?archived=1' : ''}`)
  const summary = useOverviewData<BankSummary>(`/api/admin/financial/bank/summary${summaryQuery(filters)}`)
  const txns = useOverviewData<TxnPage>(`/api/admin/financial/bank/transactions?${filterQuery(filters, page, PAGE_SIZE)}`)
  const reload = () => {
    accounts.reload()
    summary.reload()
    txns.reload()
  }
  const applyFilters = (f: BankFilters) => {
    setFilters(f)
    setPage(1)
  }

  const list = accounts.data?.accounts ?? []
  const banks = accounts.data?.banks ?? []
  const s = useLast(summary.data)
  const shown = useLast(txns.data)
  const empty = !!accounts.data && !list.length && !showArchived

  return (
    <div className="space-y-5 max-md:space-y-4">
      {!empty && (
        <ListPeriodBar
          value={filters.from && filters.to ? { from: filters.from, to: filters.to } : null}
          onChange={p => applyFilters({ ...filters, from: p?.from ?? '', to: p?.to ?? '' })}
        />
      )}
      {canWrite && <TabAction onClick={() => setUploading(true)} icon={<Upload className="h-4 w-4" />} label={t('actions.upload')} />}
      {/* i18n-keys: admin.commerce.financial.bank.errors.* */}
      {accounts.error && <Banner ok={false}>{t(errorKey(accounts.error))}</Banner>}
      {!accounts.data && !accounts.error ? (
        <TableSkeleton rows={6} cols={5} />
      ) : empty ? (
        <BankEmpty banks={banks} onUpload={canWrite ? () => setUploading(true) : undefined} />
      ) : (
        <>
          <WidgetArea area="financial.bank.kpis">
            <Kpi label={t('kpi.matched')} value={s ? `${s.matchedPct}%` : '-'} sub={s ? t('kpi.matchedSub', { done: count(s.reconciledLines), total: count(s.lines) }) : undefined} highlight />
            <Kpi label={t('kpi.unmatchedIn')} value={rupees(s?.unmatchedIn.paise ?? 0)} sub={t('kpi.lines', { count: s?.unmatchedIn.count ?? 0 })} />
            <Kpi label={t('kpi.unmatchedOut')} value={rupees(s?.unmatchedOut.paise ?? 0)} sub={t('kpi.lines', { count: s?.unmatchedOut.count ?? 0 })} />
            <Kpi label={t('kpi.toReview')} value={count(s?.suggested ?? 0)} sub={t('kpi.toReviewSub')} />
            <Kpi label={t('kpi.lastStatement')} value={day(s?.lastStatementDate)} sub={s?.balancePaise != null ? t('kpi.balanceSub', { amount: rupees(s.balancePaise) }) : undefined} />
          </WidgetArea>

          <AccountsStrip
            accounts={list}
            selected={filters.accountId}
            onSelect={id => applyFilters({ ...filters, accountId: id })}
            onAdd={canWrite ? () => setEditing('new') : undefined}
            onEdit={canWrite ? a => setEditing(a) : undefined}
            showArchived={showArchived}
            onShowArchived={setShowArchived}
          />

          <Section title={t('lines.title')}>
            <BankFilterRow value={filters} onChange={applyFilters} accounts={list} onTools={() => setTools(true)} />
            {txns.error ? <Banner ok={false}>{t(errorKey(txns.error))}</Banner> : <TxnList rows={shown?.rows ?? null} loading={txns.loading} onOpen={setOpenId} showAccount={list.length > 1 && !filters.accountId} />}
            {shown && (
              <Pager
                control={{ page, pageSize: PAGE_SIZE, total: shown.total, hasNext: page * PAGE_SIZE < shown.total, loading: txns.loading, setPage }}
                noun={t('lines.noun')}
              />
            )}
          </Section>

          {s && s.months.length > 0 && <MonthsTable months={s.months} />}
        </>
      )}

      <UploadDialog open={uploading} onClose={() => setUploading(false)} accounts={list} banks={banks} onImported={reload} />
      <BankToolsDialog open={tools} onClose={() => setTools(false)} accountId={filters.accountId} onChanged={reload} />
      {editing && <AccountDialog account={editing === 'new' ? null : editing} banks={banks} onClose={() => setEditing(null)} onSaved={reload} />}
      <TxnDrawer id={openId} onClose={() => setOpenId(null)} onChanged={reload} />
    </div>
  )
}
