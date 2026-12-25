'use client'

import { useState, type FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, Badge, btnGhost, btnPrimary, inputCls, Kpi, Section, Table, count, type Col, type Tone } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { AdminPartnersView, AdminPartnerRow, ApplicationRow } from '@controller/lib/partners/queries'
import type { PartnerTerms } from '@controller/lib/partners/config'

const day = (s: string | null) => (s ? new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '-')
const inr = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const TONE: Record<string, Tone> = { pending: 'amber', approved: 'green', rejected: 'muted', active: 'green', paused: 'muted' }

// Marketing > Partners. Staff review the applicants' full details; approving makes the partner (terms from the config, a
// mail goes to the applicant), and a payout is recorded by hand after the money has been sent.
// i18n-keys: controller.marketing.partners.status.* controller.marketing.partners.type.*
export default function PartnersClient({ initial, terms }: { initial: AdminPartnersView; terms: PartnerTerms }) {
  const t = useTranslations('controller.marketing')
  const canWrite = useCanWrite('marketing:write')
  const toast = useActionToast()
  const [view, setView] = useState(initial)
  const [busy, setBusy] = useState<string | null>(null)
  const [payFor, setPayFor] = useState<AdminPartnerRow | null>(null)
  const [pay, setPay] = useState({ amountInr: '', reference: '', note: '' })

  const reload = async () => {
    const r = await api<AdminPartnersView>('/api/controller/marketing/partners')
    if (r.ok) setView(r.data)
  }

  async function review(a: ApplicationRow, action: 'approve' | 'reject') {
    setBusy(a.id)
    const r = await api<{ emailed?: boolean; already?: boolean }>('/api/controller/marketing/partners/applications', { method: 'POST', json: { id: a.id, action } })
    setBusy(null)
    if (!r.ok) return toast.error(r.data.error || t('partners.failed'))
    toast.success(action === 'reject' ? t('partners.rejected') : r.data.emailed === false ? t('partners.approvedNoMail') : t('partners.approved'))
    await reload()
  }

  async function record(e: FormEvent) {
    e.preventDefault()
    if (!payFor) return
    setBusy(payFor.id)
    const r = await api<{ settled: number; unallocatedPaise: number }>('/api/controller/marketing/partners/payouts', { method: 'POST', json: { partnerId: payFor.id, ...pay } })
    setBusy(null)
    if (!r.ok) return toast.error(r.data.error || t('partners.failed'))
    toast.success(t('partners.payoutRecorded', { n: r.data.settled }))
    setPayFor(null)
    setPay({ amountInr: '', reference: '', note: '' })
    await reload()
  }

  const type = (v: string) => t(`partners.type.${v}`)
  const appCols: Col<ApplicationRow>[] = [
    { key: 'applicant', label: t('partners.cols.applicant'), wrap: true, sort: r => r.name, render: r => (<span className="flex flex-col"><span className="font-medium">{r.name}</span><span className="text-xs text-foreground-muted break-all">{r.email} · {r.phone}</span></span>) },
    { key: 'firm', label: t('partners.cols.firm'), wrap: true, sort: r => r.firm, render: r => (<span className="flex flex-col"><span>{r.firm}</span><span className="text-xs text-foreground-muted">{type(r.partnerType)} · {r.city}, {r.state}</span></span>) },
    { key: 'clients', label: t('partners.cols.clients'), num: true, hideUnder: 'md', sort: r => r.clientCount, render: r => count(r.clientCount) },
    { key: 'about', label: t('partners.cols.about'), wrap: true, hideUnder: 'md', render: r => (<span className="flex flex-col gap-0.5 text-xs">{r.website && <span className="break-all">{r.website}</span>}{r.message && <span className="text-foreground-muted">{r.message}</span>}</span>) },
    { key: 'status', label: t('partners.cols.status'), sort: r => r.status, render: r => <Badge tone={TONE[r.status] ?? 'muted'}>{t(`partners.status.${r.status}`)}</Badge> },
    { key: 'applied', label: t('partners.cols.applied'), hideUnder: 'md', sort: r => r.createdAt, render: r => day(r.createdAt) },
    {
      key: 'actions',
      label: '',
      render: r =>
        canWrite && r.status !== 'approved' ? (
          <span className="flex gap-2">
            <button type="button" className={btnPrimary} disabled={busy === r.id} onClick={() => review(r, 'approve')}>{t('partners.approve')}</button>
            {r.status === 'pending' && <button type="button" className={btnGhost} disabled={busy === r.id} onClick={() => review(r, 'reject')}>{t('partners.reject')}</button>}
          </span>
        ) : null,
    },
  ]
  const partnerCols: Col<AdminPartnerRow>[] = [
    { key: 'partner', label: t('partners.cols.partner'), wrap: true, sort: r => r.email, render: r => (<span className="flex flex-col"><span className="font-medium">{r.firm ?? r.email}</span><span className="text-xs text-foreground-muted break-all">{r.email}{r.ownerId ? '' : ` · ${t('partners.notLinked')}`}</span></span>) },
    { key: 'type', label: t('partners.cols.type'), hideUnder: 'md', sort: r => r.partnerType, render: r => type(r.partnerType) },
    { key: 'terms', label: t('partners.cols.terms'), hideUnder: 'md', render: r => t('partners.termsValue', { pct: r.commissionPct, months: r.commissionMonths }) },
    { key: 'merchants', label: t('partners.cols.merchants'), num: true, hideUnder: 'md', sort: r => r.merchants, render: r => count(r.merchants) },
    { key: 'accrued', label: t('partners.cols.accrued'), num: true, hideUnder: 'md', sort: r => r.accruedPaise, render: r => inr(r.accruedPaise) },
    { key: 'paid', label: t('partners.cols.paid'), num: true, hideUnder: 'md', sort: r => r.paidPaise, render: r => inr(r.paidPaise) },
    { key: 'outstanding', label: t('partners.cols.outstanding'), num: true, sort: r => r.outstandingPaise, render: r => <span className="font-semibold">{inr(r.outstandingPaise)}</span> },
    { key: 'status', label: t('partners.cols.status'), render: r => <Badge tone={TONE[r.status] ?? 'muted'}>{t(`partners.status.${r.status}`)}</Badge> },
    { key: 'actions', label: '', render: r => (canWrite && r.outstandingPaise > 0 ? <button type="button" className={btnGhost} onClick={() => setPayFor(r)}>{t('partners.recordPayout')}</button> : null) },
  ]
  const totals = view.partners.reduce((s, p) => ({ accrued: s.accrued + p.accruedPaise, paid: s.paid + p.paidPaise }), { accrued: 0, paid: 0 })

  return (
    <div className="space-y-5">
      <Section title={t('partners.applications')}>
        <div className="space-y-3">
          <p className="text-sm text-foreground-muted">{t('partners.termsNote', { pct: terms.pct, months: terms.months })}</p>
          <Table rows={view.applications} cols={appCols} rowKey={r => r.id} empty={t('partners.noApplications')} />
        </div>
      </Section>
      <Section title={t('partners.partners')}>
        <div className="space-y-4">
          <WidgetArea area="console.marketing.partners.kpis" title={t('partners.partners')}>
            <Kpi key="partners" label={t('partners.kpi.partners')} value={count(view.partners.length)} />
            <Kpi key="accrued" label={t('partners.kpi.accrued')} value={inr(totals.accrued)} />
            <Kpi key="outstanding" label={t('partners.kpi.outstanding')} value={inr(totals.accrued - totals.paid)} />
          </WidgetArea>
          {payFor && (
            <form onSubmit={record} className="grid grid-cols-1 items-end gap-3 rounded-lg border border-border-default p-4 sm:grid-cols-4">
              <p className="text-sm font-medium sm:col-span-4">{t('partners.payoutFor', { partner: payFor.firm ?? payFor.email, outstanding: inr(payFor.outstandingPaise) })}</p>
              <label className="text-xs font-medium">
                {t('partners.amountInr')}
                <input className={`${inputCls} mt-1`} type="number" min="0.01" step="any" required value={pay.amountInr} onChange={e => setPay(p => ({ ...p, amountInr: e.target.value }))} />
              </label>
              <label className="text-xs font-medium">
                {t('partners.reference')}
                <input className={`${inputCls} mt-1`} required maxLength={120} value={pay.reference} onChange={e => setPay(p => ({ ...p, reference: e.target.value }))} />
              </label>
              <label className="text-xs font-medium">
                {t('partners.note')}
                <input className={`${inputCls} mt-1`} maxLength={500} value={pay.note} onChange={e => setPay(p => ({ ...p, note: e.target.value }))} />
              </label>
              <span className="flex gap-2">
                <button type="submit" className={btnPrimary} disabled={busy === payFor.id}>{t('partners.savePayout')}</button>
                <button type="button" className={btnGhost} onClick={() => setPayFor(null)}>{t('partners.cancel')}</button>
              </span>
              <p className="text-xs text-foreground-muted sm:col-span-4">{t('partners.payoutHelp')}</p>
            </form>
          )}
          <Table rows={view.partners} cols={partnerCols} rowKey={r => r.id} empty={t('partners.noPartners')} />
        </div>
      </Section>
    </div>
  )
}
