'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import DatePicker from '@/components/ui/DatePicker'
import Select from '@/components/ui/Select'
import { computeInvoice, isGstin, stateOfGstin, STATES } from './_lib/invoice'
import { amountInWords, inr, parseNum } from './_lib/money'
import { Field, Group, Panel, Row, inputCls, primaryBtn, quietBtn } from './ToolUi'

interface Party { name: string; address: string; gstin: string; state: string }
interface Item { id: number; desc: string; hsn: string; qty: string; rate: string; gst: string }

const STORE_KEY = 'jeffi-tools-invoice-seller'
const BLANK: Party = { name: '', address: '', gstin: '', state: '' }
const newItem = (id: number): Item => ({ id, desc: '', hsn: '', qty: '1', rate: '', gst: '18' })

const PRINT_CSS = '@media print{body *{visibility:hidden}#print-area,#print-area *{visibility:visible}#print-area{position:absolute;left:0;top:0;width:100%;border:0!important;box-shadow:none!important}@page{margin:12mm}}'

export default function InvoiceGenerator() {
  const t = useTranslations('controller.ecom')
  const [seller, setSeller] = useState<Party>(BLANK)
  const [buyer, setBuyer] = useState<Party>(BLANK)
  const [number, setNumber] = useState('')
  const [date, setDate] = useState('')
  const [items, setItems] = useState<Item[]>([newItem(1)])
  const [loaded, setLoaded] = useState(false)

  // Seller details live in this browser only; the date waits for the client so the server HTML matches.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE_KEY)
      if (raw) setSeller({ ...BLANK, ...JSON.parse(raw) })
    } catch {}
    setDate(new Date().toLocaleDateString('en-CA'))
    setLoaded(true)
  }, [])
  useEffect(() => {
    if (!loaded) return
    try { localStorage.setItem(STORE_KEY, JSON.stringify(seller)) } catch {}
  }, [seller, loaded])

  const interstate = !!seller.state && !!buyer.state && seller.state !== buyer.state
  const sameKnown = !!seller.state && !!buyer.state
  const totals = computeInvoice(items.map(i => ({ desc: i.desc, hsn: i.hsn, qty: parseNum(i.qty), rate: parseNum(i.rate), gst: parseNum(i.gst) || 0 })), interstate)
  const stateName = (code: string) => STATES.find(s => s.code === code)?.name ?? ''

  const party = (who: 'seller' | 'buyer', value: Party, set: (p: Party) => void) => {
    const gstinError = value.gstin.trim() && !isGstin(value.gstin) ? t('tools.invoice.invalidGstin') : null
    const patch = (p: Partial<Party>) => set({ ...value, ...p })
    return (
      <Group legend={who === 'seller' ? t('tools.invoice.seller') : t('tools.invoice.buyer')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('tools.invoice.nameLabel')}>
            {p => <input {...p} className={inputCls} autoComplete="off" value={value.name} onChange={e => patch({ name: e.target.value })} />}
          </Field>
          <Field label={t('tools.invoice.gstin')} hint={t('tools.invoice.gstinHint')} error={gstinError}>
            {p => (
              <input
                {...p} className={inputCls} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={15} placeholder="22AAAAA0000A1Z5" value={value.gstin}
                onChange={e => { const g = e.target.value.toUpperCase(); patch({ gstin: g, ...(!value.state && stateOfGstin(g) ? { state: stateOfGstin(g) } : {}) }) }}
              />
            )}
          </Field>
          <Field className="sm:col-span-2" label={t('tools.invoice.address')}>
            {p => <textarea {...p} className={inputCls} rows={2} value={value.address} onChange={e => patch({ address: e.target.value })} />}
          </Field>
          <Field label={t('tools.invoice.state')}>
            {p => (
              <Select
                {...p}
                className="w-full"
                triggerClassName={`${inputCls} flex items-center justify-between text-start`}
                value={value.state}
                onChange={state => patch({ state })}
                options={[{ value: '', label: t('tools.invoice.chooseState') }, ...STATES.map(s => ({ value: s.code, label: `${s.name} (${s.code})` }))]}
                searchable
              />
            )}
          </Field>
        </div>
      </Group>
    )
  }

  const setItem = (id: number, patch: Partial<Item>) => setItems(list => list.map(i => (i.id === id ? { ...i, ...patch } : i)))
  const hasLines = totals.total > 0

  return (
    <div className="space-y-6">
      <style>{PRINT_CSS}</style>
      <Panel className="space-y-8">
        {party('seller', seller, setSeller)}
        <p className="-mt-5 text-xs text-foreground-muted">{t('tools.invoice.savedNote')}</p>
        {party('buyer', buyer, setBuyer)}
        <Group legend={t('tools.invoice.details')}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('tools.invoice.number')}>
              {p => <input {...p} className={inputCls} autoComplete="off" placeholder="INV-001" value={number} onChange={e => setNumber(e.target.value)} />}
            </Field>
            <Field label={t('tools.invoice.date')}>
              {p => <DatePicker {...p} className="w-full" triggerClassName={`${inputCls} max-md:h-control max-md:py-0 max-md:text-[16px] md:text-base`} value={date} onChange={setDate} clearable />}
            </Field>
          </div>
        </Group>
        <Group legend={t('tools.invoice.items')}>
          <ul className="space-y-4">
            {items.map((it, idx) => {
              const n = idx + 1
              return (
                <li key={it.id} data-list-card="" className="rounded-2xl border border-border-default p-4">
                  <div className="grid gap-3 sm:grid-cols-6">
                    <Field className="sm:col-span-3" label={`${t('tools.invoice.desc')} ${n}`}>
                      {p => <input {...p} className={inputCls} autoComplete="off" value={it.desc} onChange={e => setItem(it.id, { desc: e.target.value })} />}
                    </Field>
                    <Field className="sm:col-span-3" label={`${t('tools.invoice.hsn')} ${n}`}>
                      {p => <input {...p} className={inputCls} autoComplete="off" inputMode="numeric" value={it.hsn} onChange={e => setItem(it.id, { hsn: e.target.value })} />}
                    </Field>
                    <Field className="sm:col-span-2" label={`${t('tools.invoice.qty')} ${n}`}>
                      {p => <input {...p} className={inputCls} inputMode="decimal" value={it.qty} onChange={e => setItem(it.id, { qty: e.target.value })} />}
                    </Field>
                    <Field className="sm:col-span-2" label={`${t('tools.invoice.rate')} ${n}`}>
                      {p => <input {...p} className={inputCls} inputMode="decimal" placeholder="500" value={it.rate} onChange={e => setItem(it.id, { rate: e.target.value })} />}
                    </Field>
                    <Field className="sm:col-span-2" label={`${t('tools.invoice.gstPct')} ${n}`}>
                      {p => <input {...p} className={inputCls} inputMode="decimal" value={it.gst} onChange={e => setItem(it.id, { gst: e.target.value })} />}
                    </Field>
                  </div>
                  {items.length > 1 && (
                    <button type="button" onClick={() => setItems(l => l.filter(x => x.id !== it.id))} className="ecom-focus mt-2 min-h-11 max-md:min-h-control rounded-full px-3 text-sm font-semibold org-burgundy-text hover:underline">
                      {t('tools.invoice.remove')} {n}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
          <button type="button" onClick={() => setItems(l => [...l, newItem(Math.max(0, ...l.map(x => x.id)) + 1)])} className={`${quietBtn} mt-4`}>{t('tools.invoice.add')}</button>
        </Group>
        <p aria-live="polite" className="text-sm text-foreground-secondary">
          {sameKnown ? (interstate ? t('tools.invoice.taxIgst') : t('tools.invoice.taxCgst')) : t('tools.invoice.taxUnknown')}
        </p>
      </Panel>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={!hasLines} onClick={() => window.print()} className={primaryBtn}>{t('tools.invoice.print')}</button>
        <button
          type="button"
          onClick={() => { try { localStorage.removeItem(STORE_KEY) } catch {} setSeller(BLANK) }}
          className={quietBtn}
        >
          {t('tools.invoice.clearSaved')}
        </button>
      </div>

      <section id="print-area" aria-label={t('tools.invoice.preview')} className="min-w-0 rounded-3xl border border-border-default bg-white p-5 text-black sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h2 className="font-display text-2xl font-black">{t('tools.invoice.heading')}</h2>
          <div className="text-end text-sm">
            <div>{t('tools.invoice.number')}: {number || '-'}</div>
            <div>{t('tools.invoice.date')}: {date || '-'}</div>
          </div>
        </div>
        <div className="mt-5 grid gap-5 text-sm sm:grid-cols-2">
          {([['tools.invoice.from', seller], ['tools.invoice.billTo', buyer]] as const).map(([k, p]) => (
            <div key={k} className="min-w-0 break-words">
              <div className="text-xs font-bold uppercase tracking-widest text-gray-500">{t(k)}</div>
              <div className="mt-1 font-semibold">{p.name || '-'}</div>
              <div className="whitespace-pre-line">{p.address}</div>
              {p.gstin && <div>GSTIN: {p.gstin}</div>}
              {p.state && <div>{stateName(p.state)} ({p.state})</div>}
            </div>
          ))}
        </div>
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[34rem] text-sm">
            <thead>
              <tr className="border-b border-gray-300 text-start">
                <th scope="col" className="py-2 pe-2">{t('tools.invoice.desc')}</th>
                <th scope="col" className="py-2 pe-2">{t('tools.invoice.hsn')}</th>
                <th scope="col" className="py-2 pe-2 text-end">{t('tools.invoice.qty')}</th>
                <th scope="col" className="py-2 pe-2 text-end">{t('tools.invoice.rate')}</th>
                <th scope="col" className="py-2 pe-2 text-end">{t('tools.invoice.gstPct')}</th>
                <th scope="col" className="py-2 text-end">{t('tools.invoice.amount')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, i) => (
                <tr key={it.id} className="border-b border-gray-200 align-top">
                  <td className="py-2 pe-2 break-words">{it.desc || '-'}</td>
                  <td className="py-2 pe-2">{it.hsn}</td>
                  <td className="py-2 pe-2 text-end tabular-nums">{it.qty}</td>
                  <td className="py-2 pe-2 text-end tabular-nums">{inr(parseNum(it.rate) || 0)}</td>
                  <td className="py-2 pe-2 text-end tabular-nums">{parseNum(it.gst) || 0}%</td>
                  <td className="py-2 text-end tabular-nums">{inr(totals.lines[i].taxable)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="ms-auto mt-4 max-w-xs">
          <Row label={t('tools.invoice.taxable')} value={inr(totals.taxable)} />
          {interstate ? (
            <Row label="IGST" value={inr(totals.igst)} />
          ) : (
            <>
              <Row label="CGST" value={inr(totals.cgst)} />
              <Row label="SGST" value={inr(totals.sgst)} />
            </>
          )}
          <Row strong label={t('tools.invoice.grandTotal')} value={inr(totals.total)} />
        </dl>
        {hasLines && <p className="mt-4 text-sm"><strong>{t('tools.invoice.inWords')}:</strong> {amountInWords(totals.total)}</p>}
      </section>
    </div>
  )
}
