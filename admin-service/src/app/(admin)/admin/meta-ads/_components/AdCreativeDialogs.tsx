'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Images, Loader2, Upload } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import Popover from '@/components/ui/Popover'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import AiMediaButton from '@/components/admin/ai/AiMediaButton'
import GalleryPicker from '@/components/admin/GalleryPicker'
import PreviewApply from '@/components/admin/channels/PreviewApply'
import { uploadImage } from '@/components/admin/ImageUrlInput'
import { api, btnGhost, btnPrimary, inputCls } from '@/components/admin/channels/ui'
import { Dialog } from '@/components/admin/kit/dialog'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { AI_SIZE_PRESETS } from '@/lib/ai/media-features'
import { productUrl } from '@/lib/social/product-url'
import { CTA_LABELS, CTA_TYPES, TEXT_LIMITS, type CtaType } from '@/lib/meta-ads/creative-spec'

export const ADS_ENDPOINT = '/api/admin/meta-ads/console/ads'
const WRITE = 'meta_ads_campaigns'
const AI_SIZES = [AI_SIZE_PRESETS.square, AI_SIZE_PRESETS.landscape]
export const ctaKey = (c: string) => `metaAds.cta.${c.toLowerCase().replace(/_./g, m => m[1].toUpperCase())}`

export interface Product {
  id: string
  name: string
  slug: string
  description: string | null
  images: string[]
}

/** Kit dialog kept open on backdrop click and Esc so a half-built ad is not lost; the X closes. */
function Shell({ title, onClose, children, footer }: { title: string; onClose: () => void; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <Dialog open onClose={onClose} title={title} size="lg" footer={footer} dismissible={false}>
      <div className="space-y-4">{children}</div>
    </Dialog>
  )
}

export function Counter({ n, max, recommended }: { n: number; max: number; recommended?: number }) {
  const over = n > max
  const long = !over && recommended != null && n > recommended
  const t = useTranslations('admin.marketing')
  return (
    <span className={`text-[11px] ${over ? 'text-red-600' : long ? 'text-amber-600' : 'text-foreground-muted'}`}>
      {n}/{recommended ?? max}
      {long ? ` ${t('metaAds.dialog.mayBeCutOff', { max })}` : ''}
    </span>
  )
}

export function Field({ label, counter, children, group }: { label: string; counter?: React.ReactNode; children: React.ReactNode; group?: boolean }) {
  const Tag = group ? 'div' : 'label'
  return (
    <Tag className="block text-xs text-foreground-muted space-y-1">
      <span className="flex items-center justify-between gap-2">
        <span>{label}</span>
        {counter}
      </span>
      {children}
    </Tag>
  )
}

export function ProductSearch({ onPick }: { onPick: (p: Product) => void }) {
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<Product[]>([])
  const box = useRef<HTMLDivElement>(null)
  const t = useTranslations('admin.marketing')
  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) {
      setRows([])
      return
    }
    let live = true
    const timer = setTimeout(() => {
      api<{ products: Product[] }>(`/api/admin/meta-ads/console/products?q=${encodeURIComponent(term)}`).then(r => {
        if (live && r.ok) setRows(r.data.products ?? [])
      })
    }, 250)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [q])
  return (
    <div ref={box} className="relative">
      <input className={inputCls} placeholder={t('metaAds.dialog.searchPlaceholder')} aria-label={t('metaAds.dialog.product')} value={q} onChange={e => setQ(e.target.value)} />
      <Popover as="ul" open={rows.length > 0} anchor={box} placement="bottom-start" sameWidth className="rounded-lg border border-border-default bg-surface-elevated shadow-lg max-h-60 overflow-auto">
          {rows.map(p => (
            <li key={p.id}>
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 max-md:min-h-11 text-start text-sm hover:bg-surface-secondary"
                onClick={() => {
                  onPick(p)
                  setQ('')
                  setRows([])
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p.images[0] && <img src={p.images[0]} alt="" className="w-8 h-8 shrink-0 rounded object-cover" />}
                <span className="min-w-0 [overflow-wrap:anywhere]">{p.name}</span>
              </button>
            </li>
          ))}
      </Popover>
    </div>
  )
}

