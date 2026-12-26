'use client'

import { useState, useEffect, useRef, type ReactNode } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { Check } from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { Badge, DraftLockBanner, LockedFieldset, TabLinks } from '@/components/admin/kit'
import { FormButton, FormField, FormFooter, FormGrid, FormPage, FormSection, NumberInput, TextArea, TextInput } from '@/components/admin/kit/form'
import { ErrorState } from '@/components/admin/kit/states'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { indianMobileDigits, storedPhone } from '@/lib/shared/phone'
import CountryPhoneInput from '@admin/app/(admin)/admin/warehouses/CountryPhoneInput'
import { useActionToast } from '@/components/admin/kit/toast'
import { RequireWrite, useHasScope } from '@/contexts/AdminScopesContext'
import DesktopOnlyNotice from '@/components/admin/DesktopOnlyNotice'
import { useEditSession } from '@/hooks/useEditSession'
import { useAutosaveDraft } from '@/hooks/useAutosaveDraft'
import AutosaveStatusPill from '@/components/admin/AutosaveStatusPill'
import { resnapshotSupplierSession } from './actions'
import { useDraftLock } from '@/hooks/useDraftLock'
import { assertDraftResponse, lockHeaders, type DraftLockState } from '@/lib/client/draft-lock-client'
import type { MergeConflict } from '@/lib/admin/draft-merge'
import MergeDialog from '@/components/admin/drafts/MergeDialog'
import SupplierProductsTab from '../_components/SupplierProductsTab'
import EditLoading from './loading'

const emptyForm = {
  name: '',
  gstin: '',
  contact_name: '',
  phone: '',
  email: '',
  address: '',
  payment_terms: '30',
  notes: '',
  bank_name: '',
  account_number: '',
  ifsc: '',
  upi_id: '',
}

type SupplierForm = typeof emptyForm

function normalizePhone(raw: string) {
  return (raw || '').replace(/^\+?91/, '').replace(/\D/g, '').slice(-10)
}

// Abroad a saved number stays whole, with its country code.
function liveToForm(s: any, india = true, country = 'IN'): SupplierForm {
  return {
    name: s.name || '',
    gstin: s.gstin || '',
    contact_name: s.contact_name || '',
    phone: india ? normalizePhone(s.phone || '') : storedPhone(s.phone, country) ?? s.phone ?? '',
    email: s.email || '',
    address: s.address || '',
    payment_terms: String(s.payment_terms ?? '30'),
    notes: s.notes || '',
    bank_name: s.bank_name || '',
    account_number: s.account_number || '',
    ifsc: s.ifsc || '',
    upi_id: s.upi_id || '',
  }
}

function mergeDraft(live: SupplierForm, df: Record<string, any>): SupplierForm {
  return {
    name: df.name ?? live.name,
    gstin: df.gstin ?? live.gstin,
    contact_name: df.contact_name ?? live.contact_name,
    phone: df.phone ?? live.phone,
    email: df.email ?? live.email,
    address: df.address ?? live.address,
    payment_terms: df.payment_terms ?? live.payment_terms,
    notes: df.notes ?? live.notes,
    bank_name: df.bank_name ?? live.bank_name,
    account_number: df.account_number ?? live.account_number,
    ifsc: df.ifsc ?? live.ifsc,
    upi_id: df.upi_id ?? live.upi_id,
  }
}

