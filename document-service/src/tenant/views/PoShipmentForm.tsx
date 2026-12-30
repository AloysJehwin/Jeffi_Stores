import type { DocText } from '../../lib/doc-text'

// The supplier's form for one shipment, on the purchase order's page: a plain form that posts without any script, one
// column on a phone, labels above the fields. Vehicle and driver show only for a transporter or the supplier's own
// vehicle (CSS :has on the chosen mode; ids without underscores, which Tailwind reads as spaces).

export type ShipForm = Record<string, string>

export interface FormLine { id: string; name: string; unit: string; left: number; ordered: number }

interface Props {
  token: string
  text: DocText
  lines: FormLine[]
  values: ShipForm
  errors: Record<string, string>
  /** The shipment being corrected; none adds one. */
  editing: { id: string; seq: number } | null
  /** India: e-way bill and LR wording. */
  india: boolean
  quantity: (n: number) => string
}

const input = 'block w-full h-10 rounded-md border border-gray-300 bg-white px-3 text-base text-gray-900 focus:border-[#1a3a4a] focus:outline-none focus:ring-1 focus:ring-[#1a3a4a]'
const label = 'block text-sm font-medium text-gray-700 mb-1'

export default function PoShipmentForm({ token, text, lines, values, errors, editing, india, quantity }: Props) {
  const t = (k: string, v?: Record<string, string | number>) => text.t(`shipments.${k}`, v)
  // i18n-keys: documents.shipments.errors.*
  const err = (field: string) => errors[field] && <p className="mt-1 text-sm text-red-700" role="alert">{t(`errors.${errors[field]}`)}</p>
  const action = editing ? `/${encodeURIComponent(token)}/shipments/${editing.id}` : `/${encodeURIComponent(token)}/shipments`
  const field = (name: string, props: Record<string, unknown> = {}) => (
    <div>
      <label htmlFor={`f-${name}`} className={label}>{t(`field.${name}`)}</label>
      <input id={`f-${name}`} name={name} defaultValue={values[name] ?? ''} className={input} aria-invalid={errors[name] ? true : undefined} {...props} />
      {err(name)}
    </div>
  )
  const mode = values.mode || 'courier'
  return (
    <form id="ship-form" method="post" action={action} encType="multipart/form-data" className="group space-y-5 rounded-lg border border-gray-200 p-4 sm:p-5" noValidate>
      <div>
        <h3 className="text-base font-semibold text-gray-900">{editing ? t('form.editTitle', { seq: editing.seq }) : t('form.title')}</h3>
        <p className="mt-1 text-sm text-gray-500">{t('form.intro')}</p>
      </div>
      {errors.form && <p className="rounded-md bg-red-50 p-3 text-sm text-red-800" role="alert">{t(`errors.${errors.form}`)}</p>}

      <fieldset className="space-y-2">
        <legend className={label}>{t('form.lines')}</legend>
        {lines.map(l => (
          <div key={l.id} className="flex items-center gap-3 rounded-md border border-gray-200 px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm text-gray-800">{l.name}</p>
              <p className="text-xs text-gray-500">{t('form.left', { count: quantity(l.left), unit: l.unit })}</p>
            </div>
            <input
              name={`qty_${l.id}`} type="number" inputMode="decimal" min="0" max={l.left} step="any" aria-label={t('form.qtyFor', { name: l.name })}
              defaultValue={values[`qty_${l.id}`] ?? ''} disabled={l.left <= 0} className="h-10 w-24 shrink-0 rounded-md border border-gray-300 px-2 text-end text-base disabled:bg-gray-100"
            />
          </div>
        ))}
        {err('lines')}
      </fieldset>

      <fieldset>
        <legend className={label}>{t('field.mode')}</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {(['courier', 'transporter', 'own_vehicle'] as const).map(m => (
            <label key={m} className="flex h-10 cursor-pointer items-center gap-2 rounded-md border border-gray-300 px-3 text-sm has-[:checked]:border-[#1a3a4a] has-[:checked]:bg-[#1a3a4a]/5">
              <input id={`m-${m === 'own_vehicle' ? 'own' : m}`} type="radio" name="mode" value={m} defaultChecked={mode === m} className="h-4 w-4" />
              {t(`mode.${m}`)}
            </label>
          ))}
        </div>
        {err('mode')}
      </fieldset>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="group-has-[#m-own:checked]:hidden">{field('carrier_name', { maxLength: 80, autoComplete: 'organization' })}</div>
        {field('tracking_number', { maxLength: 64, autoCapitalize: 'characters', placeholder: india ? t('field.trackingHintIndia') : undefined })}
        <div className="sm:col-span-2">{field('tracking_url', { type: 'url', inputMode: 'url', maxLength: 500, placeholder: 'https://' })}</div>
      </div>

      <div className="hidden grid-cols-1 gap-4 sm:grid-cols-3 group-has-[#m-transporter:checked]:grid group-has-[#m-own:checked]:grid">
        {field('vehicle_number', { maxLength: 20, autoCapitalize: 'characters' })}
        {field('driver_name', { maxLength: 80, autoComplete: 'name' })}
        {field('driver_phone', { type: 'tel', inputMode: 'tel', autoComplete: 'tel', maxLength: 20 })}
        <p className="text-xs text-gray-500 sm:col-span-3">{t(india ? 'form.vehicleHintIndia' : 'form.vehicleHint')}</p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {india && field('eway_bill_no', { inputMode: 'numeric', maxLength: 14, pattern: '[0-9 ]*' })}
        {field('dispatched_on', { type: 'date' })}
        {field('expected_on', { type: 'date' })}
        {field('parcels', { type: 'number', inputMode: 'numeric', min: 1, step: 1 })}
        {field('weight_kg', { type: 'number', inputMode: 'decimal', min: 0, step: 'any' })}
      </div>

      <div>
        <label htmlFor="f-note" className={label}>{t('field.note')}</label>
        <textarea id="f-note" name="note" rows={3} maxLength={500} defaultValue={values.note ?? ''} className="block w-full rounded-md border border-gray-300 px-3 py-2 text-base" />
        {err('note')}
      </div>

      <fieldset className="space-y-3">
        <legend className={label}>{t('form.papers')}</legend>
        <p className="text-xs text-gray-500">{t('form.papersHint')}</p>
        {(india ? (['invoice', 'lr', 'ewaybill'] as const) : (['invoice', 'other'] as const)).map(k => (
          <div key={k}>
            <label htmlFor={`d-${k}`} className="block text-sm text-gray-700 mb-1">{t(`doc.${k}`)}</label>
            <input id={`d-${k}`} name={`doc_${k}`} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="block w-full text-sm file:me-3 file:h-10 file:rounded-md file:border-0 file:bg-gray-100 file:px-3" />
          </div>
        ))}
        {err('documents')}
      </fieldset>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {editing && <a href={`/${encodeURIComponent(token)}#shipments`} className="inline-flex h-10 items-center justify-center rounded-md border border-gray-300 px-4 text-sm font-medium text-gray-700">{t('form.cancelEdit')}</a>}
        <button type="submit" className="inline-flex h-10 items-center justify-center rounded-md bg-[#1a3a4a] px-5 text-sm font-semibold text-white">{editing ? t('form.saveEdit') : t('form.submit')}</button>
      </div>
    </form>
  )
}

/** The form's fields filled from a saved shipment (for a correction). */
export function formFrom(s: { mode: string; items: Array<{ po_item_id: string; quantity: string }> } & Record<string, unknown>): ShipForm {
  const v: ShipForm = {}
  for (const k of ['mode', 'carrier_name', 'tracking_number', 'tracking_url', 'vehicle_number', 'driver_name', 'driver_phone', 'eway_bill_no', 'dispatched_on', 'expected_on', 'parcels', 'weight_kg', 'note'])
    v[k] = s[k] == null ? '' : String(s[k])
  if (v.weight_kg) v.weight_kg = String(Number(v.weight_kg))
  for (const i of s.items) v[`qty_${i.po_item_id}`] = String(Number(i.quantity))
  return v
}

