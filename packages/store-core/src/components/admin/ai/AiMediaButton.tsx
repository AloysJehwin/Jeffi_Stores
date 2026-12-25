'use client'

import { useEffect, useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { Sparkles } from 'lucide-react'
import { Dialog } from '@/components/admin/kit'
import MediaChoices from './MediaChoices'
import MediaFooter from './MediaFooter'
import PresetChipRow, { type ChipPreset } from './PresetChipRow'
import { intoView, useMade, useRecord } from './useMade'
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

/** A generated picture, as the server hands it over. */
export interface AiImagePick {
  url: string
  width: number
  height: number
  blurhash?: string | null
  thumbnailUrl?: string
  galleryId?: string
  productImageId?: string
}

/** One picture for `onPick`, or up to `max` in the order they were chosen for `onPickMany` (one call with them all). */
type Picks =
  | { onPick: (image: AiImagePick) => void; onPickMany?: undefined; max?: undefined }
  | { onPickMany: (images: AiImagePick[]) => void; max: number; onPick?: undefined }

type Props = Picks & {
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
  // Null until it is opened once; from then on the pop-up stays mounted and keeps what it made.
  const [open, setOpen] = useState<boolean | null>(null)
  const record = useRecord(props.usageRef)
  if (!canWrite || !canUseAi) return null
  const btnCls =
    props.triggerClassName ??
    (props.compact
      ? 'max-md:relative max-md:hit-44 inline-flex items-center gap-1 text-xs text-accent-600 hover:text-accent-700'
      : 'control-md inline-flex items-center gap-1.5 border border-border-default text-xs font-semibold text-foreground hover:bg-surface-secondary')
  return (
    <>
      {/* phone-controls: keep (btnCls: control-md, or a text button with a 44 px tap area) */}
      <button type="button" onClick={() => setOpen(true)} className={btnCls}>
        <Sparkles className="w-3.5 h-3.5" />
        {props.label || t('ai.image.trigger')}
      </button>
      {open !== null && <AiMediaDialog key={record} {...props} open={open} onClose={() => setOpen(false)} />}
    </>
  )
}

function AiMediaDialog(props: Props & { open: boolean; onClose: () => void }) {
  const { feature, scope, defaultPrompt = '', subject, sizes, referenceImageUrl, attachToProductId, saveToGallery = true, usageRef, api = ADMIN_API, presets, open } = props
  const { showToast } = useToast()
  const t = useTranslations('admin.customers')
  // Null until it is edited: the prompt follows the field it is for.
  const [typed, setTyped] = useState<string | null>(null)
  const prompt = typed ?? defaultPrompt
  const [sizeKey, setSizeKey] = useState<string | null>(null)
  const [quality, setQuality] = useState<AiQuality>('standard')
  const [n, setN] = useState(1)
  const [transparent, setTransparent] = useState(false)
  const [making, setMaking] = useState<{ places: number; ratio: number } | null>(null)
  const [price, setPrice] = useState<{ url: string; inr: number | null } | null>(null)
  const [charged, setCharged] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [walletNotice, setWalletNotice] = useState<{ balanceInr: number; neededInr: number } | null>(null)
  const { made, fresh, chosen, setChosen, add, at } = useMade<{ image: AiImagePick; prompt: string; cutout: boolean }>(open)
  const stripId = useId()

  const size = sizes.find(s => s.key === sizeKey) ?? sizes[0]
  const canCutout = !OPAQUE_IMAGE_FEATURES.includes(feature)
  const cutout = canCutout && transparent
  const max = props.onPickMany ? Math.max(1, props.max) : 1
  const picked = chosen.slice(0, max)

  const priceUrl = api.price && `${api.price}?feature=${feature}&quality=${quality}${cutout ? '&transparent=1' : ''}`
  useEffect(() => {
    if (!priceUrl || !open) return
    let cancelled = false
    ;(async () => {
      const j = await fetch(priceUrl, { credentials: 'include' })
        .then(r => r.json())
        .catch(() => ({}))
      if (!cancelled) setPrice({ url: priceUrl, inr: typeof j.priceInr === 'number' ? j.priceInr : null })
    })()
    return () => {
      cancelled = true
    }
  }, [priceUrl, open])
  // Only a price for the settings on screen.
  const total = price && price.url === priceUrl && price.inr != null ? price.inr * n : null

  const close = () => {
    setError(null)
    setWalletNotice(null)
    setCharged(null)
    props.onClose()
  }

  async function generate() {
    if (prompt.trim().length < 3) {
      setError(t('ai.image.describe'))
      return
    }
    setMaking({ places: n, ratio: size ? size.width / size.height : 1 })
    setError(null)
    setWalletNotice(null)
    setCharged(null)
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
        if (at.current === 'closed') showToast(t('ai.image.failed'), 'error')
        return
      }
      const images: AiImagePick[] = Array.isArray(j.images) ? j.images : []
      if (!res.ok || !images.length) throw new Error(j.error || t('ai.image.failed'))
      add(images.map(image => ({ image, prompt: prompt.trim(), cutout })))
      setCharged(typeof j.priceInr === 'number' ? j.priceInr : null)
      const count = { count: images.length, n: formatNumber(images.length) }
      if (at.current === 'closed') showToast(t('ai.image.ready', count), 'success')
      // The field it was for is gone; the picture isn't.
      if (at.current === 'gone' && images[0].galleryId) showToast(t('ai.image.inGallery', count), 'success')
    } catch (e) {
      const why = (e as Error).message || t('ai.image.failed')
      setError(why)
      if (at.current === 'closed') showToast(why, 'error')
    } finally {
      setMaking(null)
    }
  }

  function takeOver(ids: string[]) {
    const images = ids.flatMap(id => made.filter(m => m.id === id).map(m => m.item.image))
    if (!images.length) return
    if (props.onPickMany) {
      props.onPickMany(images)
      // Added once: the next time it opens they are there, but not ticked.
      setChosen([])
    } else props.onPick(images[0])
    showToast(images.length > 1 ? t('ai.image.addedCount', { count: images.length, n: formatNumber(images.length) }) : t('ai.image.added'), 'success')
    close()
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      size="lg"
      title={<span className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-accent-500" />{t('ai.image.title')}</span>}
      footer={
        <MediaFooter
          running={making && t('ai.generating')}
          again={made.length ? { label: total ? t('ai.againPrice', { price: total.toFixed(2) }) : t('ai.again'), onClick: generate } : undefined}
          main={
            !made.length
              ? { label: t('ai.generate'), onClick: generate }
              : picked.length
                ? { label: t('ai.image.use', { count: picked.length, n: formatNumber(picked.length) }), onClick: () => takeOver(picked) }
                : { label: t('ai.image.choose'), onClick: () => document.getElementById(stripId)?.querySelector('button')?.focus() }
          }
          closeLabel={t('ai.close')}
          onClose={close}
        />
      }
    >
      <p role="status" className="sr-only">
        {making ? t('ai.generating') : made.length ? t('ai.image.ready', { count: fresh, n: formatNumber(fresh) }) : ''}
      </p>
      <div className="space-y-3">
          {walletNotice && (
            <div role="alert" ref={intoView} className="rounded-lg border border-amber-500/50 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
              {t.rich('ai.walletLow', {
                balance: walletNotice.balanceInr.toFixed(2),
                needed: walletNotice.neededInr.toFixed(2),
                link: c => <a href={ap('/admin/wallet')} className="underline">{c}</a>,
              })}
            </div>
          )}
          {error && <p role="alert" ref={intoView} className="text-xs text-red-600 [overflow-wrap:anywhere]">{error}</p>}
          {(making || made.length > 0) && (
            <MediaChoices
              id={stripId}
              items={made.map(({ id, item: { image, prompt: alt, cutout: cut } }) => ({ id, url: image.url, thumb: image.thumbnailUrl, width: image.width, height: image.height, alt, cutout: cut }))}
              fresh={fresh}
              chosen={picked}
              onChosen={setChosen}
              max={max}
              making={making}
              onUse={making ? undefined : takeOver}
              words={{
                group: t('ai.image.choices'),
                earlier: t('ai.earlier'),
                nth: (i, of) => t('ai.image.nth', { n: formatNumber(i), total: formatNumber(of) }),
                size: (width, height) => t('ai.px', { width: String(width), height: String(height) }),
              }}
              note={charged != null && <span data-testid="ai-charge">{charged > 0 ? t('ai.charged', { amount: charged.toFixed(2) }) : t('ai.noCharge')}</span>}
            />
          )}
          {max > 1 && made.length > 1 && <p className="text-xs text-foreground-muted">{t('ai.image.upTo', { n: formatNumber(max) })}</p>}
          <PresetChipRow kind="image" feature={feature} subject={subject} presets={presets} onPick={(next: string) => setTyped(next)} />
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground-secondary">{t('ai.image.promptLabel')}</label>
            <AIEnrichButton
              fieldLabel="Image prompt"
              value={prompt}
              onChange={setTyped}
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
                onChange={e => setTyped(e.target.value)}
                rows={3}
                className="w-full rounded-lg border border-border-default bg-surface-primary px-3 py-2 pe-16 text-sm"
                placeholder={t('ai.image.promptPlaceholder')}
              />
            </AIEnrichButton>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground-secondary">{t('ai.image.size')}</label>
              <AdminSelect md className="w-full" ariaLabel={t('ai.image.size')} value={size?.key ?? ''} onChange={setSizeKey} options={sizes.map(s => ({ value: s.key, label: s.label }))} />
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
          {total != null && (
            <p className="text-xs text-foreground-muted" data-testid="ai-price">
              {total > 0 ? t('ai.image.estimate', { price: total.toFixed(2), count: n, n: formatNumber(n) }) : t('ai.noCharge')}
            </p>
          )}
      </div>
    </Dialog>
  )
}
