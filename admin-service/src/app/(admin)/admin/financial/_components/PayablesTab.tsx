'use client'

import { ExportButton } from '@/components/admin/export/ExportButton'
import { useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { Plus } from 'lucide-react'
import DatePicker from '@/components/ui/DatePicker'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Banner, Dialog, FormField, Kpi, NumberInput, Section, Table, TextInput, useActionToast, type Col, SplitRow } from '@/components/admin/kit'
import { useOverviewData, useStoreDay } from '@/components/admin/kit/period'
import { CardTable } from '@/components/admin/kit/card-table'
import { PayablesTabSkeleton } from './FinanceSkeletons'
import { KeyedTrendCard, type TrendPoint } from '@/components/admin/kit/charts'
import { delta } from '@/lib/overview/period'
import {
  AGING_COLORS,
  AgingDonutCard,
  FinancePeriodBar,
  useFinancePeriod,
  type AgingDonutRow,
} from './finance'
import { PayablesPayModal } from './PayablesPayModal'
import { StatusBadge, useWholeMoney } from './shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

// Client-side mirror of the server contract (see api/.../payables/summary.ts). Narrowed once here.

type Totals = {
  outstanding: number
  due_this_week: number
  overdue: number
  paid: number
  bills_open: number
}

type Bill = {
  id: string
  expense_number: string
  supplier_id: string | null
  supplier_name: string
  total_amount: number
  paid_amount: number
  due_date: string | null
  days_overdue: number | null
  status: string
  supplier_bank_name: string | null
  supplier_account_number: string | null
  supplier_ifsc: string | null
  supplier_upi_id: string | null
}

type SupplierRow = {
  supplier_id: string | null
  supplier_name: string
  bills_open: number
  outstanding: number
  overdue: number
}

type AgingKey = 'current' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90_plus'
type Aging = { key: AgingKey; label: string; value: number }

type Overview = {
  range: { from: string; to: string }
  previous_range: { from: string; to: string }
  bucket: 'day' | 'week' | 'month'
  current: Totals
  previous: Totals
  series: TrendPoint[]
  pay_methods: string[]
  by_dim: Aging[]
  by_dim2: SupplierRow[]
  top: Bill[]
}

const AGING_COLOR: Record<AgingKey, string> = {
  current: AGING_COLORS.current,
  d1_30: 'rgb(132 204 22)',
  d31_60: AGING_COLORS.d31_60,
  d61_90: AGING_COLORS.d61_90,
  d90_plus: AGING_COLORS.d90_plus,
}

const remaining = (b: Bill) => Math.max(b.total_amount - b.paid_amount, 0)

export function PayablesTab({ initialData: _initialData }: { initialData?: unknown } = {}) {
  const t = useTranslations('admin.commerce')
  const { from, to } = useFinancePeriod()
  const { data, error, loading, reload } = useOverviewData<Overview>(
    `/api/admin/financial/payables?from=${from}&to=${to}`
  )
  const [showAdd, setShowAdd] = useState(false)
  const [payBill, setPayBill] = useState<Bill | null>(null)
  const canWrite = useCanWrite('financial:write')

  return (
    <div className="space-y-5 max-md:space-y-4">
      <FinancePeriodBar
        onRefresh={reload}
        busy={loading}
        actions={
          <>
            <ExportButton exportKey="financial.payables" range={{ from, to }} />
            {canWrite && (
              <button
                type="button"
                onClick={() => setShowAdd(true)}
                className="control-md inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-accent-500 px-3 text-sm font-medium text-white hover:bg-accent-600"
              >
                <Plus className="h-4 w-4 shrink-0" /> {t('financial.payables.addBill')}
              </button>
            )}
          </>
        }
      />

      {error && <Banner ok={false}>{error}</Banner>}
      {loading && !data ? <PayablesTabSkeleton /> : data && <Body d={data} canWrite={canWrite} onPay={setPayBill} />}

      {showAdd && (
        <AddBillDialog
          onClose={() => setShowAdd(false)}
          onSaved={() => {
            setShowAdd(false)
            reload()
          }}
        />
      )}

      {payBill && (
        <PayModalHost
          bill={payBill}
          onClose={() => {
            setPayBill(null)
            reload()
          }}
        />
      )}
    </div>
  )
}