export default function EditSupplierClient({
  id,
  draftId,
  draftTitle,
  initialLock,
  productCount,
  notice,
}: {
  id: string
  /** The draft being edited: its id is the lock and session key. */
  draftId: string
  draftTitle?: string | null
  initialLock?: DraftLockState | null
  /** How many products the supplier has, for the tab. */
  productCount?: number
  /** Server-rendered "live changed since you started" banner. */
  notice?: ReactNode
}) {
  const t = useTranslations('admin.commerce')
  const router = useRouter()
  // Both tabs share the draft's autosave and lock, so the form keeps what was typed while the products are open.
  const tab = useSearchParams().get('tab') === 'products' ? 'products' : 'details'
  const [products, setProducts] = useState(productCount)
  useEffect(() => setProducts(productCount), [productCount])
  const canWrite = useHasScope('inventory:write')
  // Abroad: a tax ID in any form, a BIC without the IFSC lookup, and no UPI.
  const india = useStoreIsIndia()
  const country = useStoreConfig().region?.country ?? 'IN'
  const [form, setForm] = useState<SupplierForm>(emptyForm)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [hasDraft, setHasDraft] = useState(false)
  const [conflicts, setConflicts] = useState<MergeConflict[] | null>(null)
  const toast = useActionToast()
  const setError = (text: string) => text && toast.error(text)
  const [loadError, setLoadError] = useState('')
  const listHref = ap('/admin/suppliers?tab=suppliers&active=true')
  const viewHref = ap(`/admin/suppliers/${id}/view`)
  const [ifscLookup, setIfscLookup] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle')
  const lock = useDraftLock({ resourceType: 'supplier', resourceId: draftId, initial: initialLock })
  const edit = useEditSession({ resourceType: 'supplier', resourceId: draftId, lock })
  const publishPath = `/api/admin/suppliers/${id}/publish?draft=${draftId}`
  const readOnlyRef = useRef(lock.readOnly)
  readOnlyRef.current = lock.readOnly

  // Autosave bookkeeping — mirrors the Product editor so Cancel/Discard can wait on in-flight.
  const autosaveBlockedRef = useRef(false)
  const inFlightRef = useRef(false)
  const didHydrateRef = useRef(false)

  // Autosave shares the PATCH endpoint; payload stays byte-identical to Save as Draft.
  const autosave = useAutosaveDraft<SupplierForm>({
    enabled: v => !!v.name.trim() && !autosaveBlockedRef.current && !readOnlyRef.current,
    save: async (value, signal) => {
      inFlightRef.current = true
      try {
        const r = await fetch(`/api/admin/suppliers/${id}/draft`, {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', ...lockHeaders('supplier', draftId) },
          body: JSON.stringify({ draftId, fields: value }),
          signal,
        })
        await assertDraftResponse(r)
        setHasDraft(true)
      } finally {
        inFlightRef.current = false
      }
    },
    onLocked: (_err, unsaved) => lock.markLocked(unsaved),
  })
  const { resume } = autosave
  useEffect(() => {
    if (lock.isMine) resume()
  }, [lock.isMine, resume])

  async function hydrate() {
    try {
      const [supplierJson, draftJson] = await Promise.all([
        fetch(`/api/admin/suppliers/${id}`).then(r => r.json()),
        fetch(`/api/admin/suppliers/${id}/draft?draft=${draftId}`, { credentials: 'include' }).then(r => r.json()),
      ])
      const s = supplierJson.supplier
      if (!s) {
        setLoadError(t('suppliers.edit.notFound'))
        return
      }
      const live = liveToForm(s, india, country)
      const df = draftJson.draft_fields
      if (df) {
        setHasDraft(true)
        setForm(mergeDraft(live, df))
      } else {
        setHasDraft(false)
        setForm(live)
      }
    } catch {
      setLoadError(t('suppliers.edit.loadFailed'))
    } finally {
      setLoading(false)
    }
  }

  // Load live + draft (the draft exists: the edit page only renders for one).
  useEffect(() => {
    void hydrate().then(() => {
      didHydrateRef.current = true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, draftId])

  // Trigger autosave on form change after the initial hydrate.
  useEffect(() => {
    if (!didHydrateRef.current) return
    autosave.trigger(form)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form])

  async function lookupIfsc(code: string) {
    if (!india) return
    const clean = code.trim().toUpperCase()
    if (clean.length !== 11) return
    setIfscLookup('loading')
    try {
      const res = await fetch(`https://ifsc.razorpay.com/${clean}`)
      if (!res.ok) throw new Error()
      const data = await res.json()
      setForm(f => ({ ...f, bank_name: data.BANK || f.bank_name }))
      setIfscLookup('ok')
    } catch {
      setIfscLookup('error')
    }
  }

  async function saveDraft() {
    if (!form.name.trim()) {
      setError(t('suppliers.form.nameRequired'))
      return
    }
    setError('')
    setSaving(true)
    try {
      await autosave.flush(form)
      setHasDraft(true)
      // Resnapshot so a later Cancel reverts to this saved draft, not the pre-session state.
      await resnapshotSupplierSession(draftId)
      router.push(listHref)
    } catch (e: any) {
      setError(e?.message || t('suppliers.edit.saveDraftFailed'))
      setSaving(false)
    }
  }

  async function publish() {
    if (!form.name.trim()) {
      setError(t('suppliers.form.nameRequired'))
      return
    }
    setError('')
    setPublishing(true)
    try {
      await autosave.flush(form)
      const res = await fetch(publishPath, {
        method: 'POST',
        credentials: 'include',
        headers: lockHeaders('supplier', draftId),
      })
      if (!res.ok) {
        if (res.status === 423) lock.markLocked()
        const j = await res.json().catch(() => ({}))
        setPublishing(false)
        // Someone published overlapping edits since this draft started: pick per field.
        if (res.status === 409 && j.code === 'DRAFT_CONFLICT') {
          setConflicts(j.conflicts ?? [])
          return
        }
        setError(j.error || t('suppliers.edit.publishFailed'))
        return
      }
      // Draft row is deleted on publish — close the open session, redirect to the list.
      await edit.save().catch(() => undefined)
      router.push(listHref)
    } catch (e: any) {
      setError(e?.message || t('suppliers.edit.publishFailed'))
      setPublishing(false)
    }
  }

  async function discardDraft() {
    autosaveBlockedRef.current = true
    for (let i = 0; i < 100 && inFlightRef.current; i++) await new Promise(r => setTimeout(r, 100))
    try {
      const r = await fetch(`/api/admin/suppliers/${id}/draft?draft=${draftId}`, { method: 'DELETE', credentials: 'include' })
      if (!r.ok) {
        if (r.status === 423) lock.markLocked()
        const j = await r.json().catch(() => ({}))
        setError(j.error || t('suppliers.edit.discardFailed'))
        autosaveBlockedRef.current = false
        return
      }
      await edit.save().catch(() => undefined)
      router.push(viewHref)
    } catch (e: any) {
      setError(e?.message || t('suppliers.edit.discardFailed'))
      autosaveBlockedRef.current = false
    }
  }

  async function cancelEdit() {
    autosaveBlockedRef.current = true
    for (let i = 0; i < 100 && inFlightRef.current; i++) await new Promise(r => setTimeout(r, 100))
    const ok = await edit.cancel()
    if (!ok) {
      autosaveBlockedRef.current = false
      return
    }
    router.push(viewHref)
  }

  if (loading && tab === 'details') return <EditLoading />

  if (loadError)
    return (
      <PageBody>
        <ErrorState
          title={loadError}
          actionNode={
            <Link href={listHref} className="control-md border border-border-default text-foreground hover:bg-surface-secondary">
              {t('suppliers.detail.backToList')}
            </Link>
          }
        />
      </PageBody>
    )

  const editHref = `/admin/suppliers/${id}/edit?draft=${draftId}`
  const drafted = hasDraft || loading

  return (
    <>
      <FormPage
        header={
          <>
            <PageHeader
              back={{ href: listHref, label: t('suppliers.page.title') }}
              title={drafted ? (draftTitle ? t('suppliers.edit.editDraftNamed', { title: draftTitle }) : t('suppliers.edit.editDraft')) : t('suppliers.edit.title')}
              description={drafted ? t('suppliers.form.draftDescription') : t('suppliers.edit.description')}
              badges={drafted ? <Badge tone="amber">{t('suppliers.draftPending')}</Badge> : undefined}
            />
            <TabLinks
              scroll={false}
              value={tab}
              tabs={[
                { id: 'details', label: t('suppliers.edit.tabs.details'), href: ap(editHref) },
                { id: 'products', label: t('suppliers.edit.tabs.products'), count: products, href: ap(`${editHref}&tab=products`) },
              ]}
            />
            {tab === 'details' && <div className="md:hidden"><DesktopOnlyNotice /></div>}
          </>
        }
      >
        {tab === 'products' ? (
          <SupplierProductsTab supplierId={id} canWrite={canWrite} onCount={n => setProducts(c => (c == null ? c : c + n))} />
        ) : (
          <form
            className="space-y-5 max-md:hidden"
            onSubmit={e => {
              e.preventDefault()
              void saveDraft()
            }}
          >
            {notice}
            <DraftLockBanner lock={lock} scope="inventory:write" />
            <LockedFieldset readOnly={lock.readOnly} className="space-y-5 max-md:space-y-4">
              <FormSection title={t('suppliers.form.basicInfo')}>
                <FormGrid cols={3}>
                  <FormField label={t('suppliers.form.name')} htmlFor="sup-name" required>
                    <TextInput id="sup-name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder={t('suppliers.form.namePlaceholder')} />
                  </FormField>
                  <FormField label={india ? 'GSTIN' : t('suppliers.form.taxId')} htmlFor="sup-gstin">
                    <TextInput
                      id="sup-gstin"
                      className="font-mono"
                      value={form.gstin}
                      onChange={e => setForm(f => ({ ...f, gstin: e.target.value.toUpperCase() }))}
                      // i18n-ignore
                      placeholder={india ? '00XXXXX0000X0Z0' : undefined}
                      maxLength={india ? 15 : 20}
                    />
                  </FormField>
                  <FormField label={t('suppliers.form.paymentTermsDays')} htmlFor="sup-terms">
                    <NumberInput id="sup-terms" min="0" value={form.payment_terms} onChange={e => setForm(f => ({ ...f, payment_terms: e.target.value }))} placeholder="30" />
                  </FormField>
                  <FormField label={t('suppliers.form.contactName')} htmlFor="sup-contact">
                    <TextInput id="sup-contact" value={form.contact_name} onChange={e => setForm(f => ({ ...f, contact_name: e.target.value }))} />
                  </FormField>
                  <FormField label={t('suppliers.form.phone')} htmlFor="sup-phone">
                    {india ? (
                    <div className="flex">
                      <span className="inline-flex h-control whitespace-nowrap items-center px-3 rounded-s-lg border border-e-0 border-border-secondary bg-surface-secondary text-foreground-secondary text-sm select-none">+91</span>
                      <TextInput
                        id="sup-phone"
                        type="tel"
                        inputMode="numeric"
                        className="rounded-s-none"
                        value={form.phone}
                        onChange={e => setForm(f => ({ ...f, phone: indianMobileDigits(e.target.value) }))}
                        // i18n-ignore
                        placeholder="XXXXXXXXXX"
                      />
                    </div>
                    ) : (
                      <CountryPhoneInput id="sup-phone" value={form.phone} onChange={phone => setForm(f => ({ ...f, phone }))} country={country} />
                    )}
                  </FormField>
                  <FormField label={t('suppliers.form.email')} htmlFor="sup-email">
                    <TextInput id="sup-email" type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
                  </FormField>
                  <FormField label={t('suppliers.form.address')} htmlFor="sup-address" span={3}>
                    <TextArea id="sup-address" rows={2} value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} />
                  </FormField>
                  <FormField label={t('suppliers.form.notes')} htmlFor="sup-notes" span={3}>
                    <TextArea id="sup-notes" rows={2} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
                  </FormField>
                </FormGrid>
              </FormSection>

              <FormSection title={t('suppliers.form.bankDetails')}>
                <FormGrid cols={2}>
                  <FormField label={india ? t('suppliers.form.ifscCode') : t('suppliers.form.bic')} htmlFor="sup-ifsc">
                    <div className="relative">
                      <TextInput
                        id="sup-ifsc"
                        value={form.ifsc}
                        onChange={e => {
                          setForm(f => ({ ...f, ifsc: e.target.value.toUpperCase() }))
                          setIfscLookup('idle')
                        }}
                        onBlur={e => lookupIfsc(e.target.value)}
                        placeholder={india ? t('suppliers.form.ifscPlaceholder') : undefined}
                        maxLength={11}
                      />
                      {ifscLookup === 'loading' && <span className="absolute end-2 top-1/2 -translate-y-1/2 text-xs text-foreground-secondary">…</span>}
                      {ifscLookup === 'ok' && <Check className="absolute end-2 top-1/2 -translate-y-1/2 w-4 h-4 text-green-600 dark:text-green-400" />}
                      {ifscLookup === 'error' && <span className="absolute end-2 top-1/2 -translate-y-1/2 text-xs text-red-500">?</span>}
                    </div>
                  </FormField>
                  <FormField label={t('suppliers.form.bankName')} htmlFor="sup-bank">
                    <TextInput id="sup-bank" className="bg-surface-secondary/60" value={form.bank_name} onChange={e => setForm(f => ({ ...f, bank_name: e.target.value }))} placeholder={india ? t('suppliers.form.bankNamePlaceholder') : undefined} />
                  </FormField>
                  <FormField label={t('suppliers.form.accountNumber')} htmlFor="sup-account">
                    <TextInput id="sup-account" value={form.account_number} onChange={e => setForm(f => ({ ...f, account_number: e.target.value }))} />
                  </FormField>
                  {india && (
                    <FormField label={t('suppliers.form.upiId')} htmlFor="sup-upi">
                      <TextInput id="sup-upi" value={form.upi_id} onChange={e => setForm(f => ({ ...f, upi_id: e.target.value }))} placeholder="supplier@upi" /* i18n-ignore */ />
                    </FormField>
                  )}
                </FormGrid>
              </FormSection>
            </LockedFieldset>
            <FormFooter
              lock={lock}
              autosave={<AutosaveStatusPill status={autosave.status} />}
              draftBadge={hasDraft ? <Badge tone="amber">{t('suppliers.draftPending')}</Badge> : undefined}
              discard={hasDraft ? discardDraft : undefined}
              cancel={edit.sessionId ? cancelEdit : undefined}
              cancelHref={edit.sessionId ? undefined : listHref}
            >
              <RequireWrite scope="inventory">
                <FormButton
                  type="button"
                  variant="secondary"
                  onClick={() => void saveDraft()}
                  disabled={saving || !form.name.trim()}
                  pending={saving}
                  pendingLabel={t('suppliers.edit.saving')}
                >
                  {t('suppliers.edit.saveAsDraft')}
                </FormButton>
                <FormButton
                  type="button"
                  onClick={() => void publish()}
                  disabled={publishing || !form.name.trim()}
                  pending={publishing}
                  pendingLabel={t('suppliers.edit.publishing')}
                >
                  {t('suppliers.edit.updatePublish')}
                </FormButton>
              </RequireWrite>
            </FormFooter>
          </form>
        )}
      </FormPage>
      {conflicts && (
        <MergeDialog
          open
          conflicts={conflicts}
          publishPath={publishPath}
          onClose={() => setConflicts(null)}
          onDone={async () => {
            setConflicts(null)
            await edit.save().catch(() => undefined)
            router.push(listHref)
          }}
        />
      )}
    </>
  )
}
