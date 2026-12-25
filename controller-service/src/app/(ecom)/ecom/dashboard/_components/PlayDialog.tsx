'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { currencySymbol } from '@jeffi/i18n'
import { motion } from 'motion/react'
import { AlertTriangle, Check, Copy, Download, Loader2, Play, Plus, Trash2, Upload, X } from 'lucide-react'
import { toEditorTemplate, type Channel, type EditorTemplate } from '@/components/admin/messaging-templates/TemplateEditor'
import { AUTO_VARIABLES, curlFor, templateCallFields } from '@/components/admin/messaging-templates/template-call-fields'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { PhoneInput, isValidPhone } from '../../_ui/phone'
import PdfPreview from '@/components/ui/PdfPreview'
import { fmt } from './finance'
import { useIndiaStore, useStoreCurrency } from '@controller/components/ecom/StoreRegion'
import { RISE, rise } from './rise'
import { DOCUMENT_TYPES } from '../documents/columns'

// ▶ Play: one real send/render through POST /api/ecom/play on behalf of a chosen live API key.

interface Key { id: string; name: string; key_prefix: string; scopes: string[]; status: string }
interface Party { name: string; gstin?: string; tax_id?: string; address?: string; phone?: string; email?: string; state?: string }
type Item = { description: string; quantity: string; unit_price: string; gst_rate: string; discount_pct: string }
const ITEM_GRID = 'grid min-w-[30rem] grid-cols-[1fr_3.5rem_5.5rem_3.5rem_3.5rem_auto] items-center gap-2 sm:min-w-0'
// Abroad there is no GST rate to type.
const ITEM_GRID_ABROAD = 'grid min-w-[26rem] grid-cols-[1fr_3.5rem_5.5rem_3.5rem_auto] items-center gap-2 sm:min-w-0'
const NEW_ITEM: Item = { description: '', quantity: '1', unit_price: '', gst_rate: '18', discount_pct: '' }

// Message results the API names; others show as stored.
// i18n-keys: controller.ecom.messaging.status.*
const SEND_STATUSES = new Set(['sent', 'delivered', 'failed', 'skipped', 'queued'])

export type PlayTarget =
  | { kind: 'message'; channel: Channel; slug: string; name?: string; template?: EditorTemplate }
  | { kind: 'document'; design: string; name?: string }

const input = 'w-full rounded-lg border border-border-default bg-surface px-3 py-2 max-md:h-control text-sm text-foreground ecom-field'
const MSG = '/api/ecom/svc/messaging'

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block min-w-0">
      <span className="break-words text-xs font-medium text-foreground-secondary">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-0.5 block break-words text-[11px] text-foreground-muted">{hint}</span>}
    </label>
  )
}

const compact = (p: Party) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v?.trim()]).filter(([, v]) => v)) as unknown as Party

