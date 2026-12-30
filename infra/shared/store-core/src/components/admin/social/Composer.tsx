'use client'

import { useEffect, useMemo, useState } from 'react'
import { Hash, Plus } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { unitSymbol } from '@jeffi/api-contracts/src/unit-symbol'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import ImageUrlInput from '@/components/admin/ImageUrlInput'
import VideoUrlInput from '@/components/admin/media/VideoUrlInput'
import AdminSelect from '@/components/admin/AdminSelect'
import AdminTypeahead from '@/components/admin/AdminTypeahead'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import DateTimePicker from '@/components/ui/DateTimePicker'
import Toggle from '@/components/ui/Toggle'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { productUrl } from '@/lib/social/product-url'
import { useActionToast } from '@/components/admin/kit'
import { Sk } from '@/components/admin/kit/skeleton'
import ProductTagPicker, { type ProductTag } from './ProductTagPicker'
import PostIdeas from './PostIdeas'
import ServicePicker from './ServicePicker'
import { useSocialSurface } from './surface-context'
import { Banner, Section, api, btnGhost, btnPrimary, inputCls } from '@/components/admin/channels/ui'
import {
  PLATFORMS,
  PLATFORM_LABEL,
  PLATFORM_NETWORK,
  PLATFORM_REQUIRES,
  TITLE_PLATFORMS,
  fillTemplate,
  fromLocalInput,
  hashtagCount,
  type NetworkInfo,
  type Platform,
  type Template,
} from './shared'

interface Product {
  id: string
  name: string
  slug: string
  short_description: string | null
  /** What the shop asks: the lowest option's price, a whole pack's where only packs are sold. */
  sold_price: number | null
  sold_pack: string | null
  price_varies: boolean
  stock_status: string | null
  product_images?: { image_url: string; thumbnail_url?: string; is_primary?: boolean }[]
}

const lbl = 'block text-xs font-medium text-foreground-secondary mb-1'