function Body({ d, canWrite, onPay }: { d: Overview; canWrite: boolean; onPay: (b: Bill) => void }) {
  const t = useTranslations('admin.commerce')
  const fmt = useStoreFormatters()
  const money = useWholeMoney()
  const c = d.current
  const p = d.previous

  const methodLabels: Record<string, string> = {
    bank_transfer: t('financial.txnMethod.bankTransfer'),
    upi: 'UPI',
    cash: t('financial.payMethod.cash'),
    cheque: t('financial.payMethod.cheque'),
  }

  const agingRows: AgingDonutRow[] = d.by_dim.map(r => ({
    label: r.label,
    value: r.value,
    color: AGING_COLOR[r.key],
  }))

  const billCols: Col<Bill>[] = [
    {
      key: 'bill',
      wrap: true,
      label: t('financial.col.bill'),
      render: r => (
        <div className="min-w-0">
          <Link
            href={ap(`/admin/financial/payables/${r.id}/view`)}
            className="font-mono text-xs text-foreground hover:text-accent-500 hover:underline"
          >
            {r.expense_number}
          </Link>
          <div className="text-xs text-foreground-muted">
            {r.supplier_id ? (
              <Link
                href={ap(`/admin/suppliers/${r.supplier_id}/view`)}
                className="hover:text-accent-500 hover:underline"
              >
                {r.supplier_name}
              </Link>
            ) : (
              r.supplier_name
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'due',
      label: t('financial.col.due'),
      render: r =>
        r.due_date ? (
          <span className={r.days_overdue ? 'text-red-500 dark:text-red-400' : 'text-foreground-muted'}>
            {fmt.date(r.due_date, { day: '2-digit', month: 'short', year: 'numeric' })}
            {r.days_overdue ? ` · ${t('financial.payables.daysLate', { days: r.days_overdue })}` : ''}
          </span>
        ) : (
          <span className="text-foreground-muted">—</span>
        ),
    },
    { key: 'total', label: t('financial.col.amount'), num: true, render: r => money(r.total_amount) },
    { key: 'paid', label: t('financial.col.paid'), num: true, render: r => money(r.paid_amount) },
    {
      key: 'due_now',
      label: t('financial.col.dueNow'),
      num: true,
      render: r => <span className="font-medium">{money(remaining(r))}</span>,
    },
    { key: 'status', label: t('financial.col.status'), render: r => <StatusBadge status={r.status} /> },
    {
      key: 'action',
      label: '',
      render: r =>
        canWrite ? (
          <div className="text-end">
            <button
              type="button"
              onClick={() => onPay(r)}
              className="control-sm relative hit-44 rounded-md bg-accent-500 px-2 text-xs font-medium text-white hover:bg-accent-600"
            >
              {t('financial.payables.pay')}
            </button>
          </div>
        ) : null,
    },
  ]

  const supplierCols: Col<SupplierRow>[] = [
    {
      key: 'name',
      wrap: true,
      label: t('financial.col.supplier'),
      render: r =>
        r.supplier_id ? (
          <Link
            href={ap(`/admin/suppliers/${r.supplier_id}/view`)}
            className="font-medium text-foreground hover:text-accent-500 hover:underline"
          >
            {r.supplier_name}
          </Link>
        ) : (
          <span className="font-medium text-foreground">{r.supplier_name}</span>
        ),
    },
    { key: 'bills_open', label: t('financial.col.openBills'), num: true, render: r => fmt.number(r.bills_open) },
    { key: 'overdue', label: t('financial.col.overdue'), num: true, render: r => money(r.overdue) },
    { key: 'outstanding', label: t('financial.col.outstanding'), num: true, render: r => money(r.outstanding) },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="financial.payables.kpis">
        <Kpi
          label={t('financial.kpi.outstanding')}
          value={money(c.outstanding)}
          delta={delta(c.outstanding, p.outstanding)}
          invert
          highlight
        />
        <Kpi label={t('financial.kpi.overdue')} value={money(c.overdue)} delta={delta(c.overdue, p.overdue)} invert />
        <Kpi label={t('financial.kpi.dueThisWeek')} value={money(c.due_this_week)} sub={t('financial.payables.nextSevenDays')} />
        <Kpi label={t('financial.kpi.paidInPeriod')} value={money(c.paid)} delta={delta(c.paid, p.paid)} />
        <Kpi
          label={t('financial.kpi.openBills')}
          value={fmt.number(c.bills_open)}
          delta={delta(c.bills_open, p.bills_open)}
          invert
        />
      </WidgetArea>

      {c.overdue > 0 && (
        <Banner ok={false}>
          {t('financial.payables.pastDue', { amount: money(c.overdue) })}
        </Banner>
      )}

      <WidgetArea area="financial.payables.charts" kind="blocks" cols={1}>
      <SplitRow
        at="xl"
        wide={
          // i18n-keys: admin.commerce.financial.chart.granHint.*
          <KeyedTrendCard
            title={t('financial.section.outflowByMethod')}
            hint={t(`financial.chart.granHint.${d.bucket}`)}
            data={d.series}
            keys={d.pay_methods}
            labels={methodLabels}
            granularity={d.bucket}
          />
        }
        narrow={
          <AgingDonutCard
            title={t('financial.section.aging')}
            rows={agingRows}
            total={money(c.outstanding)}
            centerLabel={t('financial.kpi.outstanding')}
          />
        }
      />
      </WidgetArea>

      <Section title={t('financial.section.openBills')}>
        <CardTable rows={d.top} cols={billCols} rowKey={r => r.id} empty={t('financial.payables.noOpenBills')} />
      </Section>

      <Section title={t('financial.section.topSuppliers')}>
        <Table
          rows={d.by_dim2}
          cols={supplierCols}
          rowKey={r => r.supplier_id ?? r.supplier_name}
          empty={t('financial.payables.noSupplierBalances')}
        />
      </Section>
    </div>
  )
}

// Add-bill dialog; posts to the untouched POST /api/admin/financial/payables route.
function AddBillDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const tc = useTranslations('common')
  const toast = useActionToast()
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    supplier_name: '',
    amount: '',
    tax_amount: '',
    expense_date: '',
    due_date: '',
    description: '',
    supplier_gstin: '',
    notes: '',
  })
  const canSubmit = !!(form.supplier_name && form.amount && form.expense_date) && !saving

  const submit = async () => {
    if (!canSubmit) return
    setSaving(true)
    const res = await fetch('/api/admin/financial/payables', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    })
    toast.result({ ok: res.ok }, { success: t('financial.payables.billSaved'), error: t('financial.payables.billSaveFailed') })
    setSaving(false)
    if (res.ok) onSaved()
  }

  const upd = <K extends keyof typeof form>(k: K) => (v: (typeof form)[K]) => setForm(f => ({ ...f, [k]: v }))

  return (
    <Dialog
      open
      size="lg"
      title={t('financial.payables.newBill')}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="control-md whitespace-nowrap border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary"
          >
            {tc('actions.cancel')}
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={submit}
            className="control-md whitespace-nowrap bg-accent-500 px-3 text-sm font-medium text-white hover:bg-accent-600 disabled:opacity-50"
          >
            {saving ? t('financial.payables.saving') : t('financial.payables.saveBill')}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <FormField label={t('financial.col.supplier')} required>
          <TextInput value={form.supplier_name} onChange={e => upd('supplier_name')(e.target.value)} />
        </FormField>
        <FormField label={india ? 'GSTIN' : t('financial.abroad.taxId')}>
          <TextInput
            className="font-mono"
            maxLength={india ? 15 : 20}
            placeholder={india ? '00XXXXX0000X0Z0' : undefined} // i18n-ignore
            value={form.supplier_gstin}
            onChange={e => upd('supplier_gstin')(e.target.value.toUpperCase())}
          />
        </FormField>
        <FormField label={t('financial.payables.description')} span={2}>
          <TextInput value={form.description} onChange={e => upd('description')(e.target.value)} />
        </FormField>
        <FormField label={t('financial.payables.amountExclTax')} required>
          <NumberInput step="0.01" value={form.amount} onChange={e => upd('amount')(e.target.value)} />
        </FormField>
        <FormField label={t('financial.payables.taxAmount')}>
          <NumberInput step="0.01" value={form.tax_amount} onChange={e => upd('tax_amount')(e.target.value)} />
        </FormField>
        <FormField label={t('financial.payables.billDate')} required>
          <DatePicker className="w-full" value={form.expense_date} onChange={v => upd('expense_date')(v)} />
        </FormField>
        <FormField label={t('financial.payables.dueDate')}>
          <DatePicker className="w-full" value={form.due_date} onChange={v => upd('due_date')(v)} />
        </FormField>
        <FormField label={t('financial.payables.notes')} span={2}>
          <TextInput value={form.notes} onChange={e => upd('notes')(e.target.value)} />
        </FormField>
      </div>
    </Dialog>
  )
}

function PayModalHost({ bill, onClose }: { bill: Bill; onClose: () => void }) {
  const t = useTranslations('admin.commerce')
  const toast = useActionToast()
  // The store's today: a UTC date proposed yesterday's date before 05:30 in India.
  const { today } = useStoreDay()
  const [payForm, setPayForm] = useState({
    amount: remaining(bill).toFixed(2),
    payment_date: today,
    payment_method: 'bank_transfer',
    reference: '',
  })
  const [paying, setPaying] = useState(false)

  const submitPayment = async () => {
    if (!payForm.amount) return
    setPaying(true)
    const res = await fetch(`/api/admin/financial/payables/${bill.id}/pay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payForm),
    })
    toast.result({ ok: res.ok }, { success: t('financial.payables.paymentRecorded'), error: t('financial.payables.paymentFailed') })
    setPaying(false)
    if (res.ok) onClose()
  }

  return (
    <PayablesPayModal
      payModal={{
        ...bill,
        total_amount: String(bill.total_amount),
        paid_amount: String(bill.paid_amount),
      }}
      payForm={payForm}
      setPayForm={setPayForm}
      paying={paying}
      submitPayment={submitPayment}
      closePayModal={onClose}
    />
  )
}
