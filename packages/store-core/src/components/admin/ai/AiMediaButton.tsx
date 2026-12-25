'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { Loader2, Sparkles } from 'lucide-react'
import { Dialog } from '@/components/admin/kit'
import PresetChipRow, { type ChipPreset } from './PresetChipRow'
import { useCanUseAi, useCanWrite } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'
import AdminSelect from '@/components/admin/AdminSelect'
import Toggle from '@/components/ui/Toggle'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { ap } from '@/lib/shared/admin-path'
import { aiFieldScope } from '@/lib/auth/ai-scope'
import { aiFeatureLabel } from '@/lib/ai/feature-labels'
import {
  AI_QUALITIES,
  AI_SIZE_PRESETS,
  NO_DRAFT_FEATURES,
  OPAQUE_IMAGE_FEATURES,
  type AiImageFeature,
  type AiQuality,
  type AiSizePreset,
} from '@/lib/ai/media-features'

/** Where the popup sends its requests; the store admin's routes by default. price null hides the price. */
export interface AiMediaApi {
  image: string
  price: string | null
  enrich?: string
}

const ADMIN_API: AiMediaApi = { image: '/api/admin/ai/image', price: '/api/admin/ai/price' }

interface Props {
  feature: AiImageFeature
  /** Area whose :write scope gates the button; defaults from the feature. */
  scope?: string
  /** Initial prompt (prefilled from context: product name, campaign title). */
  defaultPrompt?: string
  /** What the picture is of (product, brand or store name); fills the sample prompts. */
  subject?: string
  /** Size presets to offer; the first is pre-selected. */
  sizes: AiSizePreset[]
  /** Enables image-to-image when set (product lifestyle, clean background). */
  referenceImageUrl?: string
  /** Caller gets each chosen image URL (one or several). */
  onPick: (image: { url: string; width: number; height: number; blurhash?: string | null; galleryId?: string; productImageId?: string }) => void
  /** Also add each image to this product's images. */
  attachToProductId?: string
  /** Insert a gallery_images row so the gallery picker can see it later. Default true. */
  saveToGallery?: boolean
  /** Logged on the usage row (product id, post id, campaign id). */
  usageRef?: string
  /** Button label; defaults to "AI image". */
  label?: string
  /** When true the trigger is a small inline link rather than a filled button. */
  compact?: boolean
  /** Replaces the trigger's classes (to match a sibling control). */
  triggerClassName?: string
  /** Another host's routes (the controller's ecom ads). */
  api?: AiMediaApi
  /** Fixed sample prompts instead of the store's presets. */
  presets?: ChipPreset[]
}

// i18n-keys: admin.customers.ai.quality.*
const SCOPE_BY_FEATURE: Record<Props['feature'], string> = {
  social_image: 'social',
  product_image: 'products',
  ads_image: 'google_ads_campaigns',
  email_hero: 'mailer',
  hero_image: 'settings',
  offer_image: 'coupons',
  meta_ads_image: 'meta_ads_campaigns',
  generate_image: 'settings',
  homepage_image: 'settings',
  brand_image: 'brands',
  category_image: 'categories',
  logo_image: 'settings',
  campaign_image: 'campaigns',
  template_image: 'templates',
}

export default function AiMediaButton(props: Props) {
  const scope = props.scope ?? SCOPE_BY_FEATURE[props.feature]
  const canWrite = useCanWrite(scope)
  const canUseAi = useCanUseAi(scope)
  const t = useTranslations('admin.customers')
  const [open, setOpen] = useState(false)
  if (!canWrite || !canUseAi) return null
  const btnCls =
    props.triggerClassName ??
    (props.compact
      ? 'inline-flex items-center gap-1 text-xs text-accent-600 hover:text-accent-700'
      : 'control-md inline-flex items-center gap-1.5 border border-border-default text-xs font-semibold text-foreground hover:bg-surface-secondary')
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={btnCls}>
        <Sparkles className="w-3.5 h-3.5" />
        {props.label || t('ai.image.trigger')}
      </button>
      {open && <AiMediaDialog {...props} onClose={() => setOpen(false)} />}
    </>
  )
}

