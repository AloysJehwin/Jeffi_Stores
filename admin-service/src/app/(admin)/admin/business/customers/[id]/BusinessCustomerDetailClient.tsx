'use client'

import ShareMenu from '@/components/admin/share/ShareMenu'
import TextOnWhatsAppButton from '@/components/admin/whatsapp/TextOnWhatsAppButton'
import { useState, useEffect } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import AdminSelect from '@/components/admin/AdminSelect'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite, RequireWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import IconButton from '@/components/ui/IconButton'
import { ACTION_ICONS } from '@/components/admin/action-icons'
import { Card, DetailHeader, EmptyState, EntityPage, Field, Fields, Kpi, StatusBadge, TextArea, fieldInputCls, useActionToast } from '@/components/admin/kit'
import { approvalStatus, fmtDay } from '../../_status'
import { ChangeLog } from '@/components/admin/change-log'
import DetailLoading from './view/loading'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

interface Customer {
  id: string
  email: string
  first_name: string
  last_name: string | null
  phone: string | null
  created_at: string
  company_name: string
  gst_number: string
  business_address: string
  industry: string
  approval_status: string
  approved_at: string | null
  rejection_note: string | null
}

interface Discount {
  id: string
  category_id: string
  category_name: string
  discount_pct: number
}

interface Category {
  id: string
  name: string
}

