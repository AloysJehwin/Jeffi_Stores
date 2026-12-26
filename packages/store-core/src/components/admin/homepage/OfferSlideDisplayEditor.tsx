'use client'

import { useCallback, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import MediaField, { type MediaSize, type MediaValue } from '@/components/admin/media/MediaField'
import AiCopyButton from '@/components/admin/ai/AiCopyButton'
import AIEnrichButton from '@/components/admin/AIEnrichButton'

export interface OfferSlide {
  id: string
  title: string
  subtitle: string | null
  badge_text: string | null
  badge_color: string | null
  cta_label: string | null
  image_url: string | null
  blurhash: string | null
  image_url_card?: string | null
  blurhash_card?: string | null
  video_url?: string | null
  video_url_card?: string | null
  is_active: boolean
  product_count: number
}

interface Slot {
  key: 'card' | 'wide'
  size: MediaSize[]
  image: 'image_url' | 'image_url_card'
  hash: 'blurhash' | 'blurhash_card'
  video: 'video_url' | 'video_url_card'
  /** PATCH body keys. */
  api: { image: string; hash: string; video: string }
  style: string
}

const SLOTS: Slot[] = [
  {
    key: 'card',
    size: ['portrait', 'square'],
    image: 'image_url_card',
    hash: 'blurhash_card',
    video: 'video_url_card',
    api: { image: 'imageUrlCard', hash: 'blurhashCard', video: 'videoUrlCard' },
    style: 'promotional offer card, cinematic studio lighting, dark near-black background, subject in the upper two thirds leaving calm space at the bottom for text, photorealistic',
  },
  {
    key: 'wide',
    size: ['hero', 'wide'],
    image: 'image_url',
    hash: 'blurhash',
    video: 'video_url',
    api: { image: 'imageUrl', hash: 'blurhash', video: 'videoUrl' },
    style: 'promotional offer banner, cinematic studio lighting, dark near-black background, subject toward the right leaving space on the left for text, photorealistic',
  },
]

const copyFields = (badge: string) => [
  { name: 'subtitle', label: 'Short line under the offer title, one concise sentence', type: 'text' as const },
  { name: 'badge_text', label: `Tiny uppercase badge, 1-2 words e.g. ${badge}`, type: 'text' as const },
  { name: 'cta_label', label: 'Button label, 1-3 words e.g. Shop the offer', type: 'text' as const },
]

const INPUT_CLASS =
  'w-full ps-3 pe-9 h-control rounded-lg border border-border-default bg-surface text-sm focus:outline-none focus:ring-2 focus:ring-accent-400 disabled:opacity-60'

const BADGE_COLORS = [
  { value: 'bg-primary-500', color: 'primary', swatch: '#7c3aed' },
  { value: 'bg-accent-500', color: 'accent', swatch: '#84cc16' },
  { value: 'bg-red-500', color: 'red', swatch: '#ef4444' },
  { value: 'bg-blue-600', color: 'blue', swatch: '#2563eb' },
  { value: 'bg-emerald-600', color: 'emerald', swatch: '#059669' },
  { value: 'bg-orange-600', color: 'orange', swatch: '#ea580c' },
  { value: 'bg-purple-600', color: 'purple', swatch: '#9333ea' },
  { value: 'bg-rose-600', color: 'rose', swatch: '#e11d48' },
]

export default function OfferSlideDisplayEditor({
  offer,
  onChange,
}: {
  offer: OfferSlide
  onChange: (patch: Partial<OfferSlide>) => void
}) {
  const t = useTranslations('admin.core')
  const { showToast } = useToast()
  const canWrite = useCanWrite('coupons:write')
  const storeName = useStoreConfig().identity.name || 'an online store'
  // The AI's example, which it may take over as it stands.
  const badge = useStoreIsIndia() ? 'Diwali' : 'Summer'
  const [saving, setSaving] = useState(false)
  const aiContext = `Homepage offer card for "${offer.title}" at ${storeName}.`

  const save = useCallback(
    async (patch: Partial<Record<string, unknown>>) => {
      setSaving(true)
      try {
        const res = await fetch(`/api/admin/product-offers/${offer.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(patch),
        })
        if (!res.ok) showToast(t('homepage.offerDisplay.saveFailed'), 'error')
      } catch {
        showToast(t('homepage.offerDisplay.saveFailed'), 'error')
      } finally {
        setSaving(false)
      }
    },
    [offer.id, showToast, t]
  )

  // The image route saves as it uploads (and keeps GIFs); gallery, AI and video picks save through PATCH.
  const uploader = (field: Slot['image']) => async (file: File) => {
    const form = new FormData()
    form.append('file', file)
    form.append('field', field)
    const res = await fetch(`/api/admin/product-offers/${offer.id}/image`, { method: 'POST', body: form, credentials: 'include' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.url) throw new Error(data.error || t('homepage.offerDisplay.uploadFailed'))
    return { url: data.url as string, blurhash: (data.blurhash as string | null) ?? null }
  }

  function fillCopy(v: Record<string, string>) {
    const patch: Partial<OfferSlide> = {}
    if (v.subtitle) patch.subtitle = v.subtitle
    if (v.badge_text) patch.badge_text = v.badge_text
    if (v.cta_label) patch.cta_label = v.cta_label
    onChange(patch)
    save({ subtitle: patch.subtitle, badgeText: patch.badge_text, ctaLabel: patch.cta_label })
  }

  function setMedia(slot: Slot, next: MediaValue) {
    const video = next.video ?? null
    onChange({ [slot.image]: next.image, [slot.hash]: next.blurhash ?? null, [slot.video]: video })
    save({ [slot.api.image]: next.image, [slot.api.hash]: next.blurhash ?? null, [slot.api.video]: video })
  }

  return (
    <div className="mt-2 rounded-lg border border-border-default bg-surface-secondary/30 p-3 space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{t('homepage.offerDisplay.title')}</span>
        {saving && <span className="text-[10px] text-foreground-muted">{t('homepage.offerDisplay.saving')}</span>}
      </div>

      <div className="space-y-4">
        {SLOTS.map(slot => (
          <MediaField
            key={slot.key}
            // i18n-keys: admin.core.homepage.offerDisplay.media.*
            label={t(`homepage.offerDisplay.media.${slot.key}`)}
            // i18n-keys: admin.core.homepage.offerDisplay.hint.*
            hint={t(`homepage.offerDisplay.hint.${slot.key}`)}
            value={{ image: offer[slot.image] ?? null, blurhash: offer[slot.hash] ?? null, video: offer[slot.video] ?? null }}
            onChange={next => setMedia(slot, next)}
            size={slot.size}
            aiFeature="offer_image"
            videoFeature="offer_video"
            allowVideo
            scope="coupons:write"
            uploadImage={uploader(slot.image)}
            defaultPrompt={`${offer.title} offer at ${storeName}, ${slot.style}`}
            usageRef={offer.id}
          />
        ))}
        {!offer.image_url_card && offer.image_url && (
          <p className="text-[11px] text-foreground-muted">{t('homepage.offerDisplay.noCardNote')}</p>
        )}
      </div>

      <AiCopyButton
        scope="coupons:write"
        context={aiContext}
        defaultBrief={offer.title}
        fields={copyFields(badge)}
        onFill={fillCopy}
      />

      <div>
        <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('homepage.offerDisplay.cardCopy')}</label>
        <AIEnrichButton
          fieldLabel="Offer card subtitle"
          value={offer.subtitle ?? ''}
          onChange={v => {
            onChange({ subtitle: v })
            save({ subtitle: v || null })
          }}
          scope="coupons:write"
          maxLength={500}
          write
          context={`${aiContext} A short line under the offer title, one concise sentence.`}
        >
          <input
            type="text"
            value={offer.subtitle ?? ''}
            onChange={e => onChange({ subtitle: e.target.value })}
            onBlur={e => save({ subtitle: e.target.value || null })}
            placeholder={t('homepage.offerDisplay.subtitlePlaceholder')}
            disabled={!canWrite}
            className={INPUT_CLASS}
          />
        </AIEnrichButton>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('homepage.offerDisplay.badgeText')}</label>
          <AIEnrichButton
            fieldLabel="Offer card badge"
            value={offer.badge_text ?? ''}
            onChange={v => {
              onChange({ badge_text: v })
              save({ badgeText: v || null })
            }}
            scope="coupons:write"
            maxLength={100}
            write
            context={`${aiContext} A tiny uppercase badge, 1-2 words, e.g. ${badge}.`}
          >
            <input
              type="text"
              value={offer.badge_text ?? ''}
              onChange={e => onChange({ badge_text: e.target.value })}
              onBlur={e => save({ badgeText: e.target.value || null })}
              placeholder={t('homepage.offerDisplay.badgePlaceholder')}
              disabled={!canWrite}
              className={INPUT_CLASS}
            />
          </AIEnrichButton>
        </div>
        <div>
          <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('homepage.offerDisplay.badgeColor')}</label>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {BADGE_COLORS.map(c => (
              <button
                key={c.value}
                type="button"
                // i18n-keys: admin.core.homepage.colors.*
                title={t(`homepage.colors.${c.color}`)}
                aria-label={t(`homepage.colors.${c.color}`)}
                aria-pressed={offer.badge_color === c.value}
                onClick={() => {
                  onChange({ badge_color: c.value })
                  save({ badgeColor: c.value })
                }}
                disabled={!canWrite}
                className={`w-6 h-6 max-md:w-control max-md:h-control rounded-full border-2 transition-all disabled:opacity-60 ${offer.badge_color === c.value ? 'border-foreground scale-110' : 'border-transparent'}`}
                style={{ background: c.swatch }}
              />
            ))}
          </div>
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('homepage.offerDisplay.ctaLabel')}</label>
        <AIEnrichButton
          fieldLabel="Offer card button label"
          value={offer.cta_label ?? ''}
          onChange={v => {
            onChange({ cta_label: v })
            save({ ctaLabel: v || null })
          }}
          scope="coupons:write"
          format="label"
          maxLength={100}
          write
          context={aiContext}
        >
          <input
            type="text"
            value={offer.cta_label ?? ''}
            onChange={e => onChange({ cta_label: e.target.value })}
            onBlur={e => save({ ctaLabel: e.target.value || null })}
            placeholder={t('homepage.offerDisplay.ctaPlaceholder')}
            disabled={!canWrite}
            className={INPUT_CLASS}
          />
        </AIEnrichButton>
      </div>
    </div>
  )
}