function AiMediaDialog({
  feature,
  scope,
  defaultPrompt = '',
  subject,
  sizes,
  referenceImageUrl,
  onPick,
  attachToProductId,
  saveToGallery = true,
  usageRef,
  api = ADMIN_API,
  presets,
  onClose,
}: Props & { onClose: () => void }) {
  const { showToast } = useToast()
  const t = useTranslations('admin.customers')
  const [prompt, setPrompt] = useState(defaultPrompt)
  const [sizeKey, setSizeKey] = useState(sizes[0]?.key ?? 'square')
  const [quality, setQuality] = useState<AiQuality>('standard')
  const [n, setN] = useState(1)
  const [transparent, setTransparent] = useState(false)
  const [resultsCutout, setResultsCutout] = useState(false)
  const [busy, setBusy] = useState(false)
  const [results, setResults] = useState<{ url: string; width: number; height: number; blurhash?: string | null; galleryId?: string; productImageId?: string }[] | null>(null)
  const [pricePerUnit, setPricePerUnit] = useState<number | null>(null)
  const [charged, setCharged] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [walletNotice, setWalletNotice] = useState<{ balanceInr: number; neededInr: number } | null>(null)

  const size = sizes.find(s => s.key === sizeKey) ?? sizes[0]
  const canCutout = !OPAQUE_IMAGE_FEATURES.includes(feature)
  const cutout = canCutout && transparent

  useEffect(() => {
    if (!api.price) return
    let cancelled = false
    ;(async () => {
      try {
        const url = `${api.price}?feature=${feature}&quality=${quality}${cutout ? '&transparent=1' : ''}`
        const r = await fetch(url, { credentials: 'include' })
        const j = await r.json().catch(() => ({}))
        if (!cancelled) setPricePerUnit(typeof j.priceInr === 'number' ? j.priceInr : null)
      } catch {
        if (!cancelled) setPricePerUnit(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [api.price, feature, quality, cutout])

  const totalPrice = useMemo(() => (pricePerUnit == null ? null : pricePerUnit * n), [pricePerUnit, n])

  async function generate() {
    if (prompt.trim().length < 3) {
      setError(t('ai.image.describe'))
      return
    }
    setBusy(true)
    setError(null)
    setWalletNotice(null)
    try {
      const res = await fetch(api.image, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          feature,
          prompt: prompt.trim(),
          width: size?.width,
          height: size?.height,
          n,
          quality,
          ...(cutout ? { transparent: true } : {}),
          referenceImageUrl,
          attachToProductId,
          saveToGallery,
          ref: usageRef,
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (res.status === 402) {
        setWalletNotice({ balanceInr: j.balanceInr ?? 0, neededInr: j.neededInr ?? 0 })
        return
      }
      if (!res.ok) throw new Error(j.error || t('ai.image.failed'))
      setResults(j.images || [])
      setResultsCutout(cutout)
      setCharged(typeof j.priceInr === 'number' ? j.priceInr : null)
    } catch (e) {
      setError((e as Error).message || t('ai.image.failed'))
    } finally {
      setBusy(false)
    }
  }

  function pick(img: { url: string; width: number; height: number; blurhash?: string | null; galleryId?: string; productImageId?: string }) {
    onPick(img)
    showToast(t('ai.image.added'), 'success')
    onClose()
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={<span className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-accent-500" />{t('ai.image.title')}</span>}
      footer={
        <>
          <button type="button" onClick={onClose} className="control-md border border-border-default text-xs font-semibold hover:bg-surface-secondary">
            {t('ai.close')}
          </button>
          <button
            type="button"
            onClick={generate}
            disabled={busy || prompt.trim().length < 3}
            className="control-md bg-accent-500 text-xs font-semibold text-white hover:bg-accent-600 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {busy ? t('ai.generating') : results ? t('ai.regenerate') : t('ai.generate')}
          </button>
        </>
      }
    >
      <div className="space-y-3">
          <PresetChipRow kind="image" feature={feature} subject={subject} presets={presets} onPick={(next: string) => setPrompt(next)} />
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground-secondary">{t('ai.image.promptLabel')}</label>
            <AIEnrichButton
              fieldLabel="Image prompt"
              value={prompt}
              onChange={setPrompt}
              scope={aiFieldScope(scope ?? SCOPE_BY_FEATURE[feature])}
              format="image_prompt"
              endpoint={api.enrich}
              context={[`Image for: ${aiFeatureLabel(feature)}`, size && `Size: ${size.label}`, cutout && 'The subject will be cut out onto a transparent background', defaultPrompt && defaultPrompt !== prompt && `Original idea: ${defaultPrompt}`].filter(Boolean).join('. ')}
              maxLength={2000}
              write
              multiline
            >
              <textarea
                value={prompt}
                onChange={e => setPrompt(e.target.value)}
                rows={3}
                className="w-full rounded-lg border border-border-default bg-surface-primary px-3 py-2 pe-16 text-sm"
                placeholder={t('ai.image.promptPlaceholder')}
              />
            </AIEnrichButton>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground-secondary">{t('ai.image.size')}</label>
              <AdminSelect md className="w-full" ariaLabel={t('ai.image.size')} value={sizeKey} onChange={setSizeKey} options={sizes.map(s => ({ value: s.key, label: s.label }))} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground-secondary">{t('ai.image.quality')}</label>
              <AdminSelect md className="w-full" ariaLabel={t('ai.image.quality')} value={quality} onChange={v => setQuality(v as AiQuality)} options={AI_QUALITIES.filter(q => q.value !== 'draft' || !NO_DRAFT_FEATURES.has(feature)).map(q => ({ value: q.value, label: t(`ai.quality.${q.value}`) }))} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground-secondary">{t('ai.image.variants')}</label>
              <AdminSelect md className="w-full" ariaLabel={t('ai.image.variants')} value={String(n)} onChange={v => setN(Number(v))} options={[1, 2, 3, 4].map(v => ({ value: String(v), label: String(v) }))} />
            </div>
          </div>
          {canCutout && (
            <div>
              <Toggle size="sm" checked={transparent} onChange={setTransparent} label={t('ai.image.transparent')} />
              {transparent && <p className="mt-1 text-xs text-foreground-muted">{t('ai.image.transparentHint')}</p>}
            </div>
          )}
          {totalPrice != null && !results && (
            <p className="text-xs text-foreground-muted" data-testid="ai-price">
              {totalPrice > 0 ? t('ai.image.estimate', { price: totalPrice.toFixed(2), count: n, n: formatNumber(n) }) : t('ai.noCharge')}
            </p>
          )}
          {walletNotice && (
            <div className="rounded-lg border border-amber-500/50 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
              {t.rich('ai.walletLow', {
                balance: walletNotice.balanceInr.toFixed(2),
                needed: walletNotice.neededInr.toFixed(2),
                link: c => <a href={ap('/admin/wallet')} className="underline">{c}</a>,
              })}
            </div>
          )}
          {error && <p className="text-xs text-red-600 [overflow-wrap:anywhere]">{error}</p>}
          {results && (
            <div className="space-y-2">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {results.map((img, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => pick(img)}
                    className="group relative overflow-hidden rounded-lg border border-border-default hover:border-accent-500"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={img.url}
                      alt=""
                      style={{
                        ...(img.width && img.height ? { aspectRatio: `${img.width} / ${img.height}` } : {}),
                        // Checkerboard so a cut-out shows its transparency.
                        ...(resultsCutout ? { backgroundImage: 'repeating-conic-gradient(#e5e7eb 0% 25%, #fff 0% 50%)', backgroundSize: '16px 16px' } : {}),
                      }}
                      className={`${img.width && img.height ? '' : 'aspect-square '}w-full bg-surface-secondary object-contain`}
                    />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-sm font-semibold text-white opacity-0 group-hover:opacity-100">
                      {t('ai.useThis')}
                    </span>
                  </button>
                ))}
              </div>
              {charged != null && (
                <p className="text-xs text-foreground-muted" data-testid="ai-charge">
                  {charged > 0 ? t('ai.charged', { amount: charged.toFixed(2) }) : t('ai.noCharge')}
                </p>
              )}
            </div>
          )}
      </div>
    </Dialog>
  )
}