export default function BusinessCustomerDetailClient({ id }: { id: string }) {
  const t = useTranslations('admin.customers')
  // Abroad a buyer's tax ID is not a GST number.
  const india = useStoreIsIndia()
  const taxLabel = india ? t('business.gstNumber') : t('business.abroad.taxId')
  const sf = useStoreFormatters()
  const canWrite = useCanWrite('business_customers:write')
  const confirm = useConfirm()
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [discounts, setDiscounts] = useState<Discount[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [actionLoading, setActionLoading] = useState(false)
  const [rejectionNote, setRejectionNote] = useState('')
  const [showRejectForm, setShowRejectForm] = useState(false)
  const [newCategoryId, setNewCategoryId] = useState('')
  const [newDiscountPct, setNewDiscountPct] = useState('')
  const [savingDiscount, setSavingDiscount] = useState<string | null>(null)
  const toast = useActionToast()
  const showToast = (msg: string, type: 'success' | 'error' = 'success') => (type === 'error' ? toast.error(msg) : toast.success(msg))

  useEffect(() => {
    Promise.all([
      fetch(`/api/admin/business/customers/${id}`, { credentials: 'include' }).then(r => r.json()),
      fetch('/api/categories').then(r => r.json()),
    ])
      .then(([data, catData]) => {
        setCustomer(data.customer)
        setDiscounts(data.discounts || [])
        setCategories(catData.categories || [])
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }, [id])

  useLiveRefresh(() => {
    fetch(`/api/admin/business/customers/${id}`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!data?.customer) return
        setCustomer(data.customer)
        setDiscounts(data.discounts || [])
      })
      .catch(() => {})
  })

  const handleApprove = async () => {
    setActionLoading(true)
    const res = await fetch(`/api/admin/business/customers/${id}/approve`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'approve' }),
    })
    if (res.ok) {
      setCustomer(c => (c ? { ...c, approval_status: 'approved' } : c))
      showToast(t('business.customers.detail.approved'))
    } else {
      showToast(t('business.customers.detail.approveFailed'), 'error')
    }
    setActionLoading(false)
  }

  const handleReject = async () => {
    setActionLoading(true)
    const res = await fetch(`/api/admin/business/customers/${id}/approve`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reject', rejectionNote }),
    })
    if (res.ok) {
      setCustomer(c => (c ? { ...c, approval_status: 'rejected', rejection_note: rejectionNote } : c))
      setShowRejectForm(false)
      showToast(t('business.customers.detail.rejected'))
    } else {
      showToast(t('business.customers.detail.rejectFailed'), 'error')
    }
    setActionLoading(false)
  }

  // 0 deletes the discount, from Remove or typed into the field. False when the admin backs out.
  const handleDiscountChange = async (categoryId: string, pct: number) => {
    const old = pct === 0 ? discounts.find(d => d.category_id === categoryId) : undefined
    if (old && !(await confirm({ title: t('business.customers.detail.removeDiscountTitle'), message: t('business.customers.detail.removeDiscountMessage', { pct: String(old.discount_pct), category: old.category_name }), confirmLabel: t('business.customers.detail.remove'), variant: 'danger' }))) return false
    setSavingDiscount(categoryId)
    const res = await fetch('/api/admin/business/discounts', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: id, categoryId, discountPct: pct }),
    })
    if (res.ok) {
      if (pct === 0) {
        setDiscounts(d => d.filter(x => x.category_id !== categoryId))
      } else {
        setDiscounts(d => {
          const exists = d.find(x => x.category_id === categoryId)
          if (exists) return d.map(x => (x.category_id === categoryId ? { ...x, discount_pct: pct } : x))
          const cat = categories.find(c => c.id === categoryId)
          return [
            ...d,
            { id: crypto.randomUUID(), category_id: categoryId, category_name: cat?.name || '', discount_pct: pct },
          ]
        })
      }
      showToast(t('business.customers.detail.discountSaved'))
    } else {
      showToast(t('business.customers.detail.discountFailed'), 'error')
    }
    setSavingDiscount(null)
    return true
  }

  const handleAddDiscount = async () => {
    const pct = parseFloat(newDiscountPct)
    if (!newCategoryId || isNaN(pct) || pct < 0 || pct > 100) return
    await handleDiscountChange(newCategoryId, pct)
    setNewCategoryId('')
    setNewDiscountPct('')
  }

  if (loading) return <DetailLoading />

  if (!customer) {
    return (
      <div className="p-4 sm:p-6">
        <EmptyState title={t('business.customers.detail.notFound')} />
      </div>
    )
  }

  const initials =
    [customer.first_name?.[0], customer.last_name?.[0]].filter(Boolean).join('').toUpperCase() ||
    customer.company_name?.[0]?.toUpperCase() ||
    '?'
  const availableCategories = categories.filter(c => !discounts.find(d => d.category_id === c.id))
  const contact = `${customer.first_name} ${customer.last_name || ''}`.trim()

  const rejectForm = (
    <div className="space-y-2">
      <AIEnrichButton
        fieldLabel="Reason for rejecting the business account"
        value={rejectionNote}
        onChange={setRejectionNote}
        scope="business_customers:write"
        multiline
        context={`Sent to ${customer.company_name || contact} explaining why their business account application was declined. Polite, brief, factual.`}
      >
        <TextArea value={rejectionNote} onChange={e => setRejectionNote(e.target.value)} placeholder={t('business.customers.detail.rejectionPlaceholder')} rows={3} className="resize-none pe-8" />
      </AIEnrichButton>
      <div className="flex flex-wrap gap-2">
        <button onClick={handleReject} disabled={actionLoading} className="control-md grow whitespace-nowrap bg-red-600 font-semibold text-white hover:bg-red-700 disabled:opacity-60">
          {t('business.confirmReject')}
        </button>
        <button onClick={() => setShowRejectForm(false)} className="control-md grow whitespace-nowrap border border-border-default text-foreground hover:bg-surface-secondary">
          {t('business.cancel')}
        </button>
      </div>
    </div>
  )
  const rejectButton = (label: string) => (
    <button onClick={() => setShowRejectForm(true)} className="control-md w-full border border-red-500/40 font-semibold text-red-600 hover:bg-red-500/10 dark:text-red-400">
      {label}
    </button>
  )
  const approveButton = (label: string) => (
    <button onClick={handleApprove} disabled={actionLoading} className="control-md w-full bg-green-600 font-semibold text-white hover:bg-green-700 disabled:opacity-60">
      {label}
    </button>
  )

  return (
    <EntityPage
      header={
        <DetailHeader
          back={{ href: ap('/admin/business/customers'), label: t('business.customers.title') }}
          media={<div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-sm font-bold text-foreground">{initials}</div>}
          title={customer.company_name}
          status={<StatusBadge status={customer.approval_status} map={approvalStatus(t)} />}
          subtitle={customer.email}
          identifiers={[
            ...(customer.phone ? [{ label: t('business.col.phone'), value: india ? `+91 ${customer.phone}` : customer.phone }] : []),
            { label: t('business.col.joined'), value: fmtDay(customer.created_at, sf) },
          ]}

          actions={
            <>
              <ShareMenu record={{ kind: 'customer', id: customer.id }} title={customer.company_name} />
              {customer.phone && <TextOnWhatsAppButton kind="customer" id={customer.id} />}
            </>
          }
        />
      }
      kpis={
        <WidgetArea area="business.customers.detail.kpis">
          <Kpi label={taxLabel} value={customer.gst_number || '-'} />
          <Kpi label={t('business.col.industry')} value={customer.industry || '-'} />
          <Kpi label={t('business.col.contact')} value={contact || '-'} />
          <Kpi label={t('business.customers.detail.discountsSet')} value={String(discounts.length)} highlight={discounts.length > 0} />
        </WidgetArea>
      }
      main={
        <>
          <Card title={t('business.customers.detail.profile')}>
            <Fields>
              <Field label={t('business.customers.detail.companyName')} value={customer.company_name} />
              <Field label={taxLabel} value={customer.gst_number} mono copy={customer.gst_number || undefined} />
              <Field label={t('business.col.industry')} value={customer.industry} />
              <Field label={t('business.col.phone')} value={customer.phone ? (india ? `+91 ${customer.phone}` : customer.phone) : null} />
              <Field label={t('business.col.email')} value={customer.email} />
              <Field label={t('business.customers.detail.contactPerson')} value={contact} />
              <Field span={2} label={t('business.customers.detail.businessAddress')} value={customer.business_address} />
            </Fields>
          </Card>

          <Card title={t('business.customers.detail.categoryDiscounts')} hint={t('business.customers.detail.discountsHint')}>
            {discounts.length > 0 ? (
              <div className="divide-y divide-border-default">
                {discounts.map(d => (
                  <div key={d.category_id} className="flex flex-wrap items-center justify-between gap-4 py-3">
                    <span className="min-w-0 flex-1 break-words text-sm font-medium text-foreground">{d.category_name}</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        defaultValue={d.discount_pct}
                        min={0}
                        max={100}
                        step={0.5}
                        disabled={!canWrite}
                        onBlur={async e => {
                          const field = e.target
                          const val = parseFloat(field.value)
                          if (isNaN(val) || val === d.discount_pct) return
                          if (!(await handleDiscountChange(d.category_id, val))) field.value = String(d.discount_pct)
                        }}
                        className={`${fieldInputCls} w-20 text-end tabular-nums`}
                      />
                      <span className="text-sm text-foreground-secondary">%</span>
                      {savingDiscount === d.category_id && <span className="text-xs text-accent-500">{t('business.customers.detail.saving')}</span>}
                      <RequireWrite scope="business_customers:write">
                        <IconButton
                          icon={ACTION_ICONS.delete.icon}
                          label={t('business.customers.detail.remove')}
                          variant="danger"
                          onClick={() => handleDiscountChange(d.category_id, 0)}
                        />
                      </RequireWrite>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-foreground-muted">{t('business.customers.detail.noDiscounts')}</p>
            )}

            {availableCategories.length > 0 && (
              <RequireWrite scope="business_customers:write">
                <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-border-default pt-4">
                  <div className="w-full sm:min-w-[200px] sm:flex-1 sm:w-auto">
                    <AdminSelect
                      label={t('business.customers.detail.category')}
                      value={newCategoryId}
                      onChange={setNewCategoryId}
                      placeholder={t('business.customers.detail.selectCategory')}
                      options={availableCategories.map(c => ({ value: c.id, label: c.name }))}
                      sm
                    />
                  </div>
                  <div className="flex w-full gap-2 sm:w-auto">
                    <div className="w-28">
                      <label className="mb-2 block text-sm font-medium text-foreground-secondary">{t('business.customers.detail.discountPct')}</label>
                      <input
                        type="number"
                        value={newDiscountPct}
                        onChange={e => setNewDiscountPct(e.target.value)}
                        placeholder={t('business.customers.detail.discountExample')}
                        min={0}
                        max={100}
                        step={0.5}
                        className={`${fieldInputCls} text-end tabular-nums`}
                      />
                    </div>
                    <button onClick={handleAddDiscount} disabled={!newCategoryId || !newDiscountPct} className="control-md flex-1 self-end bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-50 sm:flex-none">
                      {t('business.customers.detail.add')}
                    </button>
                  </div>
                </div>
              </RequireWrite>
            )}
          </Card>
        </>
      }
      aside={
        <>
        <Card title={t('business.customers.detail.approval')}>
          {customer.approval_status === 'pending' && (
            <div className="space-y-3">
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm text-amber-700 dark:text-amber-400">{t('business.customers.detail.awaitingReview')}</div>
              <RequireWrite scope="business_customers:write">
                {approveButton(t('business.customers.detail.approveAccount'))}
                {!showRejectForm ? rejectButton(t('business.customers.detail.rejectAccount')) : rejectForm}
              </RequireWrite>
            </div>
          )}

          {customer.approval_status === 'approved' && (
            <div className="space-y-3">
              <div className="rounded-lg border border-green-500/40 bg-green-500/5 p-3 text-sm text-green-700 dark:text-green-400">
                {customer.approved_at ? t('business.customers.detail.approvedOn', { date: fmtDay(customer.approved_at, sf) }) : t('business.status.approved')}
              </div>
              <RequireWrite scope="business_customers:write">{!showRejectForm ? rejectButton(t('business.customers.detail.revokeReject')) : rejectForm}</RequireWrite>
            </div>
          )}

          {customer.approval_status === 'rejected' && (
            <div className="space-y-3">
              <div className="rounded-lg border border-red-500/40 bg-red-500/5 p-3 text-sm text-red-600 dark:text-red-400">
                {t('business.customers.detail.rejected')}
                {customer.rejection_note && <p className="mt-1 font-normal text-foreground-secondary">{customer.rejection_note}</p>}
              </div>
              <RequireWrite scope="business_customers:write">{approveButton(t('business.customers.detail.approveInstead'))}</RequireWrite>
            </div>
          )}
        </Card>
        <ChangeLog kind="business_customer" id={id} variant="compact" version={`${customer.approval_status}|${customer.approved_at ?? ""}`} />
        </>
      }
    />
  )
}
