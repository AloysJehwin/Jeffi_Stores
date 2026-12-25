'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChoiceChips } from '../_ui'
import { isUpiId, normalizeWebLink, upiLink } from './_lib/upi'
import { parseNum } from './_lib/money'
import { Field, Panel, inputCls, primaryBtn, quietBtn } from './ToolUi'

type Mode = 'upi' | 'link'

const PRINT_CSS = '@media print{body *{visibility:hidden}#print-area,#print-area *{visibility:visible}#print-area{position:absolute;left:0;top:0;width:100%}@page{margin:12mm}}'

export default function QrMaker() {
  const t = useTranslations('controller.ecom')
  const [mode, setMode] = useState<Mode>('upi')
  const [upi, setUpi] = useState('')
  const [payee, setPayee] = useState('')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [web, setWeb] = useState('')
  const [image, setImage] = useState<string | null>(null)

  const amt = parseNum(amount)
  const upiError = upi.trim() && !isUpiId(upi) ? t('tools.qr.invalidUpi') : null
  const amountError = amount.trim() && !(Number.isFinite(amt) && amt > 0) ? t('tools.qr.invalidAmount') : null
  const webLink = normalizeWebLink(web)
  const webError = web.trim() && !webLink ? t('tools.qr.invalidLink') : null
  const payload =
    mode === 'upi'
      ? isUpiId(upi) && payee.trim() && !amountError ? upiLink({ pa: upi, pn: payee, am: amount.trim() ? amt : null, tn: note }) : null
      : webLink

  useEffect(() => {
    let live = true
    setImage(null)
    if (!payload) return
    import('qrcode')
      .then(q => q.default.toDataURL(payload, { width: 640, margin: 2, errorCorrectionLevel: 'M' }))
      .then(url => { if (live) setImage(url) })
      .catch(() => {})
    return () => { live = false }
  }, [payload])

  const name = mode === 'upi' ? payee.trim() : web.trim().replace(/^https?:\/\//i, '')

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <style>{PRINT_CSS}</style>
      <Panel className="space-y-4">
        <ChoiceChips
          size="md"
          ariaLabel={t('tools.qr.modeLabel')}
          value={mode}
          onChange={v => setMode(v)}
          options={[{ value: 'upi', label: t('tools.qr.modeUpi') }, { value: 'link', label: t('tools.qr.modeLink') }]}
        />
        {mode === 'upi' ? (
          <>
            <Field label={t('tools.qr.upiId')} hint={t('tools.qr.upiHint')} error={upiError}>
              {p => <input {...p} className={inputCls} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="shop@okbank" value={upi} onChange={e => setUpi(e.target.value)} />}
            </Field>
            <Field label={t('tools.qr.payee')}>
              {p => <input {...p} className={inputCls} autoComplete="off" value={payee} onChange={e => setPayee(e.target.value)} />}
            </Field>
            <Field label={t('tools.qr.amount')} hint={t('tools.qr.amountHint')} error={amountError}>
              {p => <input {...p} className={inputCls} inputMode="decimal" autoComplete="off" placeholder="499" value={amount} onChange={e => setAmount(e.target.value)} />}
            </Field>
            <Field label={t('tools.qr.note')}>
              {p => <input {...p} className={inputCls} autoComplete="off" maxLength={50} value={note} onChange={e => setNote(e.target.value)} />}
            </Field>
          </>
        ) : (
          <Field label={t('tools.qr.link')} hint={t('tools.qr.linkHint')} error={webError}>
            {p => <input {...p} className={inputCls} type="url" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="https://yourstore.example" value={web} onChange={e => setWeb(e.target.value)} />}
          </Field>
        )}
      </Panel>

      <Panel>
        <div aria-live="polite" className="sr-only">{image ? t('tools.qr.ready') : ''}</div>
        {payload ? (
          <div id="print-area" className="mx-auto max-w-xs rounded-3xl border-2 border-dashed border-border-default p-6 max-md:p-4 text-center text-black bg-white">
            <div className="font-display text-xl font-black">{mode === 'upi' ? t('tools.qr.cardPay') : t('tools.qr.cardVisit')}</div>
            {/* The QR is a data: URL generated in the browser */}
            {image ? <img src={image} alt={t('tools.qr.alt')} width={240} height={240} className="mx-auto mt-3 h-60 w-60" /> : <div className="mx-auto mt-3 h-60 w-60" />}
            {name && <div className="mt-3 break-words font-semibold">{name}</div>}
            {mode === 'upi' && <div className="break-all text-sm">{upi.trim()}</div>}
            {mode === 'upi' && amt > 0 && <div className="mt-1 text-sm">{t('tools.qr.cardAmount', { amount: amt.toFixed(2) })}</div>}
            {mode === 'upi' && <div className="mt-2 text-xs text-gray-600">{t('tools.qr.cardApps')}</div>}
          </div>
        ) : (
          <p className="text-sm text-foreground-muted">{t('tools.qr.empty')}</p>
        )}
        <div className="mt-5 flex flex-wrap gap-3">
          <a
            href={image ?? undefined}
            download={mode === 'upi' ? 'upi-payment-qr.png' : 'link-qr.png'}
            aria-disabled={!image}
            onClick={e => { if (!image) e.preventDefault() }}
            className={`${primaryBtn} ${image ? '' : 'pointer-events-none opacity-40'}`}
          >
            {t('tools.qr.download')}
          </a>
          <button type="button" disabled={!image} onClick={() => window.print()} className={quietBtn}>{t('tools.qr.print')}</button>
        </div>
      </Panel>
    </div>
  )
}
