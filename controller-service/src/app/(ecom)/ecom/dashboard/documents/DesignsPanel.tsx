'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ImagePlus, Loader2, Terminal, Trash2 } from 'lucide-react'
import { Card } from '../_components/Card'
import PdfPreview from '@/components/ui/PdfPreview'
import { useToast } from '@/contexts/ToastContext'
import PlayDialog, { PlayButton } from '../_components/PlayDialog'
import type { Seller } from './BulkDocuments'
import { ChoiceCards, Segmented, fieldCls, focusRing } from '../../_ui'
import { disabledBtn, primaryBtn } from '../../onboard/ui'
import { DOCUMENT_TYPES } from './columns'
import CopyButton from '../api-keys/CopyButton'
import { useIndiaStore } from '@controller/components/ecom/StoreRegion'

interface Design { key: string; name: string; description: string; accent: string; font: string; thumbnail_url: string }
interface Settings { design: string | null; accent: string | null; font: string | null; has_logo: boolean }

const API = '/api/ecom/svc/documents'
const SWATCHES = ['#4f46e5', '#0f766e', '#1e3a5f', '#b91c1c', '#c2410c', '#a16207', '#15803d', '#7c3aed', '#db2777', '#111827']
const HEX = /^#[0-9a-fA-F]{6}$/

// Web-font names first; the generic family keeps each card legible when the face isn't installed.
const FONT_STACK: Record<string, string> = {
  modern: 'Inter, ui-sans-serif, system-ui, sans-serif',
  geometric: '"DM Sans", Inter, ui-sans-serif, system-ui, sans-serif',
  classic: 'Lora, Georgia, "Times New Roman", serif',
  editorial: '"Playfair Display", Playfair, Georgia, serif',
  technical: '"IBM Plex Sans", "Plex Sans", ui-sans-serif, system-ui, sans-serif',
  system: '"Noto Sans", ui-sans-serif, system-ui, sans-serif',
}

