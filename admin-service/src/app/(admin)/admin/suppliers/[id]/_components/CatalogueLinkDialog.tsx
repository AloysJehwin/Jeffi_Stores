'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminTypeahead from '@/components/admin/AdminTypeahead'
import AdminSelect from '@/components/admin/AdminSelect'
import { Dialog } from '@/components/admin/kit/dialog'
import SupplierPriceFields from '@/components/admin/purchasing/SupplierPriceFields'
import { FormButton, FormField, FormGrid, NumberInput, TextArea, TextInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { useActionToast } from '@/components/admin/kit/toast'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { readPoSuggestion } from '@/lib/purchasing/prefill'
import { PURCHASE_UNITS } from '@/lib/purchasing/purchase-units'

/** A supplier catalogue line as the supplier page loads it. */
export type CatalogueLink = {
  id: string
  product_id: string
  product_name: string
  variant_id: string | null
  variant_name: string | null
  sub_variant_id: string | null
  sub_variant_name: string | null
  sku: string | null
  supplier_sku: string | null
  unit_cost: string | number
  list_price?: string | number | null
  discount_pct?: string | number | null
  gst?: string | number | null
  sell_price?: string | number | null
  gst_inclusive: boolean
  purchase_unit: string | null
  purchase_unit_factor: string | number | null
  moq: string | number | null
  lead_time_days: number | null
  is_preferred: boolean
  notes: string | null
  stock: string | number | null
  effective_date: string | null
}

type Leaf = { product_id: string; variant_id: string; sub_variant_id: string; gst?: string; sell_price?: number | null }
const str = (v: unknown) => (v == null ? '' : String(v))

function initial(link: CatalogueLink | null) {
  return {
    supplier_sku: str(link?.supplier_sku),
    unit_cost: link ? String(Number(link.unit_cost)) : '',
    list_price: link?.list_price == null ? '' : String(Number(link.list_price)),
    discount_pct: link?.discount_pct == null ? '' : String(Number(link.discount_pct)),
    gst_inclusive: link?.gst_inclusive === true,
    purchase_unit: str(link?.purchase_unit),
    purchase_unit_factor: link?.purchase_unit_factor ? String(Number(link.purchase_unit_factor)) : '1',
    moq: link?.moq == null ? '' : String(Number(link.moq)),
    lead_time_days: str(link?.lead_time_days),
    is_preferred: link?.is_preferred === true,
    notes: str(link?.notes),
  }
}

/** Adds a product to the supplier's catalogue (link null) or edits a line. A new price is kept as a new dated row. */
export default function CatalogueLinkDialog({
  supplierId,
  link,
  open,
  onClose,
  onSaved,
}: {
  supplierId: string
  link: CatalogueLink | null
  open: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const india = useStoreIsIndia()
  const [f, setF] = useState(() => initial(link))
  const [leaf, setLeaf] = useState<Leaf | null>(null)
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<typeof f>) => setF(p => ({ ...p, ...patch }))

  useEffect(() => {
    if (!open) return
    setF(initial(link))
    setLeaf(null)
    setSearch('')
  }, [open, link])

  // i18n-keys: admin.commerce.purchaseOrders.form.purchaseUnits.*
  const units = PURCHASE_UNITS.map(u => ({ value: u.value as string, label: t(`purchaseOrders.form.purchaseUnits.${u.key}`) }))
  if (f.purchase_unit && !units.some(u => u.value === f.purchase_unit)) units.push({ value: f.purchase_unit, label: f.purchase_unit })

  const cost = parseFloat(f.unit_cost)
  const factor = parseFloat(f.purchase_unit_factor)
  const listed = Number(f.list_price) > 0
  const ready = (link || leaf) && Number.isFinite(cost) && cost >= 0 && factor > 0

  async function save() {
    if (!ready || saving) return
    setSaving(true)
    const body = {
      ...(leaf ? { product_id: leaf.product_id, variant_id: leaf.variant_id || null, sub_variant_id: leaf.sub_variant_id || null } : {}),
      supplier_sku: f.supplier_sku,
      unit_cost: f.unit_cost,
      list_price: f.list_price,
      discount_pct: listed ? f.discount_pct || '0' : '',
      gst_inclusive: f.gst_inclusive,
      purchase_unit: f.purchase_unit,
      purchase_unit_factor: f.purchase_unit_factor,
      moq: f.moq,
      lead_time_days: f.lead_time_days,
      is_preferred: f.is_preferred,
      notes: f.notes,
    }
    try {
      const res = await fetch(`/api/admin/suppliers/${supplierId}/catalogue${link ? `/${link.id}` : ''}`, {
        method: link ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(body),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || t('suppliers.catalogue.saveFailed'))
      toast.success(link ? t('suppliers.catalogue.saved') : t('suppliers.catalogue.added'))
      onSaved()
      onClose()
    } catch (e: any) {
      toast.error(e?.message || t('suppliers.catalogue.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const leafName = link ? [link.product_name, link.variant_name, link.sub_variant_name].filter(Boolean).join(' / ') : ''
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={link ? t('suppliers.catalogue.editTitle') : t('suppliers.catalogue.addTitle')}
      description={link ? leafName : t('suppliers.catalogue.addHint')}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>
            {tc('actions.cancel')}
          </FormButton>
          <FormButton type="button" onClick={save} disabled={!ready} pending={saving}>
            {link ? tc('actions.save') : t('suppliers.catalogue.add')}
          </FormButton>
        </>
      }
    >
      <FormGrid cols={2}>
        {!link && (
          <FormField label={t('suppliers.catalogue.fields.product')} required span={2}>
            <AdminTypeahead
              type="po_line_items"
              value={search}
              onChange={v => {
                setSearch(v)
                setLeaf(null)
              }}
              onSelect={s => {
                const { product_id, variant_id, sub_variant_id, tax_rate, sell_price } = readPoSuggestion(s.id)
                setLeaf({ product_id, variant_id, sub_variant_id, gst: tax_rate, sell_price })
                setSearch(s.label)
              }}
              placeholder={t('suppliers.catalogue.productPlaceholder')}
            />
          </FormField>
        )}
        <FormField label={t('suppliers.catalogue.fields.supplierSku')} hint={t('suppliers.catalogue.supplierSkuHint')}>
          <TextInput value={f.supplier_sku} maxLength={100} onChange={e => set({ supplier_sku: e.target.value })} />
        </FormField>
        <SupplierPriceFields
          value={f}
          onChange={set}
          gstRate={link?.gst != null ? Number(link.gst) : leaf?.gst ? Number(leaf.gst) : null}
          sellingPrice={Number(link ? link.sell_price : leaf?.sell_price) || null}
          costHint={t('suppliers.catalogue.unitCostHint')}
          required
        />
        {/* A purchase order abroad carries no tax, and a list price never does. */}
        {india && !listed && (
        <FormField label={t('suppliers.catalogue.fields.gst')}>
          <SegmentedControl
            ariaLabel={t('suppliers.catalogue.fields.gst')}
            value={f.gst_inclusive ? 'incl' : 'ex'}
            onChange={v => set({ gst_inclusive: v === 'incl' })}
            options={[
              { value: 'ex', label: t('suppliers.catalogue.exGst') },
              { value: 'incl', label: t('suppliers.catalogue.inclGst') },
            ]}
          />
        </FormField>
        )}
        <FormField label={t('suppliers.catalogue.fields.preferred')} hint={t('suppliers.catalogue.preferredHint')}>
          <SegmentedControl
            ariaLabel={t('suppliers.catalogue.fields.preferred')}
            value={f.is_preferred ? 'yes' : 'no'}
            onChange={v => set({ is_preferred: v === 'yes' })}
            options={[
              { value: 'no', label: t('suppliers.catalogue.no') },
              { value: 'yes', label: t('suppliers.catalogue.yes') },
            ]}
          />
        </FormField>
        <FormField label={t('suppliers.catalogue.fields.purchaseUnit')}>
          <AdminSelect sm value={f.purchase_unit} onChange={v => set({ purchase_unit: v })} options={units} />
        </FormField>
        <FormField label={t('suppliers.catalogue.fields.factor')} hint={t('suppliers.catalogue.factorHint')} required>
          <NumberInput value={f.purchase_unit_factor} min={0} step="any" onChange={e => set({ purchase_unit_factor: e.target.value })} />
        </FormField>
        <FormField label={t('suppliers.catalogue.fields.moq')} hint={t('suppliers.catalogue.moqHint')}>
          <NumberInput value={f.moq} min={0} step="any" onChange={e => set({ moq: e.target.value })} />
        </FormField>
        <FormField label={t('suppliers.catalogue.fields.leadDays')}>
          <NumberInput value={f.lead_time_days} min={0} step="1" onChange={e => set({ lead_time_days: e.target.value })} />
        </FormField>
        <FormField label={t('suppliers.catalogue.fields.notes')} span={2}>
          <TextArea value={f.notes} maxLength={500} rows={2} onChange={e => set({ notes: e.target.value })} />
        </FormField>
      </FormGrid>
    </Dialog>
  )
}