/** Product photos, an upload or an AI image (the chosen product photo is the AI reference). */
export function ImageChoice({ photos, value, onChange, prompt, subject }: { photos: string[]; value: string; onChange: (url: string) => void; prompt: string; subject?: string }) {
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [picker, setPicker] = useState(false)
  const toast = useActionToast()
  const t = useTranslations('admin.marketing')
  const reference = photos.includes(value) ? value : photos[0]
  async function upload(f: File | undefined) {
    if (!f) return
    setBusy(true)
    try {
      onChange(await uploadImage(f))
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusy(false)
      if (file.current) file.current.value = ''
    }
  }
  return (
    <div className="space-y-2">
      {photos.length > 0 && (
        <div className="flex gap-2 flex-wrap" role="group" aria-label={t('metaAds.dialog.productPhotos')}>
          {photos.map(u => (
            <button
              key={u}
              type="button"
              aria-pressed={value === u}
              onClick={() => onChange(u)}
              className={`w-16 h-16 rounded border-2 overflow-hidden ${value === u ? 'border-accent-500' : 'border-border-default'}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u} alt="" className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2 flex-wrap">
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={e => upload(e.target.files?.[0])} />
        <button type="button" className={btnGhost} disabled={busy} onClick={() => file.current?.click()}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} {t('metaAds.dialog.upload')}
        </button>
        <button type="button" className={btnGhost} disabled={busy} onClick={() => setPicker(true)}>
          <Images className="w-4 h-4" /> {t('metaAds.dialog.gallery')}
        </button>
        <AiMediaButton
          feature="meta_ads_image"
          sizes={AI_SIZES}
          defaultPrompt={prompt}
          subject={subject}
          referenceImageUrl={reference}
          saveToGallery
          onPick={img => onChange(img.url)}
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {value && !photos.includes(value) && <img src={value} alt={t('metaAds.dialog.chosenImage')} className="w-16 h-16 rounded object-cover border border-border-default" />}
      </div>
      {picker && (
        <GalleryPicker
          mode="single"
          onClose={() => setPicker(false)}
          onConfirm={imgs => {
            setPicker(false)
            if (imgs[0]) onChange(imgs[0].image_url)
          }}
        />
      )}
    </div>
  )
}

export interface AdSet {
  id: string
  name: string
  status: string
  campaign: string | null
}

export function NewAdDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const canWrite = useCanWrite(WRITE)
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  // i18n-keys: admin.marketing.metaAds.cta.*
  const ctaLabel = (c: CtaType) => (t.has(ctaKey(c)) ? t(ctaKey(c)) : CTA_LABELS[c])
  const [setup, setSetup] = useState<{ adsets: AdSet[]; page: { id: string; name: string | null; instagram: boolean } | null } | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [product, setProduct] = useState<Product | null>(null)
  const [f, setF] = useState({ adsetId: '', name: '', link: '', message: '', headline: '', description: '', cta: 'SHOP_NOW' as CtaType, imageUrl: '' })
  const [payload, setPayload] = useState<Record<string, unknown> | null>(null)
  const set = (k: keyof typeof f, v: string) => setF(s => ({ ...s, [k]: v }))

  useEffect(() => {
    api(ADS_ENDPOINT).then(r => {
      if (!r.ok) return setLoadErr(r.data.error || t('metaAds.dialog.loadAdSetsFailed'))
      setSetup(r.data)
      if (r.data.adsets?.[0]) setF(s => ({ ...s, adsetId: s.adsetId || r.data.adsets[0].id }))
    })
  }, [t])

  function pickProduct(p: Product) {
    setProduct(p)
    setF(s => ({
      ...s,
      name: s.name || p.name.slice(0, 200),
      link: productUrl(p.slug),
      headline: p.name.slice(0, TEXT_LIMITS.headline),
      message: s.message || (p.description ?? p.name).slice(0, TEXT_LIMITS.message.recommended),
      imageUrl: p.images[0] ?? s.imageUrl,
    }))
  }

  const adContext = product
    ? `Product: ${product.name}.${product.description ? ` ${product.description.replace(/<[^>]+>/g, ' ').slice(0, 400)}` : ''}`
    : 'An ad for the store.'
  const tooLong = f.headline.length > TEXT_LIMITS.headline || f.description.length > TEXT_LIMITS.description || f.message.length > TEXT_LIMITS.message.max
  const ready = canWrite && !!setup?.page && f.adsetId && f.name.trim() && f.link && f.message.trim() && f.headline.trim() && f.imageUrl && !tooLong

  if (payload)
    return (
      <PreviewApply
        writeScope="meta_ads_campaigns:write"
        endpoint={ADS_ENDPOINT}
        payload={payload}
        applyLabel={t('metaAds.dialog.createAd')}
        onClose={() => setPayload(null)}
        onDone={() => {
          onDone()
          onClose()
        }}
      />
    )

  return (
    <Shell
      title={t('metaAds.page.newAd')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <button type="button" className={btnPrimary} disabled={!ready} onClick={() => setPayload({ action: 'create', ...f, status: 'PAUSED' })}>
            {t('metaAds.budget.preview')}
          </button>
        </>
      }
    >
      {loadErr && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{loadErr}</p>}
      {setup && !setup.page && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm">
          {t('metaAds.dialog.connectPage')}
        </p>
      )}
      {setup?.page && (
        <p className="text-xs text-foreground-muted">
          {setup.page.instagram
            ? t('metaAds.dialog.runsFromInstagram', { page: setup.page.name ?? setup.page.id })
            : t('metaAds.dialog.runsFrom', { page: setup.page.name ?? setup.page.id })}
        </p>
      )}
      <Field group label={t('metaAds.dialog.adSet')}>
        <AdminSelect md
          className="w-full"
          ariaLabel={t('metaAds.dialog.adSet')}
          value={f.adsetId}
          onChange={v => set('adsetId', v)}
          placeholder={setup && !setup.adsets.length ? t('metaAds.dialog.noAdSets') : t('metaAds.dialog.chooseAdSet')}
          options={(setup?.adsets ?? []).map(s => ({ value: s.id, label: `${s.name}${s.campaign ? ` (${s.campaign})` : ''}`, hint: s.status }))}
        />
      </Field>
      <Field group label={t('metaAds.dialog.productFills')}>
        <ProductSearch onPick={pickProduct} />
        {product && <span className="text-xs text-foreground">{product.name}</span>}
      </Field>
      <Field label={t('metaAds.dialog.adName')}>
        <input className={inputCls} aria-label={t('metaAds.dialog.adName')} value={f.name} maxLength={200} onChange={e => set('name', e.target.value)} />
      </Field>
      <Field label={t('metaAds.dialog.linkWithUtm')}>
        {/* i18n-ignore */}
        <input className={inputCls} aria-label={t('metaAds.dialog.link')} value={f.link} onChange={e => set('link', e.target.value.trim())} placeholder="https://..." />
      </Field>
      <Field label={t('metaAds.dialog.primaryText')} counter={<Counter n={f.message.length} max={TEXT_LIMITS.message.max} recommended={TEXT_LIMITS.message.recommended} />}>
        <AIEnrichButton
          fieldLabel="Facebook ad primary text"
          value={f.message}
          onChange={v => set('message', v)}
          scope="meta_ads_campaigns:write"
          format="ad_text"
          maxLength={TEXT_LIMITS.message.max}
          multiline
          write
          broadcast
          context={`${adContext} Primary text of a Facebook/Instagram ad; keep the hook within the first ${TEXT_LIMITS.message.recommended} characters.`}
        >
          <textarea className={`${inputCls} pe-8`} aria-label={t('metaAds.dialog.primaryText')} rows={3} maxLength={TEXT_LIMITS.message.max} value={f.message} onChange={e => set('message', e.target.value)} />
        </AIEnrichButton>
      </Field>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Field label={t('metaAds.dialog.headline')} counter={<Counter n={f.headline.length} max={TEXT_LIMITS.headline} />}>
          <AIEnrichButton
            fieldLabel="Facebook ad headline"
            value={f.headline}
            onChange={v => set('headline', v)}
            scope="meta_ads_campaigns:write"
            format="ad_headline"
            maxLength={TEXT_LIMITS.headline}
            write
            broadcast
            context={`${adContext} Headline under the ad image.`}
          >
            <input className={`${inputCls} pe-8`} aria-label={t('metaAds.dialog.headline')} maxLength={TEXT_LIMITS.headline} value={f.headline} onChange={e => set('headline', e.target.value)} />
          </AIEnrichButton>
        </Field>
        <Field label={t('metaAds.dialog.descriptionOptional')} counter={<Counter n={f.description.length} max={TEXT_LIMITS.description} />}>
          <AIEnrichButton
            fieldLabel="Facebook ad link description"
            value={f.description}
            onChange={v => set('description', v)}
            scope="meta_ads_campaigns:write"
            format="ad_text"
            maxLength={TEXT_LIMITS.description}
            write
            broadcast
            context={`${adContext} Short line under the headline.`}
          >
            <input className={`${inputCls} pe-8`} aria-label={t('metaAds.dialog.description')} maxLength={TEXT_LIMITS.description} value={f.description} onChange={e => set('description', e.target.value)} />
          </AIEnrichButton>
        </Field>
      </div>
      <Field group label={t('metaAds.dialog.button')}>
        <AdminSelect md className="w-full" ariaLabel={t('metaAds.dialog.button')} value={f.cta} onChange={v => set('cta', v)} options={CTA_TYPES.map(c => ({ value: c, label: ctaLabel(c) }))} />
      </Field>
      <div className="space-y-1">
        <p className="text-xs text-foreground-muted">{t('metaAds.dialog.imageHint')}</p>
        <ImageChoice photos={product?.images ?? []} value={f.imageUrl} onChange={u => set('imageUrl', u)} prompt={product ? `${product.name} in an aspirational everyday moment, the product clearly visible and in sharp focus, lifestyle photo for a Facebook and Instagram feed ad` : ''} subject={product?.name} />
      </div>
    </Shell>
  )
}

export function ChangeImageDialog({ ad, onClose, onDone }: { ad: { id: string; name: string; thumbnail: string | null }; onClose: () => void; onDone: () => void }) {
  const canWrite = useCanWrite(WRITE)
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const [product, setProduct] = useState<Product | null>(null)
  const [imageUrl, setImageUrl] = useState('')
  const [payload, setPayload] = useState<Record<string, unknown> | null>(null)
  if (payload)
    return (
      <PreviewApply
        writeScope="meta_ads_campaigns:write"
        endpoint={ADS_ENDPOINT}
        payload={payload}
        applyLabel={t('metaAds.actions.changeImage')}
        onClose={() => setPayload(null)}
        onDone={() => {
          onDone()
          onClose()
        }}
      />
    )
  return (
    <Shell
      title={t('metaAds.dialog.changeImageTitle', { name: ad.name })}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <button type="button" className={btnPrimary} disabled={!canWrite || !imageUrl} onClick={() => setPayload({ action: 'image', adId: ad.id, imageUrl })}>
            {t('metaAds.budget.preview')}
          </button>
        </>
      }
    >
      <p className="text-xs text-foreground-muted">{t('metaAds.dialog.changeImageNote')}</p>
      <Field group label={t('metaAds.dialog.productPhotosOptional')}>
        <ProductSearch onPick={setProduct} />
      </Field>
      <ImageChoice photos={product?.images ?? []} value={imageUrl} onChange={setImageUrl} prompt={product ? `${product.name} in an aspirational everyday moment, the product clearly visible and in sharp focus, lifestyle photo for a Facebook and Instagram feed ad` : ad.name} subject={product?.name} />
    </Shell>
  )
}