// i18n-keys: controller.ecom.documents.types.*
export default function DesignsPanel({ seller, prices }: { seller: Seller | null; prices: Record<string, number> }) {
  const t = useTranslations('controller.ecom')
  const { showToast } = useToast()
  const india = useIndiaStore()
  const [play, setPlay] = useState<{ kind: 'document'; design: string; name: string } | null>(null)
  const [designs, setDesigns] = useState<Design[] | null>(null)
  const [fonts, setFonts] = useState<Array<{ key: string; label: string }>>([])
  const [saved, setSaved] = useState<Settings | null>(null)
  const [design, setDesign] = useState('aurora')
  const [accent, setAccent] = useState<string | null>(null)
  const [hex, setHex] = useState('')
  const [font, setFont] = useState<string | null>(null)
  const [type, setType] = useState('invoice')
  const [logoV, setLogoV] = useState(0)
  const [busy, setBusy] = useState<'save' | 'logo' | null>(null)
  const file = useRef<HTMLInputElement>(null)

  useEffect(() => {
    Promise.all([fetch(`${API}/designs`).then(r => r.json()), fetch(`${API}/settings`).then(r => r.json())]).then(([d, s]) => {
      setDesigns(d.designs ?? [])
      setFonts(d.fonts ?? [])
      setSaved(s)
      setDesign(s.design ?? d.default ?? 'aurora')
      setAccent(s.accent)
      setFont(s.font)
    }).catch(() => setDesigns([]))
  }, [])

  const current = designs?.find(d => d.key === design)
  const shownAccent = accent ?? current?.accent ?? '#4f46e5'
  const dirty = !!saved && (design !== (saved.design ?? 'aurora') || accent !== saved.accent || font !== saved.font)

  // Debounced so dragging the colour picker doesn't fire a render per pixel.
  const [previewUrl, setPreviewUrl] = useState('')
  useEffect(() => {
    const q = new URLSearchParams()
    if (accent) q.set('accent', accent)
    if (font) q.set('font', font)
    q.set('v', String(logoV))
    const timer = setTimeout(() => setPreviewUrl(`${API}/designs/${design}/preview/${type}?${q}`), 250)
    return () => clearTimeout(timer)
  }, [design, type, accent, font, logoV])

  async function save() {
    setBusy('save')
    const r = await fetch(`${API}/settings`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ design, accent, font }) })
    const body = await r.json().catch(() => ({}))
    setBusy(null)
    if (!r.ok) return showToast(body.message ?? t('documents.designs.saveError'), 'error')
    setSaved(body)
    showToast(t('documents.designs.saved'), 'success')
  }

  async function uploadLogo(f: File | null) {
    if (f && f.size > 1_000_000) return showToast(t('documents.designs.logoTooBig'), 'error')
    setBusy('logo')
    const data = f ? await new Promise<string>(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.readAsDataURL(f) }) : null
    const r = await fetch(`${API}/settings/logo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data }) })
    const body = await r.json().catch(() => ({}))
    setBusy(null)
    if (file.current) file.current.value = ''
    if (!r.ok) return showToast(body.message ?? t('documents.designs.uploadFailed'), 'error')
    setSaved(s => (s ? { ...s, has_logo: body.has_logo } : s))
    setLogoV(v => v + 1)
  }

  const curl = useMemo(() => {
    const body: Record<string, unknown> = {
      template: design,
      ...(accent || font ? { branding: { ...(accent ? { accent } : {}), ...(font ? { font } : {}) } } : {}),
      ...(india ? {
        seller: { name: 'Your Store', state: 'Karnataka', gstin: '29ABCDE1234F1Z5' },
        buyer: { name: 'Priya Sharma', state: 'Tamil Nadu' },
        items: [{ description: 'Cordless drill driver', hsn: '8467', quantity: 1, unit_price: 6499, gst_rate: 18 }],
      } : {
        seller: { name: 'Your Store' },
        buyer: { name: 'Alex Morgan' },
        items: [{ description: 'Cordless drill driver', quantity: 1, unit_price: 120 }],
      }),
    }
    return [
      `curl -X POST https://public.jeffistores.in/v1/documents/${type} \\`,
      `  -H "Authorization: Bearer $JEFFI_API_KEY" \\`,
      `  -H "Content-Type: application/json" \\`,
      `  -d '${JSON.stringify(body, null, 2)}'`,
    ].join('\n')
  }, [design, accent, font, type, india])

  if (designs === null) {
    return (
      <div className="grid gap-6 max-md:gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="aspect-[3/4] animate-pulse rounded-xl org-sand" />)}</div>
        <div className="h-[640px] animate-pulse rounded-2xl max-md:rounded-xl org-sand" />
      </div>
    )
  }

  return (
    <div className="grid grid-cols-1 gap-6 max-md:gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="min-w-0 space-y-6 max-md:space-y-4">
        <Card title={t('documents.designs.design')}>
          <ChoiceCards ariaLabel={t('documents.designs.design')} value={design} onChange={setDesign} columns="grid-cols-2 sm:grid-cols-3" cardClassName="overflow-hidden p-0"
            options={designs.map(d => ({
              value: d.key, label: d.name, title: d.description,
              content: (
                <>
                  <div className="relative aspect-[3/4] overflow-hidden bg-white">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`${API}${d.thumbnail_url}`} alt="" loading="lazy" className="h-full w-full object-cover object-top" />
                    <PlayButton className="absolute start-1.5 top-1.5 bg-surface-elevated shadow-sm" onClick={() => setPlay({ kind: 'document', design: d.key, name: d.name })} />
                  </div>
                  <div className="px-2.5 py-2">
                    <div className="text-xs font-semibold text-foreground [overflow-wrap:anywhere]">{d.name}{saved?.design === d.key && <span className="ms-1.5 text-[10px] font-medium text-foreground-muted">{t('documents.designs.current')}</span>}</div>
                  </div>
                </>
              ),
            }))} />
          {current && <p className="mt-3 text-xs text-foreground-secondary">{current.description}</p>}
        </Card>

        <Card title={t('documents.designs.branding')}>
          <div className="space-y-5 max-md:space-y-4">
            <div>
              <div className="mb-2 flex items-center justify-between gap-2 text-sm font-semibold">{t('documents.designs.accent')}
                {accent && <button type="button" onClick={() => { setAccent(null); setHex('') }} className="-my-3 min-h-11 max-md:min-h-control max-w-full rounded-full px-2 text-xs font-medium text-foreground-muted ecom-focus hover:text-foreground">{t('documents.designs.useDefault')}</button>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {SWATCHES.map(c => (
                  <button key={c} type="button" aria-label={c} onClick={() => { setAccent(c); setHex(c) }}
                    aria-pressed={shownAccent.toLowerCase() === c}
                    className={`h-9 max-md:h-control w-9 max-md:w-control rounded-full border border-border-default ${focusRing} ${shownAccent.toLowerCase() === c ? 'ring-2 ring-offset-2 ring-foreground' : ''}`} style={{ background: c }} />
                ))}
                <label className="relative h-9 w-9 max-md:h-control max-md:w-control cursor-pointer overflow-hidden rounded-full border border-border-default focus-within:ring-2 focus-within:ring-[var(--org-terracotta)] focus-within:ring-offset-2" style={{ background: shownAccent }} title={t('documents.designs.customColour')}>
                  <input type="color" value={shownAccent} onChange={e => { setAccent(e.target.value); setHex(e.target.value) }} className="absolute inset-0 cursor-pointer opacity-0" />
                </label>
                <input value={hex || shownAccent} onChange={e => { setHex(e.target.value); if (HEX.test(e.target.value)) setAccent(e.target.value.toLowerCase()) }}
                  aria-label={t('documents.designs.accentHex')} className={`h-control w-24 rounded-lg bg-surface-elevated px-2 font-mono text-xs ${fieldCls}`} />
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between gap-2 text-sm font-semibold">{t('documents.designs.fonts')}
                {font && <button type="button" onClick={() => setFont(null)} className="-my-3 min-h-11 max-md:min-h-control max-w-full rounded-full px-2 text-xs font-medium text-foreground-muted ecom-focus hover:text-foreground">{t('documents.designs.useDefault')}</button>}
              </div>
              <ChoiceCards ariaLabel={t('documents.designs.font')} value={font ?? current?.font ?? null} onChange={setFont} cardClassName="px-4 py-3"
                options={fonts.map(f => {
                  const [name, faces] = f.label.split(' — ')
                  return {
                    value: f.key, label: name,
                    content: (
                      <>
                        <div className="pe-6 text-lg font-semibold leading-tight text-foreground" style={{ fontFamily: FONT_STACK[f.key] }}>{name}</div>
                        {faces && <div className="mt-0.5 text-xs text-foreground-muted">{faces}</div>}
                      </>
                    ),
                  }
                })} />
            </div>

            <div>
              <div className="mb-2 text-sm font-semibold">{t('documents.designs.logo')}</div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex h-14 w-28 items-center justify-center overflow-hidden rounded-lg border border-dashed border-border-default bg-white">
                  {saved?.has_logo
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={`${API}/settings/logo?v=${logoV}`} alt={t('documents.designs.logo')} className="max-h-12 max-w-[6.5rem] object-contain" />
                    : <span className="text-[11px] text-foreground-muted">{t('documents.designs.noLogo')}</span>}
                </div>
                <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={e => uploadLogo(e.target.files?.[0] ?? null)} />
                <button type="button" disabled={busy === 'logo'} onClick={() => file.current?.click()} className={`ecom-focus inline-flex min-h-11 max-md:min-h-control max-w-full items-center gap-1.5 rounded-full border border-border-default px-4 text-xs font-semibold ecom-hover ${disabledBtn}`}>
                  {busy === 'logo' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />} {saved?.has_logo ? t('documents.designs.replace') : t('documents.designs.upload')}
                </button>
                {saved?.has_logo && <button type="button" aria-label={t('documents.designs.removeLogo')} onClick={() => uploadLogo(null)} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-foreground-muted ecom-hover ecom-focus hover:text-foreground"><Trash2 className="w-4 h-4" /></button>}
              </div>
              <p className="mt-2 text-xs text-foreground-muted">{t('documents.designs.logoHint')}</p>
            </div>
          </div>
        </Card>

        <div className="flex flex-wrap items-center justify-end gap-3">
          {dirty && <span className="text-xs text-foreground-muted">{t('documents.designs.unsaved')}</span>}
          <button type="button" disabled={!dirty || busy === 'save'} onClick={save}
            className={primaryBtn}>
            {busy === 'save' && <Loader2 className="w-4 h-4 animate-spin" />} {t('documents.designs.saveDefault')}
          </button>
        </div>

        <details className="group rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated">
          <summary className="flex min-h-11 cursor-pointer select-none flex-wrap items-center gap-2 px-5 py-3 text-sm font-semibold text-foreground-secondary">
            <Terminal className="w-4 h-4" /> {t('documents.designs.renderApi')}
            <span className="ms-auto text-[11px] font-normal text-foreground-muted group-open:hidden">{t('documents.designs.showCurl')}</span>
          </summary>
          <div className="space-y-2 px-5 pb-5">
            <div className="relative">
              <pre dir="ltr" className="org-band overflow-x-auto rounded-xl p-3 pe-14 rtl:ps-14 text-[11.5px] leading-relaxed"><code>{curl}</code></pre>
              <CopyButton iconOnly value={curl} label={t('documents.designs.copyCurl')} copiedLabel={t('apiKeys.copied')} className="absolute end-1 top-1 text-[var(--org-band-text)]" />
            </div>
            <p className="text-xs text-foreground-muted">{t.rich('documents.designs.apiHint', { code: chunks => <code className="[overflow-wrap:anywhere]">{chunks}</code> })}</p>
          </div>
        </details>
      </div>

      <div className="min-w-0 space-y-3 lg:sticky lg:top-6 lg:self-start">
        <Segmented ariaLabel={t('documents.designs.typeAria')} size="sm" wrap="rows" value={type} onChange={setType} options={DOCUMENT_TYPES.map(k => ({ value: k, label: t(`documents.types.${k}`) }))} />
        <div className="max-h-[80vh] overflow-y-auto rounded-2xl max-md:rounded-xl border border-border-default org-sand p-3">
          <PdfPreview url={previewUrl} />
        </div>
        <p className="text-xs text-foreground-muted">{t('documents.designs.sampleNote')}</p>
      </div>
      {play && <PlayDialog target={play} prices={prices} seller={seller} onClose={() => setPlay(null)} />}
    </div>
  )
}
