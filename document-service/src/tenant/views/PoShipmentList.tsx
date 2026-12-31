import type { ReactNode } from 'react'
import { fillTrackingUrl, isPoShipmentLate } from '@jeffi/api-contracts'
import type { DocText } from '../../lib/doc-text'
import type { PoShipment } from '../../lib/po-shipments'

// The shipments already sent on a purchase order's page: one card each, with its lines, transport, papers and the
// latest of its timeline. One not yet received can be corrected or called off.

interface Props {
  token: string
  text: DocText
  shipments: PoShipment[]
  lineName: (poItemId: string) => { name: string; unit: string }
  fmtDay: (day: string) => string
  fmtTime: (at: string) => string
  quantity: (n: number) => string
  /** The order is still open: corrections are allowed. */
  open: boolean
  /** The store's day, for lateness. */
  today: string
}

const TONE: Record<string, string> = { delivered: 'bg-green-100 text-green-800', received: 'bg-green-100 text-green-800', cancelled: 'bg-gray-100 text-gray-600', late: 'bg-red-100 text-red-800' }

export default function PoShipmentList({ token, text, shipments, lineName, fmtDay, fmtTime, quantity, open, today }: Props) {
  const t = (k: string, v?: Record<string, string | number>) => text.t(`shipments.${k}`, v)
  const base = `/${encodeURIComponent(token)}/shipments`
  return (
    <ul className="space-y-3">
      {shipments.map(s => {
        const state = s.cancelled_at ? 'cancelled' : s.received_at ? 'received' : isPoShipmentLate(s, today) ? 'late' : s.status
        const link = fillTrackingUrl(s.tracking_url, s.tracking_number)
        const editable = open && !s.received_at && !s.cancelled_at
        return (
          <li key={s.id} id={`ship-${s.seq}`} className="rounded-lg border border-gray-200 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 bg-gray-50 px-4 py-2.5">
              <span className="font-semibold text-gray-800">{t('list.title', { seq: s.seq })}</span>
              {/* i18n-keys: documents.shipments.status.* */}
              <span className={`rounded px-2 py-0.5 text-xs font-semibold ${TONE[state] ?? 'bg-blue-100 text-blue-800'}`}>{t(`status.${state}`)}</span>
            </div>
            <div className="space-y-3 px-4 py-3">
              <dl className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
                <Row label={t(`mode.${s.mode}`)} value={s.carrier_name ?? s.vehicle_number} />
                {s.tracking_number && (
                  <Row label={t('field.tracking_number')} value={link ? <a href={link} className="break-all text-[#1a6a8a] underline" rel="noopener noreferrer nofollow" target="_blank">{s.tracking_number}</a> : s.tracking_number} />
                )}
                {s.vehicle_number && s.carrier_name && <Row label={t('field.vehicle_number')} value={s.vehicle_number} />}
                {s.eway_bill_no && <Row label={t('field.eway_bill_no')} value={s.eway_bill_no} />}
                {s.dispatched_on && <Row label={t('field.dispatched_on')} value={fmtDay(s.dispatched_on)} />}
                {s.expected_on && <Row label={t('field.expected_on')} value={fmtDay(s.expected_on)} />}
                {s.parcels != null && <Row label={t('field.parcels')} value={quantity(s.parcels)} />}
                {s.weight_kg != null && <Row label={t('field.weight_kg')} value={quantity(Number(s.weight_kg))} />}
              </dl>
              <ul className="divide-y divide-gray-100">
                {s.items.map(i => {
                  const l = lineName(i.po_item_id)
                  return (
                    <li key={i.po_item_id} className="flex justify-between gap-4 py-1.5">
                      <span className="min-w-0 break-words text-gray-700">{l.name}</span>
                      <span className="shrink-0 font-medium text-gray-900">{quantity(Number(i.quantity))} <span className="text-xs text-gray-500">{l.unit}</span></span>
                    </li>
                  )
                })}
              </ul>
              {s.documents.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {s.documents.map(d => (
                    <a key={d.id} href={`${base}/${s.id}/documents/${d.id}`} className="inline-flex h-8 max-w-full items-center rounded-md border border-gray-300 px-3 text-xs text-gray-700" target="_blank" rel="noopener">
                      {/* i18n-keys: documents.shipments.doc.* */}
                      <span className="truncate">{t(`doc.${d.kind}`)}: {d.file_name}</span>
                    </a>
                  ))}
                </div>
              )}
              {s.note && (
                <div>
                  <p className="text-gray-500">{t('field.note')}</p>
                  <p className="whitespace-pre-line break-words text-gray-900">{s.note}</p>
                </div>
              )}
              {s.events.length > 0 && (
                <ol className="space-y-1 border-s-2 border-gray-200 ps-3">
                  {s.events.slice(0, 5).map(e => (
                    <li key={e.id} className="flex justify-between gap-3 text-xs">
                      {/* i18n-keys: documents.shipments.event.* */}
                      <span className="min-w-0 break-words text-gray-700">
                        {e.kind === 'status' && e.status ? t(`status.${e.status}`) : t(`event.${e.kind}`)}
                        {e.location && <> · {e.location}</>}
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-gray-500">{fmtTime(e.happened_at)}</span>
                    </li>
                  ))}
                </ol>
              )}
              {editable && (
                <div className="flex gap-2 pt-1">
                  <a href={`/${encodeURIComponent(token)}?edit=${s.id}#ship-form`} className="inline-flex h-8 shrink-0 items-center self-start rounded-md border border-gray-300 px-3 text-sm font-medium text-gray-700">{t('list.correct')}</a>
                  <details className="min-w-0 flex-1 text-sm">
                    <summary className="inline-flex h-8 cursor-pointer list-none items-center rounded-md border border-gray-300 px-3 font-medium text-red-700">{t('list.callOff')}</summary>
                    <form method="post" action={`${base}/${s.id}/cancel`} className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-red-50 p-3">
                      <span className="text-red-800">{t('list.callOffConfirm')}</span>
                      <button type="submit" className="inline-flex h-8 items-center rounded-md bg-red-700 px-3 text-sm font-semibold text-white">{t('list.callOffYes')}</button>
                    </form>
                  </details>
                </div>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** One line: the label at the start, its value at the end. */
function Row({ label, value }: { label: string; value: ReactNode }) {
  if (value == null || value === '') return null
  return (
    <div className="flex justify-between gap-4 border-b border-gray-100 py-1.5">
      <dt className="min-w-0 break-words text-gray-500">{label}</dt>
      <dd className="min-w-0 break-words text-end text-gray-900">{value}</dd>
    </div>
  )
}
