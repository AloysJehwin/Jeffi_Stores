'use client'

import { useEffect, useId, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { FormButton, FormField, MoneyInput, TextArea, TextInput } from '@/components/admin/kit/form'
import AdminSelect from '@/components/admin/AdminSelect'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import SacField from '@/components/admin/tax/SacField'
import Toggle from '@/components/ui/Toggle'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import {
  DOCUMENT_ADDON_UNIT_MAX,
  blankDocumentAddon,
  documentAddonError,
  gstSlabsWith,
  normaliseDocumentAddon,
  type DocumentAddon,
  type DocumentAddonInput,
} from '@/lib/documents/addons-shared'

const API = '/api/admin/invoices/addons'

// `key` is local only: ids are the server's, so a new card has none until saved.
interface Card {
  key: string
  id: string | null
  data: DocumentAddonInput
  saved: string
}

const toCard = (a: DocumentAddon): Card => {
  const { id, ...rest } = a
  const data = { ...normaliseDocumentAddon(rest), sort_order: a.sort_order }
  return { key: id, id, data, saved: JSON.stringify(data) }
}

const money = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : '0.00')

function AddonCard({ card, canWrite, onChange, onSaved, onRemoved }: { card: Card; canWrite: boolean; onChange: (data: DocumentAddonInput) => void; onSaved: (c: Card) => void; onRemoved: () => void }) {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const confirm = useConfirm()
  const uid = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const a = card.data
  const disabled = !canWrite || busy
  const dirty = card.id === null || JSON.stringify(a) !== card.saved
  const set = (patch: Partial<DocumentAddonInput>) => {
    setError(null)
    onChange({ ...a, ...patch })
  }
  const errText = (k: string) => {
    // i18n-keys: admin.commerce.documentAddons.errors.*
    return ['nameRequired', 'nameTooLong', 'price', 'gstRate', 'sacCode', 'sacRequired', 'unit', 'tooMany'].includes(k) ? t(`documentAddons.errors.${k}`) : t('documentAddons.saveFailed')
  }
  const counterpart = a.price_includes_gst
    ? t('documentAddons.exGstHint', { amount: money(a.price / (1 + a.gst_rate / 100)) })
    : t('documentAddons.inclGstHint', { amount: money(a.price * (1 + a.gst_rate / 100)) })

  async function save() {
    const body = normaliseDocumentAddon(a, india)
    const bad = documentAddonError(body)
    if (bad) return setError(errText(bad))
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(card.id ? `${API}/${card.id}` : API, {
        method: card.id ? 'PATCH' : 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok || !d.addon) return setError(errText(typeof d.error === 'string' ? d.error : ''))
      onSaved({ ...toCard(d.addon), key: card.key })
    } catch {
      setError(t('documentAddons.saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!card.id) return onRemoved()
    const ok = await confirm({ message: t('documentAddons.deleteConfirm', { name: a.name }), variant: 'danger', confirmLabel: t('documentAddons.delete') })
    if (!ok) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`${API}/${card.id}`, { method: 'DELETE', credentials: 'same-origin' })
      if (!res.ok) return setError(t('documentAddons.deleteFailed'))
      onRemoved()
    } catch {
      setError(t('documentAddons.deleteFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-lg border border-border-default p-3 space-y-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <FormField label={t('documentAddons.name')} htmlFor={`${uid}-name`}>
            <TextInput id={`${uid}-name`} value={a.name} disabled={disabled} maxLength={120} placeholder={t('documentAddons.namePlaceholder')} onChange={e => set({ name: e.target.value })} />
          </FormField>
        </div>
        {canWrite && (
          <div className="flex h-control shrink-0 items-center self-end">
            <button type="button" title={t('documentAddons.delete')} aria-label={t('documentAddons.delete')} disabled={busy} onClick={remove} className="p-1.5 text-foreground-muted hover:text-red-500 disabled:opacity-30">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
      <FormField label={t('documentAddons.description')} htmlFor={`${uid}-desc`}>
        <TextArea id={`${uid}-desc`} rows={2} value={a.description ?? ''} disabled={disabled} maxLength={2000} onChange={e => set({ description: e.target.value || null })} className="resize-y" />
      </FormField>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <FormField label={t('documentAddons.price')} htmlFor={`${uid}-price`} hint={india ? counterpart : undefined}>
          <MoneyInput id={`${uid}-price`} min={0} value={Number.isFinite(a.price) ? a.price : ''} disabled={disabled} onChange={e => set({ price: e.target.value === '' ? NaN : Number(e.target.value) })} />
        </FormField>
        <FormField label={t('documentAddons.unit')} htmlFor={`${uid}-unit`}>
          <TextInput id={`${uid}-unit`} value={a.unit} disabled={disabled} maxLength={DOCUMENT_ADDON_UNIT_MAX} onChange={e => set({ unit: e.target.value.toUpperCase() })} />
        </FormField>
        {india && <span className="col-span-2 flex items-center gap-2 self-center text-sm text-foreground">
          <Toggle size="sm" checked={a.price_includes_gst} disabled={disabled} onChange={v => set({ price_includes_gst: v })} ariaLabel={t('documentAddons.priceIncludesGst')} />
          {t('documentAddons.priceIncludesGst')}
        </span>}
      </div>
      {india && <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-foreground-secondary">{t('documentAddons.taxMode')}</span>
          <SegmentedControl
            ariaLabel={t('documentAddons.taxMode')}
            value={a.tax_mode}
            onChange={v => !disabled && set({ tax_mode: v === 'own' ? 'own' : 'items' })}
            options={[
              { value: 'items', label: t('documentAddons.taxItems') },
              { value: 'own', label: t('documentAddons.taxOwn') },
            ]}
          />
        </div>
        <p className="text-xs text-foreground-muted">{t(a.tax_mode === 'items' ? 'documentAddons.taxItemsHint' : 'documentAddons.taxOwnHint')}</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="col-span-2">
            <FormField label={t('documentAddons.sac')} htmlFor={`${uid}-sac`} hint={t('documentAddons.sacHint')}>
              <SacField
                id={`${uid}-sac`}
                kind="charge"
                name={a.name}
                value={a.sac_code ?? ''}
                disabled={disabled}
                onChange={code => set({ sac_code: code || null })}
                onPick={(code, rate) => set({ sac_code: code, gst_rate: rate })}
              />
            </FormField>
          </div>
          <AdminSelect
            id={`${uid}-gst`}
            label={t('documentAddons.gst')}
            value={String(a.gst_rate)}
            disabled={disabled}
            onChange={v => set({ gst_rate: Number(v) })}
            options={gstSlabsWith(a.gst_rate).map(r => ({ value: String(r), label: t('documentAddons.gstSlab', { rate: r }) }))}
          />
        </div>
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm text-foreground">
          <Toggle size="sm" checked={a.is_active} disabled={disabled} onChange={v => set({ is_active: v })} ariaLabel={t('documentAddons.active')} />
          {t('documentAddons.active')}
        </span>
        {canWrite && (
          <FormButton type="button" disabled={!dirty} pending={busy} pendingLabel={t('documentAddons.saving')} onClick={save}>
            {t('documentAddons.save')}
          </FormButton>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  )
}

/** The Add-ons tab: the catalogue of standalone charges any quotation, invoice or cash sale can take as a line. */
export default function DocumentAddonsManager({ canWrite: allowed = true }: { canWrite?: boolean }) {
  const t = useTranslations('admin.commerce')
  // The add-ons routes take either documents' write scope.
  const invoices = useCanWrite('invoices')
  const quotations = useCanWrite('quotations')
  const canWrite = allowed && (invoices || quotations)
  const india = useStoreIsIndia()
  const [cards, setCards] = useState<Card[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [seq, setSeq] = useState(0)

  useEffect(() => {
    let off = false
    fetch(API, { credentials: 'same-origin' })
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (r.status === 403) throw new Error(t('documentAddons.noPermission'))
        if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`)
        return d
      })
      .then(d => !off && setCards((Array.isArray(d.addons) ? d.addons : []).map(toCard)))
      .catch(e => !off && setError(e.message || 'Failed'))
    return () => {
      off = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (error) return <p className="text-sm text-red-600">{t('documentAddons.loadFailed', { error })}</p>
  if (!cards)
    return (
      <div className="space-y-3" aria-busy="true" aria-label={t('documentAddons.loading')}>
        <div className="h-4 w-2/3 animate-pulse rounded bg-surface-secondary" />
        <div className="h-40 animate-pulse rounded-lg bg-surface-secondary" />
      </div>
    )
  const patch = (key: string, f: (c: Card) => Card | null) => setCards(all => (all ?? []).flatMap(c => (c.key === key ? [f(c)] : [c])).filter((c): c is Card => !!c))
  return (
    <div className="space-y-3">
      <p className="text-xs text-foreground-muted">{t('documentAddons.intro')}</p>
      {cards.length === 0 && <p className="text-xs text-foreground-muted">{t('documentAddons.empty')}</p>}
      {cards.map(c => (
        <AddonCard
          key={c.key}
          card={c}
          canWrite={canWrite}
          onChange={data => patch(c.key, x => ({ ...x, data }))}
          onSaved={n => patch(c.key, () => n)}
          onRemoved={() => patch(c.key, () => null)}
        />
      ))}
      {canWrite && (
        <FormButton
          type="button"
          variant="secondary"
          icon={Plus}
          onClick={() => {
            setSeq(seq + 1)
            setCards(all => [...(all ?? []), { key: `new-${seq}`, id: null, data: blankDocumentAddon(india), saved: '' }])
          }}
        >
          {t('documentAddons.add')}
        </FormButton>
      )}
    </div>
  )
}
