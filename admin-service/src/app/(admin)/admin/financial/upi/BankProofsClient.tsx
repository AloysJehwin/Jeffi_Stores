'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { EmptyState, ErrorState, Pager, Section, TableSkeleton, fetchJson, usePagedList } from '@/components/admin/kit'
import BankProofReview, { type ProofRow } from './BankProofReview'

const PAGE_SIZE = 10

/** Bank transfer proofs (GET /api/admin/payments/bank-transfer). */
export default function BankProofsClient() {
  const t = useTranslations('admin.commerce')
  const [status, setStatus] = useState('pending')
  const [account, setAccount] = useState<string | null>(null)
  const list = usePagedList<ProofRow>({
    key: status,
    pageSize: PAGE_SIZE,
    fetchPage: async (page, signal) => {
      const q = new URLSearchParams({ status, limit: String(PAGE_SIZE), offset: String((page - 1) * PAGE_SIZE) })
      const data = await fetchJson(`/api/admin/payments/bank-transfer?${q}`, signal)
      setAccount(data.bank?.accountNumber ?? null)
      return { rows: data.items ?? [], total: data.total ?? null }
    },
  })
  const filters = [
    { value: 'pending', label: t('financial.bankProofs.status.pending') },
    { value: 'approved', label: t('financial.bankProofs.status.approved') },
    { value: 'rejected', label: t('financial.bankProofs.status.rejected') },
  ]

  return (
    <Section title={t('financial.col.payments')}>
      <div className="mb-4 w-full max-w-[14rem]">
        <AdminSelect sm ariaLabel={t('financial.col.status')} value={status} onChange={setStatus} options={filters} />
      </div>
      {list.error ? (
        <ErrorState bare body={list.error} />
      ) : list.loading ? (
        <TableSkeleton rows={4} cols={4} />
      ) : list.rows.length === 0 ? (
        <EmptyState bare title={status === 'pending' ? t('financial.bankProofs.none') : t('financial.bankProofs.noneMatching')} />
      ) : (
        <div className="space-y-3">
          {list.rows.map(p => (
            <BankProofReview key={p.id} proof={p} account={account} onDecided={list.reload} />
          ))}
          <Pager control={list.pager} noun={t('financial.nouns.proofs')} />
        </div>
      )}
    </Section>
  )
}