export function PlayButton({ onClick, className = '' }: { onClick: () => void; className?: string }) {
  const t = useTranslations('controller.ecom')
  return (
    <span role="button" tabIndex={0} title={t('play.title')} aria-label={t('play.title')}
      onClick={e => { e.stopPropagation(); onClick() }}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onClick() } }}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full p-1.5 text-foreground-muted transition-all duration-200 hover:scale-110 hover:bg-[var(--org-rose)] hover:text-[var(--org-burgundy)] motion-reduce:transform-none ${className}`}>
      <Play className="w-3.5 h-3.5" />
    </span>
  )
}

export default function PlayDialog({ target, prices, seller, onClose }: {
  target: PlayTarget
  prices: Record<string, number>
  seller?: Party | null
  onClose: () => void
}) {
  const t = useTranslations('controller.ecom')
  const tc = useTranslations('common')
  // A document renders in the store's currency; Jeffi's prices (fmt) stay in rupees.
  const sign = currencySymbol(useStoreCurrency())
  const india = useIndiaStore()
  const itemGrid = india ? ITEM_GRID : ITEM_GRID_ABROAD
  const scope = target.kind === 'message' ? 'messages:send' : 'documents:render'
  const [keys, setKeys] = useState<Key[] | null>(null)
  const [keyId, setKeyId] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ status: number; body: any } | null>(null)
  const [copied, setCopied] = useState(false)

  // message
  const [tpl, setTpl] = useState<EditorTemplate | null>(target.kind === 'message' ? target.template ?? null : null)
  const [missing, setMissing] = useState<string[] | null>(null)
  const [to, setTo] = useState('')
  const [uploading, setUploading] = useState(false)
  const [mediaNote, setMediaNote] = useState<{ text: string; error?: boolean } | null>(null)
  const [vars, setVars] = useState<Record<string, string>>({})
  const [mediaUrl, setMediaUrl] = useState('')
  const [buttonUrl, setButtonUrl] = useState('')

  // document
  const [type, setType] = useState('invoice')
  const [sell, setSell] = useState<Party>({ name: seller?.name ?? '', gstin: seller?.gstin ?? '', address: seller?.address ?? '', phone: seller?.phone ?? '', state: '' })
  const [buyer, setBuyer] = useState<Party>({ name: '', email: '' })
  const [items, setItems] = useState<Item[]>([NEW_ITEM])
  const [number, setNumber] = useState('')
  const [date, setDate] = useState('')
  const [disc, setDisc] = useState({ value: '', mode: 'percent', label: '' })
  const [shipping, setShipping] = useState('')
  const [paid, setPaid] = useState('')
  const [roundOff, setRoundOff] = useState(false)

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])

  useEffect(() => {
    fetch('/api/ecom/api-keys').then(r => r.json()).then(d => {
      const live = (d.keys ?? []).filter((k: Key) => k.status === 'active' && k.scopes?.includes(scope))
      setKeys(live)
      if (live[0]) setKeyId(live[0].id)
    }).catch(() => setKeys([]))
  }, [scope])

  useEffect(() => {
    if (target.kind !== 'message') return
    const { channel, slug } = target
    if (!target.template) {
      fetch(`${MSG}/v2/templates/${channel}/${encodeURIComponent(slug)}`).then(r => (r.ok ? r.json() : null)).then(d => d && setTpl(toEditorTemplate(d))).catch(() => {})
    }
    // Variables the template needs that the API doesn't fill itself (store details etc.).
    fetch(`${MSG}/v2/templates/preview`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel, slug, variables: {} }) })
      .then(r => (r.ok ? r.json() : null)).then(d => setMissing(d?.missing ?? [])).catch(() => setMissing([]))
  }, [target])

  const fields = useMemo(() => (tpl ? templateCallFields(tpl) : null), [tpl])
  const varNames = useMemo(() => {
    if (target.kind !== 'message') return []
    if (target.channel === 'whatsapp') return Object.keys(fields?.variables ?? {})
    const fromTpl = Object.keys(fields?.variables ?? {})
    return [...new Set([...(missing ?? []), ...fromTpl])].filter(k => !AUTO_VARIABLES.has(k) && !/^\d+$/.test(k))
  }, [target, fields, missing])

  const request = useMemo((): Record<string, unknown> => {
    if (target.kind === 'message') {
      const v = Object.fromEntries(varNames.map(k => [k, vars[k] ?? '']))
      return {
        channel: target.channel, template: target.slug, to: to.trim(),
        ...(varNames.length ? { variables: v } : {}),
        ...(fields?.mediaSlot && mediaUrl.trim() ? { media_url: mediaUrl.trim() } : {}),
        ...(fields?.buttonSlot && buttonUrl.trim() ? { button_url: buttonUrl.trim() } : {}),
      }
    }
    return {
      template: target.design,
      ...(number.trim() ? { number: number.trim() } : {}),
      ...(date ? { date } : {}),
      seller: compact(sell),
      buyer: compact(buyer),
      items: items.map(i => ({
        description: i.description.trim(), quantity: Number(i.quantity), unit_price: Number(i.unit_price), ...(india ? { gst_rate: Number(i.gst_rate) } : {}),
        ...(Number(i.discount_pct) > 0 ? { discount_pct: Number(i.discount_pct) } : {}),
      })),
      ...(Number(disc.value) > 0 ? { discount: { [disc.mode === 'percent' ? 'percent' : 'amount']: Number(disc.value), ...(disc.label.trim() ? { label: disc.label.trim() } : {}) } } : {}),
      ...(Number(shipping) > 0 ? { charges: [{ label: 'Shipping', amount: Number(shipping) }] } : {}),
      ...(roundOff ? { round_off: true } : {}),
      ...(Number(paid) > 0 ? { amount_paid: Number(paid) } : {}),
    }
  }, [target, varNames, vars, to, fields, mediaUrl, buttonUrl, number, date, sell, buyer, items, disc, shipping, roundOff, paid, india])

  const curl = target.kind === 'message' ? curlFor('/v1/messages', request) : curlFor(`/v1/documents/${type}`, request, false)
  // Hosts the file on the CDN (converted to a WhatsApp-safe format) and fills media_url with it.
  async function uploadMedia(file: File) {
    if (file.size > 6 * 1024 * 1024) { setMediaNote({ text: t('play.tooBig'), error: true }); return }
    setUploading(true); setMediaNote(null)
    try {
      const data = btoa(Array.from(new Uint8Array(await file.arrayBuffer()), b => String.fromCharCode(b)).join(''))
      const r = await fetch(`${MSG}/media`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data, content_type: file.type }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !d.url) throw new Error(d.message || d.error || t('play.uploadFailed'))
      setMediaUrl(d.url)
      setMediaNote({ text: d.charged_inr ? t('play.hostedCharged', { amount: fmt(d.charged_inr) }) : t('play.hosted') })
    } catch (e: any) { setMediaNote({ text: e.message, error: true }) } finally { setUploading(false) }
  }
  const price = target.kind === 'message' ? prices[target.channel] : prices[type]

  async function run() {
    setBusy(true)
    setResult(null)
    try {
      const body = target.kind === 'message' ? { apiKeyId: keyId, kind: 'message', ...request } : { apiKeyId: keyId, kind: 'document', type, ...request }
      const r = await fetch('/api/ecom/play', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      setResult({ status: r.status, body: await r.json().catch(() => ({})) })
    } catch {
      setResult({ status: 0, body: { error: t('play.networkError') } })
    } finally { setBusy(false) }
  }

  // Whole sentences per kind, with and without the price.
  const strong = (chunks: React.ReactNode) => <strong>{chunks}</strong>
  const billed = target.kind === 'message'
    ? price == null ? t('play.billedMessage') : t.rich('play.billedMessagePrice', { price: fmt(price), strong })
    : price == null ? t('play.billedDocument') : t.rich('play.billedDocumentPrice', { price: fmt(price), strong })
  const sendStatus: string = result?.body?.status ?? 'queued'

  const setItem = (i: number, patch: Partial<Item>) => setItems(list => list.map((it, n) => (n === i ? { ...it, ...patch } : it)))
  const ok = result && result.status >= 200 && result.status < 300
  const err = result && !ok ? (result.body?.message || result.body?.error?.message || result.body?.error || t('play.requestFailed', { status: result.status })) : null
  const ready = !!keyId && (target.kind === 'message' ? (target.channel === 'email' ? !!to.trim() : isValidPhone(to)) && missing !== null : !!sell.name?.trim() && !!buyer.name?.trim() && items.every(i => i.description.trim() && Number(i.quantity) > 0 && i.unit_price !== ''))

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-8" role="dialog" aria-modal="true" aria-label={t('play.title')}>
      <motion.div className="fixed inset-0" style={{ background: 'rgb(36 20 24 / 0.45)' }} onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }} />
      <div className="relative w-full min-w-0 max-w-2xl rounded-2xl border border-border-default bg-surface-elevated p-6 max-md:p-4 shadow-2xl animate-toast-in motion-reduce:animate-none">
        <span aria-hidden className="ecom-zari absolute inset-x-6 -top-px block" />
        <button type="button" onClick={onClose} aria-label={tc('actions.close')} className="absolute end-4 top-4 rounded-full p-2 max-sm:p-3.5 ecom-hover"><X className="w-4 h-4" /></button>
        <h2 className="pe-12 text-xs font-semibold uppercase tracking-widest text-foreground-muted">{t('play.title')}</h2>
        <p className="mt-1 pe-12 text-lg font-semibold [overflow-wrap:anywhere]">
          {target.kind === 'message' ? <>{target.name || target.slug} <span className="text-sm font-normal text-foreground-muted capitalize">· {target.channel === 'email' ? t('messaging.email') : target.channel}</span></> : <>{target.name || target.design} <span className="text-sm font-normal text-foreground-muted">· {t('play.design')}</span></>}
        </p>

        <div className="mt-5 space-y-4">
          <Field label={t('play.apiKey')}>
            {keys === null ? <div className="h-control rounded-lg ecom-shimmer" />
              : keys.length === 0 ? <p className="text-sm text-foreground-secondary">{t.rich('play.noKey', {
                scope,
                code: chunks => <code>{chunks}</code>,
                link: chunks => <Link href="/dashboard/api-keys" className="font-semibold ecom-accent-text underline">{chunks}</Link>,
              })}</p>
              : <AdminSelect value={keyId} onChange={setKeyId} options={keys.map(k => ({ value: k.id, label: k.name, hint: `${k.key_prefix}…` }))} />}
          </Field>

          {target.kind === 'message' ? (
            <>
              <Field label={target.channel === 'email' ? t('play.recipientEmail') : t('play.recipientPhone')} >
                {target.channel === 'email'
                  ? <input className={input} type="email" value={to} onChange={e => setTo(e.target.value)} placeholder="you@example.com" />
                  : <PhoneInput value={to} onChange={setTo} inputClassName={`${input} min-w-0 flex-1`} />}
              </Field>
              {missing === null && <div className="h-control rounded-lg ecom-shimmer" />}
              {varNames.length > 0 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {varNames.map(k => (
                    <Field key={k} label={/^\d+$/.test(k) ? `{{${k}}}` : k}>
                      <input className={input} value={vars[k] ?? ''} placeholder={fields?.variables?.[k] ?? ''} onChange={e => setVars(v => ({ ...v, [k]: e.target.value }))} />
                    </Field>
                  ))}
                </div>
              )}
              {fields?.mediaSlot && (
                <Field label={t('play.media')}
                  hint={prices.media != null ? t('play.mediaHint', { price: fmt(prices.media) }) : t('play.mediaHintSmallFee')}>
                  <div className="flex gap-2">
                    <input className={`${input} min-w-0 flex-1`} value={mediaUrl} onChange={e => { setMediaUrl(e.target.value); setMediaNote(null) }} placeholder={t('play.mediaPlaceholder')} />
                    <label className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-border-default px-3 text-xs font-semibold text-foreground ecom-hover ${uploading ? 'pointer-events-none opacity-50' : ''}`}>
                      {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />} {uploading ? t('play.uploading') : t('play.upload')}
                      <input type="file" hidden accept="image/*,video/mp4,application/pdf" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) uploadMedia(f) }} />
                    </label>
                  </div>
                  {mediaNote && <span className={`mt-1 block text-[11px] [overflow-wrap:anywhere] ${mediaNote.error ? 'text-[var(--org-burgundy-deep)]' : 'text-foreground-muted'}`}>{mediaNote.text}</span>}
                </Field>
              )}
              {fields?.buttonSlot && <Field label={t('play.buttonLink')}><input className={input} value={buttonUrl} onChange={e => setButtonUrl(e.target.value)} placeholder="https://…" /></Field>}
            </>
          ) : (
            <>
              <Field label={t('play.documentType')}>
                <AdminSelect value={type} onChange={setType} options={DOCUMENT_TYPES.map(k => ({ value: k, label: t(`documents.types.${k}`) }))} />
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label={t('play.sellerName')}><input className={input} value={sell.name} onChange={e => setSell({ ...sell, name: e.target.value })} /></Field>
                {india
                  ? <Field label={t('play.sellerGstin')}><input className={input} value={sell.gstin ?? ''} onChange={e => setSell({ ...sell, gstin: e.target.value })} /></Field>
                  : <Field label={t('play.sellerTaxId')}><input className={input} value={sell.tax_id ?? ''} onChange={e => setSell({ ...sell, tax_id: e.target.value })} /></Field>}
                <Field label={t('play.sellerAddress')}><input className={input} value={sell.address ?? ''} onChange={e => setSell({ ...sell, address: e.target.value })} /></Field>
                <Field label={t('play.sellerState')}><input className={input} value={sell.state ?? ''} onChange={e => setSell({ ...sell, state: e.target.value })} /></Field>
                <Field label={t('play.buyerName')}><input className={input} value={buyer.name} onChange={e => setBuyer({ ...buyer, name: e.target.value })} /></Field>
                <Field label={t('play.buyerEmail')}><input className={input} type="email" value={buyer.email ?? ''} onChange={e => setBuyer({ ...buyer, email: e.target.value })} /></Field>
              </div>
              <div className="overflow-x-auto sm:overflow-visible">
                <div className={`${itemGrid} mb-1 text-xs font-medium text-foreground-secondary`}><span>{t('play.items')}</span><span>{t('play.qty')}</span><span>{t('play.price')}</span>{india && <span>{t('play.gstPct')}</span>}<span>{t('play.discPct')}</span><span /></div>
                <div className="space-y-2">
                  {items.map((it, i) => (
                    <div key={i} className={itemGrid}>
                      <input className={input} aria-label={t('play.description')} placeholder={t('play.description')} value={it.description} onChange={e => setItem(i, { description: e.target.value })} />
                      <input className={input} aria-label={t('play.quantity')} type="number" min="1" value={it.quantity} onChange={e => setItem(i, { quantity: e.target.value })} />
                      <input className={input} aria-label={t('play.unitPrice')} type="number" min="0" placeholder={t('play.price')} value={it.unit_price} onChange={e => setItem(i, { unit_price: e.target.value })} />
                      {india && <input className={input} aria-label={t('play.gstPct')} type="number" min="0" max="28" value={it.gst_rate} onChange={e => setItem(i, { gst_rate: e.target.value })} />}
                      <input className={input} aria-label={t('play.discountPct')} type="number" min="0" max="100" placeholder="0" value={it.discount_pct} onChange={e => setItem(i, { discount_pct: e.target.value })} />
                      <button type="button" aria-label={t('play.removeItem')} disabled={items.length === 1} onClick={() => setItems(list => list.filter((_, n) => n !== i))} className="rounded-full p-1.5 text-foreground-muted hover:bg-surface-secondary disabled:opacity-30"><Trash2 className="w-4 h-4" /></button>
                    </div>
                  ))}
                </div>
                <button type="button" onClick={() => setItems(list => [...list, NEW_ITEM])} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-foreground-secondary hover:text-foreground"><Plus className="w-3.5 h-3.5" /> {t('play.addItem')}</button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label={t('play.totalDiscount')} hint={india ? t('play.totalDiscountHint') : t('play.totalDiscountHintAbroad')}>
                  <div className="flex gap-2">
                    <input className={`${input} min-w-0 flex-1`} type="number" min="0" placeholder="0" value={disc.value} onChange={e => setDisc({ ...disc, value: e.target.value })} />
                    <AdminSelect className="w-24 shrink-0 [&>div]:h-full [&>div>button]:h-full" value={disc.mode} onChange={v => setDisc({ ...disc, mode: v })} options={[{ value: 'percent', label: '%' }, { value: 'amount', label: sign }]} />
                  </div>
                </Field>
                <Field label={t('play.discountLabel')} hint={t('play.discountLabelHint')}><input className={input} placeholder={t('play.discountExample')} value={disc.label} onChange={e => setDisc({ ...disc, label: e.target.value })} /></Field>
                <Field label={t('play.shipping')}><input className={input} type="number" min="0" placeholder={`${sign}0`} value={shipping} onChange={e => setShipping(e.target.value)} /></Field>
                <Field label={t('play.amountPaid')} hint={t('play.amountPaidHint')}><input className={input} type="number" min="0" placeholder={`${sign}0`} value={paid} onChange={e => setPaid(e.target.value)} /></Field>
              </div>
              <label className="flex items-center gap-2 text-sm text-foreground-secondary">
                <input type="checkbox" className="accent-accent-600" checked={roundOff} onChange={e => setRoundOff(e.target.checked)} /> {india ? t('play.roundOff') : t('play.roundOffAbroad')}
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label={t('play.number')} hint={t('play.numberHint')}><input className={input} value={number} onChange={e => setNumber(e.target.value)} /></Field>
                <Field label={t('play.date')}><DatePicker className="w-full" value={date} onChange={setDate} clearable placeholder={t('play.today')} triggerClassName={input} /></Field>
              </div>
            </>
          )}

          <details className="rounded-lg border border-border-default bg-surface">
            <summary className="cursor-pointer select-none px-4 py-2 text-xs font-semibold text-foreground-secondary">{t('play.curl')}</summary>
            <div className="relative px-4 pb-4">
              <pre dir="ltr" className="overflow-x-auto rounded-md org-band p-3 pe-10 rtl:ps-10 text-[11.5px] leading-relaxed"><code>{curl}</code></pre>
              <button type="button" aria-label={t('play.copyCurl')} onClick={() => navigator.clipboard?.writeText(curl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })}
                className="absolute end-6 top-2 rounded-md bg-white/10 p-1.5 text-[var(--org-band-text)] transition-colors hover:bg-white/20">
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </details>

          <p className="flex items-start gap-2 rounded-xl org-gold-soft px-4 py-3 text-sm">
            <AlertTriangle className="mt-0.5 w-4 h-4 shrink-0" />
            <span className="min-w-0">{billed}</span>
          </p>

          {err && <p className={`rounded-xl org-rose px-4 py-3 text-sm text-[var(--org-burgundy-deep)] [overflow-wrap:anywhere] ${RISE}`} style={rise()}>{String(err)}</p>}
          {ok && target.kind === 'message' && (
            <div className={`rounded-xl org-sage px-4 py-3 text-sm ${RISE}`} style={rise()}>
              <div className="font-semibold capitalize">{SEND_STATUSES.has(sendStatus) ? t(`messaging.status.${sendStatus}`) : sendStatus}</div>
              <div className="mt-0.5 font-mono text-xs break-all">{result.body.id}</div>
              {result.body.error && <div className="mt-1 text-[var(--org-burgundy-deep)] [overflow-wrap:anywhere]">{result.body.error}</div>}
            </div>
          )}
          {ok && target.kind === 'document' && result.body.pdf_url && (
            <div className={`space-y-2 ${RISE}`} style={rise()}>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{result.body.number ?? t('play.rendered')}</span>
                <a href={result.body.pdf_url} target="_blank" rel="noreferrer" download className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold ecom-accent-text"><Download className="w-3.5 h-3.5" /> {t('play.openPdf')}</a>
              </div>
              <div className="max-h-[60vh] overflow-y-auto rounded-xl border border-border-default org-sand p-3"><PdfPreview url={result.body.pdf_url} /></div>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" onClick={onClose} className="rounded-full px-4 py-2 max-md:min-h-control max-sm:min-h-11 text-sm font-semibold text-foreground-secondary hover:text-foreground">{tc('actions.close')}</button>
            <button type="button" disabled={!ready || busy} onClick={run} className="ecom-sheen inline-flex items-center gap-1.5 rounded-full ecom-accent-bg px-5 py-2 max-md:min-h-control max-sm:min-h-11 text-sm font-semibold text-white disabled:opacity-40">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />} {t('play.run')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
