import { useTranslations } from 'next-intl'
import type { TenantDetail, BankAccount, TenantBilling } from '@/lib/tenant-registry'
import { Field, FieldGrid, Mono, Section, StatusPill } from '../EcomUI'
import { inr, money, rowRegion } from '../cells'
import { LedgerTable, TransactionsTable, type TablePage } from '../detail/BillingTables'

function maskAccount(n: string | null): string {
  if (!n) return '—'
  return n.length <= 4 ? n : `••••${n.slice(-4)}`
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="rounded-lg border border-border-default bg-surface-secondary px-3 py-2.5 sm:px-4 sm:py-3 min-w-0">
      <div className="text-[11px] sm:text-xs uppercase tracking-wide text-foreground-muted truncate" title={label}>{label}</div>
      <div
        className={`text-base sm:text-lg font-semibold mt-0.5 tabular-nums break-words ${
          tone === 'good' ? 'text-green-600 dark:text-green-400' : tone === 'bad' ? 'text-red-600 dark:text-red-400' : 'text-foreground'
        }`}
      >
        {value}
      </div>
    </div>
  )
}

export default function CommerceTab({
  tenant: t,
  billing,
  bank,
  txPage,
  ledgerPage,
}: {
  tenant: TenantDetail
  billing: TenantBilling | null
  bank: BankAccount | null
  txPage: TablePage
  ledgerPage: TablePage
}) {
  const tr = useTranslations('controller.console')
  const totals = billing?.totals
  // The totals add up the store's own currency; the settlement balance is rupees.
  const cur = (v: number) => money(v, rowRegion(t).currency, 2)
  const prepaidGross = (totals?.gross ?? 0) - (totals?.codGross ?? 0)

  return (
    <div className="space-y-5 sm:space-y-6 min-w-0">
      <Section title={tr('tenantTabs.commerce.money')}>
        {!billing || billing.transactionCount === 0 ? (
          <p className="text-sm text-foreground-muted">{tr('tenantTabs.commerce.noTransactions')}</p>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
            <Stat label={tr('tenantTabs.commerce.gmv')} value={cur(totals!.gross)} />
            <Stat label={tr('tenantTabs.commerce.commission')} value={cur(totals!.commission)} />
            <Stat label={tr('tenantTabs.commerce.gatewayFees')} value={cur(totals!.fees)} />
            <Stat label={tr('tenantTabs.commerce.storeShare')} value={cur(totals!.tenantShare)} />
            <Stat label={tr('tenantTabs.commerce.settlementBalance')} value={inr(billing.balance, 2)} tone={billing.balance >= 0 ? 'good' : 'bad'} />
            <Stat label={tr('tenantTabs.commerce.transactions')} value={billing.transactionCount.toLocaleString('en-IN')} />
            <Stat label={tr('tenantTabs.commerce.prepaid')} value={cur(prepaidGross)} />
            <Stat label={tr('tenantTabs.commerce.cod')} value={cur(totals!.codGross)} />
          </div>
        )}
      </Section>

      <Section title={tr('tenantTabs.commerce.payoutAccount')}>
        {!bank ? (
          <p className="text-sm text-foreground-muted">{tr('tenantTabs.commerce.noPayoutAccount')}</p>
        ) : (
          <FieldGrid>
            <Field label={tr('tenantTabs.commerce.status')} value={<StatusPill status={bank.verification_status} />} />
            <Field label={tr('tenantTabs.commerce.holder')} value={bank.verified_name || bank.holder_name} />
            <Field label={tr('tenantTabs.commerce.account')} value={<Mono>{maskAccount(bank.account_number)}</Mono>} />
            <Field label="IFSC" value={<Mono>{bank.ifsc || '—'}</Mono>} />
            {bank.upi_id && <Field wide label="UPI" value={<Mono>{bank.upi_id}</Mono>} />}
            {bank.verified_name && bank.holder_name && bank.verified_name !== bank.holder_name && (
              <Field
                wide
                label={tr('tenantTabs.commerce.nameMismatch')}
                value={
                  <span className="text-amber-600 dark:text-amber-400 text-xs">
                    {tr('tenantTabs.commerce.mismatch', { entered: bank.holder_name, verified: bank.verified_name })}
                  </span>
                }
              />
            )}
          </FieldGrid>
        )}
      </Section>

      {billing && (
        <>
          <Section title={tr('tenantTabs.commerce.transactions')}>
            <TransactionsTable rows={billing.transactions} total={billing.transactionCount} paging={txPage} />
          </Section>
          <Section title={tr('tenantTabs.commerce.settlementLedger')}>
            <LedgerTable rows={billing.ledger} total={billing.ledgerCount} balance={billing.balance} paging={ledgerPage} />
          </Section>
        </>
      )}
    </div>
  )
}
