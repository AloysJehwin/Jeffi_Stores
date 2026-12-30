import { PO_SHIPPABLE, poLeftToShip } from '@jeffi/api-contracts'
import type { DocText } from '../../lib/doc-text'
import type { PoShipment } from '../../lib/po-shipments'
import { poLineName, poLineUnits } from '../../lib/po-paper'
import PoShipmentForm, { formFrom, type FormLine, type ShipForm } from './PoShipmentForm'
import PoShipmentList from './PoShipmentList'

// "Shipments" on the purchase order's page: what the supplier has sent, and the form for the next one (or for the
// correction asked with ?edit=). The form stays until every line is on its way; a closed order shows no form.

export interface ShippingState {
  shipments: PoShipment[]
  /** After a failed post: what was typed and what is wrong. */
  values?: ShipForm
  errors?: Record<string, string>
  editId?: string | null
  /** A save just went through. */
  saved?: 'added' | 'changed' | 'cancelled' | null
  today: string
}

interface Props {
  po: { status: string }
  items: any[]
  token: string
  text: DocText
  india: boolean
  state: ShippingState
  fmtDay: (day: string) => string
  fmtTime: (at: string) => string
  quantity: (n: number) => string
}

export default function PoShipments({ po, items, token, text, india, state, fmtDay, fmtTime, quantity }: Props) {
  const t = (k: string, v?: Record<string, string | number>) => text.t(`shipments.${k}`, v)
  const pieces = text.t('page.pieces')
  const units = text.units
  const unitOf = (it: any) => poLineUnits(it, pieces, units).purchase
  const lineName = (id: string) => {
    const it = items.find(i => i.id === id)
    return it ? { name: poLineName(it), unit: unitOf(it).unit } : { name: '—', unit: '' }
  }
  const open = (PO_SHIPPABLE as readonly string[]).includes(po.status)
  const editing = state.editId ? state.shipments.find(s => s.id === state.editId && !s.received_at && !s.cancelled_at) ?? null : null
  const ordered = items.map(it => ({ id: it.id, quantity: Math.round(unitOf(it).quantity * 1000) / 1000, received: Number(it.quantity_received ?? 0) / (Number(it.purchase_unit_factor) || 1) }))
  const others = state.shipments.filter(s => !s.cancelled_at && !s.received_at && s.id !== editing?.id).flatMap(s => s.items)
  const left = poLeftToShip(ordered, others)
  const lines: FormLine[] = items.map(it => ({ id: it.id, name: poLineName(it), unit: unitOf(it).unit, left: left.get(it.id) ?? 0, ordered: ordered.find(o => o.id === it.id)!.quantity }))
  const anyLeft = lines.some(l => l.left > 0)
  const values = state.values ?? (editing ? formFrom(editing as any) : {})
  // What the form can't show: errors of the whole post, and every error once the form is gone (nothing left to send).
  const formShown = open && (!!editing || anyLeft)
  const errors = state.errors ?? {}
  const outside = Object.entries(errors).filter(([k]) => k === 'form' || !formShown).map(([, v]) => v)

  return (
    <section id="shipments" className="space-y-3" aria-labelledby="shipments-title">
      <div>
        <h2 id="shipments-title" className="text-lg font-semibold text-gray-900">{t('title')}</h2>
        <p className="text-sm text-gray-500">{t(state.shipments.length ? 'subtitle' : 'empty')}</p>
      </div>
      {/* i18n-keys: documents.shipments.saved.* */}
      {state.saved && <p className="rounded-md bg-green-50 p-3 text-sm text-green-800" role="status">{t(`saved.${state.saved}`)}</p>}
      {/* i18n-keys: documents.shipments.errors.* */}
      {outside.length > 0 && (
        <div className="rounded-md bg-red-50 p-3 text-sm text-red-800" role="alert">
          {[...new Set(outside)].map(k => <p key={k}>{t(`errors.${k}`)}</p>)}
        </div>
      )}
      {state.shipments.length > 0 && (
        <PoShipmentList token={token} text={text} shipments={state.shipments} lineName={lineName} fmtDay={fmtDay} fmtTime={fmtTime} quantity={quantity} open={open} today={state.today} />
      )}
      {!open ? (
        po.status !== 'draft' && <p className="rounded-md bg-gray-50 p-3 text-sm text-gray-600">{t('closed')}</p>
      ) : editing || anyLeft ? (
        <PoShipmentForm token={token} text={text} lines={lines} values={values} errors={state.errors ?? {}} editing={editing && { id: editing.id, seq: editing.seq }} india={india} quantity={quantity} />
      ) : (
        <p className="rounded-md bg-gray-50 p-3 text-sm text-gray-600">{t('allSent')}</p>
      )}
    </section>
  )
}