export default function Composer({
  networks,
  canApprove,
  onCreated,
  goAccounts,
  initialAt = '',
}: {
  networks: NetworkInfo[] | null
  canApprove: boolean
  onCreated: () => void
  goAccounts: () => void
  /** Local 'YYYY-MM-DDTHH:mm' to schedule for, when opened from a calendar day. */
  initialAt?: string
}) {
  const currency = useStoreConfig().region?.currency
  const india = useStoreIsIndia()
  const f = useStoreFormatters()
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const tk = useTranslations('admin.kit')
  const canWrite = useCanWrite('social')
  const surface = useSocialSurface()
  const ecom = surface.kind === 'ecom'
  const [serviceId, setServiceId] = useState('')
  const service = surface.kind === 'ecom' ? (surface.services.find(x => x.id === serviceId) ?? null) : null
  const { showToast } = useToast()
  const [platforms, setPlatforms] = useState<Platform[]>([])
  const [caption, setCaption] = useState('')
  const [hashtags, setHashtags] = useState('')
  const [title, setTitle] = useState('')
  const [linkUrl, setLinkUrl] = useState('')
  const [productId, setProductId] = useState('')
  const [productName, setProductName] = useState('')
  const [product, setProduct] = useState<Product | null>(null)
  const [productLoading, setProductLoading] = useState(false)
  const [imageUrl, setImageUrl] = useState('')
  const [rawImage, setRawImage] = useState('')
  const [useAllImages, setUseAllImages] = useState(false)
  const [useAdCard, setUseAdCard] = useState(true)
  const [adCardUrl, setAdCardUrl] = useState('')
  const [adCardLoading, setAdCardLoading] = useState(false)
  const [videoUrl, setVideoUrl] = useState('')
  const [productTags, setProductTags] = useState<ProductTag[]>([])
  const [when, setWhen] = useState<'asap' | 'at'>(initialAt ? 'at' : 'asap')
  const [at, setAt] = useState(initialAt)
  const [requestApproval, setRequestApproval] = useState(false)
  const [templates, setTemplates] = useState<Template[]>([])
  const [fromPrice, setFromPrice] = useState<string>()
  const [suggested, setSuggested] = useState<string[]>([])
  const [suggesting, setSuggesting] = useState(false)
  const [submitting, setSubmitting] = useState<'post' | 'draft' | null>(null)
  const toast = useActionToast()
  const setResult = (b: { ok: boolean; text: string } | null) => void (b && toast.result(b))

  const netOf = (p: Platform) => networks?.find(n => n.network === PLATFORM_NETWORK[p])
  const connected = (p: Platform) => netOf(p)?.status === 'connected'

  useEffect(() => {
    api<{ templates: Template[]; fromPrice?: string }>('/api/admin/social/templates').then(r => {
      if (!r.ok) return
      setTemplates(r.data.templates ?? [])
      setFromPrice(r.data.fromPrice)
    })
  }, [])

  useEffect(() => {
    if (!productId) {
      setProduct(null)
      return
    }
    let cancelled = false
    setProductLoading(true)
    fetch(`/api/admin/products/${productId}`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(p => {
        if (cancelled || !p || p.error) return
        setProduct(p)
        const primary = (p.product_images || []).find((i: any) => i.is_primary) || (p.product_images || [])[0]
        setRawImage(primary?.image_url || '')
        if (primary?.image_url) setImageUrl(primary.image_url)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setProductLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [productId])

  // The ad card is rendered server-side per product so price and discount are current.
  useEffect(() => {
    if (!productId || !useAdCard) return
    let cancelled = false
    setAdCardLoading(true)
    fetch(`/api/admin/products/${productId}/ad-image`, { method: 'POST', credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (cancelled || !d?.url) return
        setAdCardUrl(d.url)
        setImageUrl(d.url)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setAdCardLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [productId, useAdCard])

  function toggleAdCard(on: boolean) {
    setUseAdCard(on)
    if (!on) setImageUrl(rawImage)
    else if (adCardUrl) setImageUrl(adCardUrl)
  }

  function togglePlatform(p: Platform) {
    setPlatforms(ps => (ps.includes(p) ? ps.filter(x => x !== p) : [...ps, p]))
  }

  function applyTemplate(id: string) {
    const tpl = templates.find(x => x.id === id)
    if (!tpl) return
    const fill = product
      ? { name: product.name, price: Number(product.sold_price), varies: product.price_varies, pack: product.sold_pack, url: productUrl(product.slug) }
      : service ? { name: service.name, price: null, url: service.url } : null
    setCaption(fillTemplate(tpl.caption, fill, currency, fromPrice))
    setHashtags(tpl.hashtags ?? '')
  }

  function cost(p: Product) {
    if (p.sold_price == null) return ''
    const pack = p.sold_pack ? ` / ${unitSymbol(p.sold_pack)}` : ''
    const price = (india ? t('socialPosts.composer.price', { price: String(p.sold_price) }) : f.money(Number(p.sold_price))) + pack
    return p.price_varies ? tk('abroad.fromPrice', { price }) : price
  }

  async function suggest() {
    const text = caption.trim() || (product ? `${product.name}. ${product.short_description ?? ''}` : service ? `${service.name}. ${service.blurb}` : '')
    setSuggesting(true)
    const r = await api<{ hashtags: string[] }>('/api/admin/social/hashtags', { method: 'POST', json: { text } })
    setSuggesting(false)
    if (!r.ok) return showToast(r.data.error || t('socialPosts.composer.suggestFailed'), 'error')
    setSuggested(r.data.hashtags ?? [])
  }

  const tagList = hashtags.split(/\s+/).filter(Boolean)
  const addTag = (tag: string) => {
    if (!tagList.includes(tag)) setHashtags([...tagList, tag].join(' '))
  }

  const fullText = caption.trim() + (hashtags.trim() ? `\n\n${hashtags.trim()}` : '')
  // What the post is about, for the AI helpers.
  const subject = product
    ? `Product: ${product.name}${product.short_description ? ' - ' + product.short_description : ''}.`
    : service
      ? `Service: ${service.name}${service.blurb ? ' - ' + service.blurb : ''}. Page: ${service.url}.`
      : ''
  const allImages = (product?.product_images || []).map(i => i.image_url).filter(Boolean)
  const visualOnly = platforms.length > 0 && platforms.every(p => p === 'ig_reel' || p === 'youtube')
  const igPlatforms = platforms.filter(p => p === 'ig' || p === 'ig_reel')
  const showTitle = platforms.some(p => TITLE_PLATFORMS.includes(p))

  const problems = useMemo(() => {
    const out: string[] = []
    if (!platforms.length) out.push(t('socialPosts.composer.problems.noNetwork'))
    if (!caption.trim() && !productId) out.push(t('socialPosts.composer.problems.noContent'))
    for (const p of platforms) {
      const req = PLATFORM_REQUIRES[p]
      if (req?.image && !imageUrl.trim()) out.push(t('socialPosts.composer.problems.needsImage', { name: PLATFORM_LABEL[p] }))
      if (req?.video && !videoUrl.trim()) out.push(t('socialPosts.composer.problems.needsVideo', { name: PLATFORM_LABEL[p] }))
    }
    if (when === 'at' && !at) out.push(t('socialPosts.composer.problems.noTime'))
    return out
  }, [platforms, caption, productId, imageUrl, videoUrl, when, at, t])

  function reset() {
    setPlatforms([])
    setCaption('')
    setHashtags('')
    setTitle('')
    setLinkUrl('')
    setProductId('')
    setProductName('')
    setImageUrl('')
    setRawImage('')
    setUseAllImages(false)
    setUseAdCard(true)
    setAdCardUrl('')
    setVideoUrl('')
    setProductTags([])
    setServiceId('')
    setWhen('asap')
    setAt('')
    setSuggested([])
    setRequestApproval(false)
  }

  async function submit(draft: boolean) {
    setSubmitting(draft ? 'draft' : 'post')
    setResult(null)
    // Extra photos only go with raw images: behind the ad card they would bury it.
    const extra =
      !useAdCard && useAllImages && allImages.length >= 2 ? allImages.filter(u => u !== imageUrl.trim()) : null
    const r = await api<{ posts: { approval_status: string }[] }>('/api/admin/social-posts', {
      method: 'POST',
      json: {
        platforms,
        productId: productId || null,
        caption: caption.trim() || null,
        hashtags: hashtags.trim() || null,
        title: showTitle ? title.trim() || null : null,
        linkUrl: linkUrl.trim() || service?.url || null,
        imageUrl: imageUrl.trim() || null,
        imageUrls: extra,
        videoUrl: videoUrl.trim() || null,
        productTags: igPlatforms.length && productTags.length ? productTags : null,
        scheduledAt: when === 'at' ? fromLocalInput(at) : null,
        draft,
        requestApproval: canApprove ? requestApproval : undefined,
      },
    })
    setSubmitting(null)
    if (!r.ok) {
      setResult({ ok: false, text: r.data.error || t('socialPosts.composer.createFailed') })
      return
    }
    const n = r.data.posts?.length ?? 0
    const waiting = r.data.posts?.some(p => p.approval_status === 'pending')
    // i18n-keys: admin.marketing.socialPosts.composer.result.*
    const done = draft ? (waiting ? 'savedWaiting' : 'saved') : waiting ? 'queuedWaiting' : 'queued'
    setResult({ ok: true, text: t(`socialPosts.composer.result.${done}`, { count: n }) })
    reset()
    onCreated()
  }

  if (!canWrite) return <Banner ok={false}>{t('socialPosts.composer.readOnly')}</Banner>

  return (
    <div className="space-y-4">
      {!canApprove && <Banner ok>{t('socialPosts.composer.needsApprover')}</Banner>}

      <Section title={t('socialPosts.composer.networks')}>
        {!networks ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {PLATFORMS.map(p => (
              <Sk key={p} className="h-10 rounded-lg" />
            ))}
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {PLATFORMS.map(p => {
              const on = connected(p)
              const checked = platforms.includes(p)
              return (
                <label
                  key={p}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${checked ? 'border-accent-500 bg-accent-500/5' : 'border-border-default'} ${on ? 'cursor-pointer' : 'opacity-50'}`}
                >
                  <input type="checkbox" disabled={!on} checked={checked} onChange={() => togglePlatform(p)} />
                  <span className="min-w-0 flex-1">{PLATFORM_LABEL[p]}</span>
                  {!on && (
                    <button type="button" onClick={goAccounts} className="text-xs text-accent-500 hover:underline">
                      {t('socialPosts.accounts.connect')}
                    </button>
                  )}
                </label>
              )
            })}
          </div>
        )}
      </Section>

      <Section title={t('socialPosts.composer.content')}>
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {ecom ? (
              <div>
                <label className={lbl}>{t('socialPosts.composer.service')}</label>
                <ServicePicker services={surface.kind === 'ecom' ? surface.services : []} value={serviceId} onChange={setServiceId} />
              </div>
            ) : (
            <div>
              <label className={lbl}>{t('socialPosts.composer.product')}</label>
              <AdminTypeahead
                type="products"
                value={productName}
                onChange={v => {
                  setProductName(v)
                  if (!v) setProductId('')
                }}
                onSelect={item => {
                  setProductId(item.id)
                  setProductName(item.label)
                }}
                placeholder={t('socialPosts.composer.productSearch')}
                inputClassName={inputCls + ' pe-9'}
              />
            </div>
            )}
            <div>
              <label className={lbl}>{t('socialPosts.library.rules.template')}</label>
              <AdminSelect
                sm
                value=""
                placeholder={templates.length ? t('socialPosts.composer.fillFromTemplate') : t('socialPosts.composer.noTemplates')}
                disabled={!templates.length}
                options={templates.map(tpl => ({ value: tpl.id, label: tpl.name }))}
                onChange={applyTemplate}
              />
            </div>
          </div>

          {productId && (productLoading || product) && (
            <div className="flex flex-wrap items-center gap-3 p-2.5 rounded-lg border border-border-default bg-surface-secondary">
              {productLoading || !product ? (
                <>
                  <Sk className="h-10 w-10 shrink-0 rounded-md" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <Sk className="h-3.5 w-1/2" />
                    <Sk className="h-3 w-1/3" />
                  </div>
                </>
              ) : (
                <>
                  {(() => {
                    const img = (product.product_images || []).find(i => i.is_primary) || product.product_images?.[0]
                    return img?.thumbnail_url || img?.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={img.thumbnail_url || img.image_url}
                        alt=""
                        className="w-10 h-10 rounded-md object-cover border border-border-default shrink-0"
                      />
                    ) : null
                  })()}
                  <div className="min-w-[8rem] flex-1">
                    <p className="text-sm font-medium truncate" title={product.name}>{product.name}</p>
                    <p className="text-xs text-foreground-muted truncate">
                      {cost(product)}
                      {product.stock_status ? ` - ${product.stock_status}` : ''}
                    </p>
                  </div>
                  {!visualOnly && !useAdCard && allImages.length >= 2 && (
                    <Toggle
                      size="sm"
                      checked={useAllImages}
                      onChange={setUseAllImages}
                      label={t('socialPosts.composer.useAllImages', { count: allImages.length })}
                    />
                  )}
                </>
              )}
            </div>
          )}

          {productId && !visualOnly && (
            <div className="flex items-start gap-3 p-2.5 rounded-lg border border-border-default bg-surface-secondary">
              {useAdCard && adCardUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={adCardUrl}
                  alt=""
                  className="w-10 h-[71px] rounded-md object-cover border border-border-default shrink-0"
                />
              )}
              <div className="min-w-0 flex-1">
                <Toggle checked={useAdCard} onChange={toggleAdCard} label={t('socialPosts.composer.adCard.label')} />
                <p className="text-xs text-foreground-muted mt-0.5">
                  {adCardLoading
                    ? t('socialPosts.composer.adCard.generating')
                    : useAdCard
                      ? t('socialPosts.composer.adCard.on')
                      : t('socialPosts.composer.adCard.off')}
                </p>
              </div>
            </div>
          )}

          {showTitle && (
            <div>
              <label className={lbl}>{t('socialPosts.composer.titleLabel')}</label>
              <AIEnrichButton
                fieldLabel="Video / pin title"
                value={title}
                onChange={setTitle}
                scope="social:write"
                maxLength={100}
                write
                context={`Title of a YouTube video or Pinterest pin.${product ? ` Product: ${product.name}.` : service ? ` Service: ${service.name}.` : ''}${caption ? ` Caption: ${caption.slice(0, 300)}` : ''}`}
              >
                <input className={`${inputCls} pe-8`} value={title} onChange={e => setTitle(e.target.value)} />
              </AIEnrichButton>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className={lbl + ' mb-0'}>{t('socialPosts.post.caption')}</label>
              <PostIdeas
                subject={subject}
                onUse={idea => {
                  setCaption(idea.caption)
                  if (idea.hashtags.length) setHashtags(idea.hashtags.join(' '))
                }}
              />
            </div>
            <AIEnrichButton
              fieldLabel="Social media caption"
              value={caption}
              onChange={setCaption}
              scope="social:write"
              context={`${subject ? `${subject} ` : ''}Networks: ${platforms.map(p => PLATFORM_LABEL[p]).join(', ') || 'social media'}.`}
              multiline
            >
              <textarea
                value={caption}
                onChange={e => setCaption(e.target.value)}
                rows={4}
                className={inputCls + ' resize-y pe-8'}
                placeholder={productId ? t('socialPosts.composer.captionBlank') : t('socialPosts.composer.captionWrite')}
              />
            </AIEnrichButton>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className={lbl + ' mb-0'}>{t('socialPosts.post.hashtags')}</label>
              <button
                type="button"
                className="text-xs text-accent-500 hover:underline inline-flex items-center gap-1 disabled:opacity-50"
                disabled={suggesting || (!caption.trim() && !product && !service)}
                onClick={suggest}
              >
                <Hash className="w-3 h-3" /> {suggesting ? t('socialPosts.composer.suggesting') : t('socialPosts.composer.suggest')}
              </button>
            </div>
            <input
              className={inputCls}
              value={hashtags}
              onChange={e => setHashtags(e.target.value)}
              // i18n-ignore
              placeholder="#tools #hardware"
            />
            {suggested.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {suggested.map(tag => {
                  const added = tagList.includes(tag)
                  return (
                    <button
                      key={tag}
                      type="button"
                      disabled={added}
                      onClick={() => addTag(tag)}
                      className="inline-flex max-w-full items-center gap-1 rounded-full border border-border-default px-2 py-0.5 text-xs [overflow-wrap:anywhere] hover:bg-surface-secondary disabled:opacity-40"
                    >
                      {!added && <Plus className="w-3 h-3" />}
                      {tag}
                    </button>
                  )
                })}
                <button
                  type="button"
                  className="text-xs text-accent-500 hover:underline"
                  onClick={() => suggested.forEach(addTag)}
                >
                  {t('socialPosts.composer.addAll')}
                </button>
              </div>
            )}
          </div>

          {platforms.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {platforms.map(p => {
                const lim = netOf(p)?.limits
                if (!lim) return null
                const over = fullText.length > lim.caption
                const tags = hashtagCount(fullText)
                const tagsOver = lim.hashtags != null && tags > lim.hashtags
                const titleOver = lim.title != null && title.length > lim.title
                return (
                  <span
                    key={p}
                    className={`rounded-lg border px-2 py-1 text-xs tabular-nums ${over || tagsOver || titleOver ? 'border-red-500/50 text-red-500' : 'border-border-default text-foreground-muted'}`}
                  >
                    {PLATFORM_LABEL[p]}: {fullText.length}/{lim.caption}
                    {lim.hashtags != null ? `, ${t('socialPosts.composer.limit.hashtags', { used: tags, max: lim.hashtags })}` : ''}
                    {lim.title != null && showTitle ? `, ${t('socialPosts.composer.limit.title', { used: title.length, max: lim.title })}` : ''}
                    {over || tagsOver || titleOver ? ` (${t('socialPosts.composer.limit.shortened')})` : ''}
                  </span>
                )
              })}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={lbl}>{t('socialPosts.post.imageUrl')}</label>
              <ImageUrlInput
                value={imageUrl}
                onChange={setImageUrl}
                className={inputCls}
                placeholder={t('socialPosts.composer.urlOrUpload')}
                // ecom's media stays out of the flagship store's gallery.
                gallery={ecom ? false : undefined}
                ai={{
                  feature: 'social_image',
                  saveToGallery: ecom ? false : undefined,
                  defaultPrompt: product?.name ? `${product.name}, product shot` : service ? `${service.name}: ${service.blurb || 'online store software'}, clean marketing visual` : caption.slice(0, 160),
                  size: platforms.includes('ig_reel')
                    ? ['story', 'portrait', 'square']
                    : ['square', 'portrait', 'landscape', 'story'],
                  referenceImageUrl: allImages[0]?.startsWith('http') ? allImages[0] : undefined,
                }}
              />
            </div>
            <div>
              <label className={lbl}>{t('socialPosts.composer.videoUrl')}</label>
              <VideoUrlInput
                value={videoUrl}
                onChange={setVideoUrl}
                className={inputCls}
                placeholder={t('socialPosts.composer.urlOrUpload')}
                gallery={!ecom}
                ai={
                  platforms.some(p => p === 'ig_reel' || p === 'youtube') && {
                    feature: 'social_video',
                    defaultPrompt: caption.slice(0, 160),
                    imageUrl: imageUrl || undefined,
                    aspect: '9:16',
                  }
                }
              />
            </div>
            <div className="sm:col-span-2">
              <label className={lbl}>{t('socialPosts.post.link')}</label>
              <input
                className={inputCls}
                value={linkUrl}
                onChange={e => setLinkUrl(e.target.value)}
                placeholder={productId ? t('socialPosts.composer.linkBlank') : service ? service.url : 'https://...'}
              />
            </div>
          </div>
        </div>
      </Section>

      {igPlatforms.length > 0 && !ecom && (
        <Section title={t('socialPosts.composer.tagProducts')}>
          <ProductTagPicker
            imageUrl={imageUrl.trim() || undefined}
            tags={productTags}
            onChange={setProductTags}
            reel={!platforms.includes('ig') && platforms.includes('ig_reel')}
          />
        </Section>
      )}

      <Section title={t('socialPosts.composer.when')}>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" checked={when === 'asap'} onChange={() => setWhen('asap')} /> {t('socialPosts.composer.asap')}
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" checked={when === 'at'} onChange={() => setWhen('at')} /> {t('socialPosts.composer.atTime')}
            </label>
            {when === 'at' && (
              <DateTimePicker value={at} onChange={setAt} className="w-full sm:w-64" placeholder={t('socialPosts.composer.pickTime')} />
            )}
          </div>
          {canApprove && (
            <Toggle
              checked={requestApproval}
              onChange={setRequestApproval}
              label={t('socialPosts.composer.askApproval')}
            />
          )}
          {problems.length > 0 && (
            <p className="text-xs text-foreground-muted">
              {problems.map(text => t('socialPosts.composer.problems.sentence', { text })).join(' ')}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={btnPrimary}
              disabled={!!submitting || problems.length > 0}
              onClick={() => submit(false)}
            >
              {submitting === 'post' ? t('socialPosts.composer.queuing') : when === 'at' ? t('socialPosts.post.schedule') : t('socialPosts.composer.post')}
            </button>
            <button
              type="button"
              className={btnGhost}
              disabled={!!submitting || !platforms.length}
              onClick={() => submit(true)}
            >
              {submitting === 'draft' ? tc('status.saving') : t('socialPosts.composer.saveDraft')}
            </button>
            <button type="button" className={btnGhost} onClick={reset}>
              {tc('actions.clear')}
            </button>
          </div>
        </div>
      </Section>
    </div>
  )
}
