'use client'

import { useState, useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import AdminSelect from '@/components/admin/AdminSelect'
import AdminImage from '@/components/admin/AdminImage'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import Toggle from '@/components/ui/Toggle'
import { useCanWrite, RequireWrite, RequireAi } from '@/contexts/AdminScopesContext'
import MediaField from '@/components/admin/media/MediaField'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { signLabel } from '@/components/admin/kit/format'
import { notifyHomepageDraftChanged } from '@/components/admin/homepage/draft-events'
import { useHomepageLock } from '@/components/admin/homepage/HomepageLock'
import { LockedFieldset } from '@/components/admin/kit'
import { rowAudience, type HomepageAudience, type HomepageSurface } from '@/lib/catalog/homepage-sections'

export interface HeroSlideRow {
  id: string
  title: string
  subtitle: string | null
  badge_text: string | null
  badge_color: string | null
  image_url: string | null
  image_url_mobile: string | null
  blurhash?: string | null
  blurhash_mobile?: string | null
  video_url?: string | null
  cta_label: string | null
  cta_url: string | null
  filter_category: string | null
  filter_brand: string | null
  filter_grade: string | null
  filter_material: string | null
  filter_min_price: number | null
  filter_max_price: number | null
  filter_in_stock: boolean
  filter_on_sale: boolean
  display_order: number
  is_active: boolean
  surface?: HomepageSurface | null
  audience?: HomepageAudience | null
}

interface Option {
  value: string
  label: string
}

interface Props {
  initialSlides: HeroSlideRow[]
  /** Which layout the slides belong to; new slides are created on it. */
  surface?: HomepageSurface
  /** Which homepage the slides belong to: the store's or the business homepage. */
  audience?: HomepageAudience
  categoryOptions: Option[]
  brandOptions: Option[]
  gradeOptions: Option[]
  materialOptions: Option[]
}

const BADGE_COLORS = [
  { value: 'bg-primary-500', color: 'primary', swatch: '#7c3aed' },
  { value: 'bg-accent-500', color: 'accent', swatch: '#84cc16' },
  { value: 'bg-red-500', color: 'red', swatch: '#ef4444' },
  { value: 'bg-blue-600', color: 'blue', swatch: '#2563eb' },
  { value: 'bg-emerald-600', color: 'emerald', swatch: '#059669' },
  { value: 'bg-orange-600', color: 'orange', swatch: '#ea580c' },
  { value: 'bg-purple-600', color: 'purple', swatch: '#9333ea' },
  { value: 'bg-rose-600', color: 'rose', swatch: '#e11d48' },
  { value: 'bg-teal-600', color: 'teal', swatch: '#0d9488' },
  { value: 'bg-yellow-600', color: 'yellow', swatch: '#ca8a04' },
]

function buildPreviewHref(s: Partial<HeroSlideRow>): string {
  if (s.cta_url && s.cta_url.trim()) return s.cta_url.trim()
  const p = new URLSearchParams()
  if (s.filter_category) p.set('category', s.filter_category)
  if (s.filter_brand) p.set('brand', s.filter_brand)
  if (s.filter_grade) p.set('grade', s.filter_grade)
  if (s.filter_material) p.set('material', s.filter_material)
  if (s.filter_min_price != null) p.set('minPrice', String(s.filter_min_price))
  if (s.filter_max_price != null) p.set('maxPrice', String(s.filter_max_price))
  if (s.filter_in_stock) p.set('inStock', '1')
  if (s.filter_on_sale) p.set('onSale', '1')
  const qs = p.toString()
  return `/products${qs ? `?${qs}` : ''}`
}

function SlideCard({
  slide,
  categoryOptions,
  brandOptions,
  gradeOptions,
  materialOptions,
  canWrite,
  onChange,
  onDelete,
}: {
  slide: HeroSlideRow
  categoryOptions: Option[]
  brandOptions: Option[]
  gradeOptions: Option[]
  materialOptions: Option[]
  canWrite: boolean
  onChange: (patch: Partial<HeroSlideRow>) => void
  onDelete: () => void
}) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const { showToast } = useToast()
  const homepage = useHomepageLock()
  const [saving, setSaving] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [aiPrompt, setAiPrompt] = useState('')
  const [generating, setGenerating] = useState(false)
  const [generatingAll, setGeneratingAll] = useState(false)
  const storeName = useStoreConfig().identity.name || 'an online store'
  const currency = useStoreConfig().region?.currency

  // Debounced-ish save: persist a field to the server
  const save = useCallback(
    async (patch: Partial<Record<string, unknown>>) => {
      setSaving(true)
      try {
        const res = await fetch(`/api/admin/hero-slides/${slide.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...homepage.headers() },
          credentials: 'include',
          body: JSON.stringify(patch),
        })
        if (!res.ok) {
          if (!(await homepage.locked(res))) showToast(t('homepage.hero.saveFailed'), 'error')
          return
        }
        notifyHomepageDraftChanged()
      } catch {
        showToast(t('homepage.hero.saveFailed'), 'error')
      } finally {
        setSaving(false)
      }
    },
    [slide.id, showToast, homepage, t]
  )

  // The image route saves to the draft as it uploads (and keeps GIFs); gallery, AI and video picks save through PATCH.
  const uploader = (target: 'image_url' | 'image_url_mobile') => async (file: File) => {
    const form = new FormData()
    form.append('file', file)
    form.append('field', target)
    const res = await fetch(`/api/admin/hero-slides/${slide.id}/image`, { method: 'POST', body: form, credentials: 'include', headers: homepage.headers() })
    if (await homepage.locked(res)) throw new Error(t('homepage.lock.taken'))
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.url) throw new Error(data.error || t('homepage.hero.uploadFailed'))
    notifyHomepageDraftChanged()
    return { url: data.url as string, blurhash: (data.blurhash as string | null) ?? null }
  }

  async function generateImage(promptOverride?: string) {
    const prompt = (promptOverride ?? aiPrompt).trim()
    if (!prompt || generating) return
    setGenerating(true)
    try {
      const res = await fetch(`/api/admin/hero-slides/${slide.id}/generate-image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...homepage.headers() },
        credentials: 'include',
        body: JSON.stringify({ prompt, field: 'image_url' }),
      })
      if (await homepage.locked(res)) return
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.url) {
        onChange({ image_url: data.url, blurhash: data.blurhash ?? null })
        showToast(t('homepage.hero.imageGenerated'), 'success')
        notifyHomepageDraftChanged()
      } else showToast(data.error || t('homepage.hero.imageFailed'), 'error')
    } catch {
      showToast(t('homepage.hero.imageFailed'), 'error')
    } finally {
      setGenerating(false)
    }
  }

  // Generate ALL fields from one scenario: text via ai-fill-form, then the image.
  async function generateAll() {
    const scenario = aiPrompt.trim()
    if (!scenario || generatingAll || generating) return
    setGeneratingAll(true)
    try {
      // 1. Text fields (title, subtitle, badge) in one AI call
      const res = await fetch('/api/admin/ai-fill-form', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          scenario: `Homepage hero banner slide for ${storeName}. Scenario: ${scenario}`,
          fields: [
            { name: 'title', label: 'Hero title (1-3 punchy words)', type: 'text' },
            { name: 'subtitle', label: 'Supporting line, one concise sentence', type: 'text' },
            { name: 'badge_text', label: 'Tiny uppercase promo badge, 1-2 words e.g. New Arrivals', type: 'text' },
          ],
          scope: 'settings:write',
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.fields) {
        const f = data.fields as Record<string, unknown>
        const patch: Partial<HeroSlideRow> = {}
        const savePatch: Record<string, unknown> = {}
        if (typeof f.title === 'string' && f.title.trim()) {
          patch.title = f.title.trim()
          savePatch.title = f.title.trim()
        }
        if (typeof f.subtitle === 'string' && f.subtitle.trim()) {
          patch.subtitle = f.subtitle.trim()
          savePatch.subtitle = f.subtitle.trim()
        }
        if (typeof f.badge_text === 'string' && f.badge_text.trim()) {
          patch.badge_text = f.badge_text.trim()
          savePatch.badgeText = f.badge_text.trim()
        }
        if (Object.keys(patch).length) {
          onChange(patch)
          await save(savePatch)
        }
        showToast(t('homepage.hero.textGenerated'), 'success')
      } else {
        showToast(data.error || t('homepage.hero.textFailed'), 'error')
      }
    } catch {
      showToast(t('homepage.hero.textFailed'), 'error')
    } finally {
      setGeneratingAll(false)
    }
    // 2. Image (uses the same scenario)
    await generateImage(scenario)
  }

  function field(patch: Partial<HeroSlideRow>, savePatch: Partial<Record<string, unknown>>) {
    onChange(patch)
    save(savePatch)
  }

  const href = buildPreviewHref(slide)

  return (
    <div
      className={`rounded-xl border overflow-hidden transition-colors ${slide.is_active ? 'border-border-default bg-surface-elevated' : 'border-dashed border-border-strong bg-surface-secondary/30'}`}
    >
      {/* Header row — controls stay fully opaque even when the slide is hidden */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-border-default">
        {/* Thumbnail (dimmed when hidden) */}
        <div
          className={`w-16 h-10 rounded-lg bg-surface-secondary border border-border-default overflow-hidden shrink-0 ${slide.is_active ? '' : 'opacity-40 grayscale'}`}
        >
          {slide.image_url ? (
            <AdminImage src={slide.image_url} alt="" blurhash={slide.blurhash} className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-foreground-muted/40 text-[10px]">
              {t('homepage.hero.noImage')}
            </div>
          )}
        </div>
        <div className={`flex-1 min-w-0 ${slide.is_active ? '' : 'opacity-60'}`}>
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-foreground truncate" title={slide.title || t('homepage.hero.untitled')}>{slide.title || t('homepage.hero.untitled')}</p>
            {!slide.is_active && (
              <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-surface-secondary text-foreground-muted border border-border-default">
                {t('homepage.hero.hidden')}
              </span>
            )}
          </div>
          <p className="text-[11px] text-foreground-muted truncate" title={href}>{href}</p>
        </div>
        {saving && <span className="text-[10px] text-foreground-muted">{t('homepage.hero.saving')}</span>}
        {/* Active toggle — shared admin Toggle component */}
        <div
          className="shrink-0"
          title={slide.is_active ? t('homepage.hero.activeTitle') : t('homepage.hero.hiddenTitle')}
        >
          <Toggle
            checked={slide.is_active}
            onChange={next => field({ is_active: next }, { isActive: next })}
            disabled={!canWrite}
          />
        </div>
        <button
          type="button"
          onClick={() => setExpanded(v => !v)}
          aria-label={tc('actions.edit')}
          aria-expanded={expanded}
          className="relative hit-44 p-1.5 rounded-lg hover:bg-surface-secondary text-foreground-muted shrink-0"
        >
          <svg
            viewBox="0 0 20 20"
            className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path d="M6 8l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>

      {expanded && (
        <LockedFieldset readOnly={!canWrite} className="p-4 space-y-4">
          {/* Media: desktop banner (image or video) and the optional mobile image */}
          <div className="space-y-4">
            <MediaField
              label={t('homepage.hero.bannerDesktop')}
              hint={t('homepage.hero.bannerDesktopHint')}
              value={{ image: slide.image_url, blurhash: slide.blurhash ?? null, video: slide.video_url ?? null }}
              onChange={next =>
                field(
                  { image_url: next.image, blurhash: next.blurhash ?? null, video_url: next.video ?? null },
                  { imageUrl: next.image, blurhash: next.blurhash ?? null, videoUrl: next.video ?? null }
                )
              }
              size={['hero', 'wide']}
              aiFeature="hero_image"
              videoFeature="homepage_video"
              allowVideo
              scope="settings:write"
              uploadImage={uploader('image_url')}
              defaultPrompt={aiPrompt || slide.title || ''}
              usageRef={slide.id}
              disabled={!canWrite}
            />
            {/* The storefront swaps to this below 1024px. Optional: it falls back to the desktop
                image, which crops badly on a narrow screen. */}
            <MediaField
              label={t('homepage.hero.bannerMobile')}
              hint={slide.image_url_mobile ? t('homepage.hero.bannerMobileHint') : t('homepage.hero.bannerMobileFallbackHint')}
              value={{ image: slide.image_url_mobile, blurhash: slide.blurhash_mobile ?? null }}
              onChange={next =>
                field(
                  { image_url_mobile: next.image, blurhash_mobile: next.blurhash ?? null },
                  { imageUrlMobile: next.image, blurhashMobile: next.blurhash ?? null }
                )
              }
              size={['portrait', 'story']}
              aiFeature="hero_image"
              scope="settings:write"
              uploadImage={uploader('image_url_mobile')}
              defaultPrompt={aiPrompt || slide.title || ''}
              usageRef={slide.id}
              disabled={!canWrite}
            />
            {/* AI generation: one scenario fills the copy and the desktop image */}
            <RequireAi scope="settings:write">
              <div className="rounded-lg border border-violet-200 dark:border-violet-800/50 bg-violet-50 dark:bg-violet-900/10 p-3">
                <div className="flex flex-wrap items-center gap-1.5 mb-2">
                  <svg
                    viewBox="0 0 24 24"
                    className="w-4 h-4 shrink-0 text-violet-500"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.8}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z"
                    />
                  </svg>
                  <span className="text-xs font-semibold text-violet-700 dark:text-violet-300">{t('homepage.hero.generateWithAi')}</span>
                  <span className="text-[11px] text-violet-500 dark:text-violet-400">
                    {t('homepage.hero.aiIntro')}
                  </span>
                </div>
                <textarea
                  value={aiPrompt}
                  onChange={e => setAiPrompt(e.target.value)}
                  rows={2}
                  placeholder={t('homepage.hero.aiPlaceholder')}
                  className="w-full px-3 py-2 rounded-lg border border-violet-200 dark:border-violet-700 bg-surface text-sm resize-none focus:outline-none focus:ring-2 focus:ring-violet-400"
                />
                <button
                  type="button"
                  onClick={generateAll}
                  disabled={generatingAll || generating || !aiPrompt.trim() || !canWrite}
                  className="mt-2 w-full h-control rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {generatingAll || generating ? (
                    <>
                      <span className="animate-spin w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full" />{' '}
                      {generatingAll ? t('homepage.hero.writingCopy') : t('homepage.hero.creatingImage')}
                    </>
                  ) : (
                    t('homepage.hero.generateAll')
                  )}
                </button>
                <p className="mt-1.5 text-[11px] text-violet-500/80 dark:text-violet-400/80">
                  {t('homepage.hero.generationSlow')}
                </p>
              </div>
            </RequireAi>
          </div>

          {/* Title + Subtitle */}
          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('homepage.hero.title')}</label>
              <AIEnrichButton
                fieldLabel="Hero slide title"
                value={slide.title}
                scope="settings:write"
                maxLength={255}
                write
                context={`Homepage hero banner for the ${slide.filter_category || 'store'} category. Keep it punchy, 1-3 words.`}
                onChange={v => field({ title: v }, { title: v })}
              >
                <input
                  type="text"
                  value={slide.title}
                  onChange={e => onChange({ title: e.target.value })}
                  onBlur={e => save({ title: e.target.value })}
                  disabled={!canWrite}
                  className="w-full pe-9 px-3 h-control rounded-lg border border-border-default bg-surface text-sm focus:outline-none focus:ring-2 focus:ring-accent-400 disabled:opacity-60"
                />
              </AIEnrichButton>
            </div>
            <div>
              <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('homepage.hero.subtitle')}</label>
              <AIEnrichButton
                fieldLabel="Hero slide subtitle"
                value={slide.subtitle ?? ''}
                scope="settings:write"
                maxLength={500}
                write
                context={`Short supporting line under the hero title "${slide.title}" for the ${slide.filter_category || 'store'} category. One concise sentence.`}
                onChange={v => field({ subtitle: v }, { subtitle: v })}
              >
                <input
                  type="text"
                  value={slide.subtitle ?? ''}
                  onChange={e => onChange({ subtitle: e.target.value })}
                  onBlur={e => save({ subtitle: e.target.value })}
                  disabled={!canWrite}
                  className="w-full pe-9 px-3 h-control rounded-lg border border-border-default bg-surface text-sm focus:outline-none focus:ring-2 focus:ring-accent-400 disabled:opacity-60"
                />
              </AIEnrichButton>
            </div>
          </div>

          {/* Badge */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('homepage.hero.badgeText')}</label>
              <AIEnrichButton
                fieldLabel="Hero slide badge"
                value={slide.badge_text ?? ''}
                scope="settings:write"
                maxLength={100}
                write
                context={`Tiny uppercase promo badge (1-2 words) for the ${slide.filter_category || 'store'} hero slide, e.g. "New Arrivals", "Top Picks".`}
                onChange={v => field({ badge_text: v }, { badgeText: v })}
              >
                <input
                  type="text"
                  value={slide.badge_text ?? ''}
                  onChange={e => onChange({ badge_text: e.target.value })}
                  onBlur={e => save({ badgeText: e.target.value })}
                  placeholder={t('homepage.hero.badgePlaceholder')}
                  disabled={!canWrite}
                  className="w-full pe-9 px-3 h-control rounded-lg border border-border-default bg-surface text-sm focus:outline-none focus:ring-2 focus:ring-accent-400 disabled:opacity-60"
                />
              </AIEnrichButton>
            </div>
            <div>
              <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('homepage.hero.badgeColor')}</label>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {BADGE_COLORS.map(c => (
                  <button
                    key={c.value}
                    type="button"
                    // i18n-keys: admin.core.homepage.colors.*
                    title={t(`homepage.colors.${c.color}`)}
                    aria-label={t(`homepage.colors.${c.color}`)}
                    aria-pressed={slide.badge_color === c.value}
                    onClick={() => field({ badge_color: c.value }, { badgeColor: c.value })}
                    disabled={!canWrite}
                    className={`w-6 h-6 max-md:w-control max-md:h-control rounded-full border-2 transition-all disabled:opacity-60 ${slide.badge_color === c.value ? 'border-foreground scale-110' : 'border-transparent'}`}
                    style={{ background: c.swatch }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* CTA target — filters OR manual URL */}
          <div className="rounded-lg border border-border-default p-3 space-y-3">
            <p className="text-xs font-semibold text-foreground">{t('homepage.hero.linkTitle')}</p>
            <p className="text-[11px] text-foreground-muted -mt-2">
              {t.rich('homepage.hero.linkHelp', { code: chunks => <code>{chunks}</code> })}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-foreground-muted mb-1">{t('homepage.hero.category')}</label>
                <AdminSelect
                  value={slide.filter_category ?? ''}
                  placeholder={t('homepage.hero.any')}
                  options={[{ value: '', label: t('homepage.hero.any') }, ...categoryOptions]}
                  disabled={!canWrite}
                  onChange={v => field({ filter_category: v || null }, { filterCategory: v || null })}
                />
              </div>
              <div>
                <label className="block text-[11px] text-foreground-muted mb-1">{t('homepage.hero.brand')}</label>
                <AdminSelect
                  value={slide.filter_brand ?? ''}
                  placeholder={t('homepage.hero.any')}
                  options={[{ value: '', label: t('homepage.hero.any') }, ...brandOptions]}
                  disabled={!canWrite}
                  onChange={v => field({ filter_brand: v || null }, { filterBrand: v || null })}
                />
              </div>
              <div>
                <label className="block text-[11px] text-foreground-muted mb-1">{t('homepage.hero.grade')}</label>
                <AdminSelect
                  value={slide.filter_grade ?? ''}
                  placeholder={t('homepage.hero.any')}
                  options={[{ value: '', label: t('homepage.hero.any') }, ...gradeOptions]}
                  disabled={!canWrite}
                  onChange={v => field({ filter_grade: v || null }, { filterGrade: v || null })}
                />
              </div>
              <div>
                <label className="block text-[11px] text-foreground-muted mb-1">{t('homepage.hero.material')}</label>
                <AdminSelect
                  value={slide.filter_material ?? ''}
                  placeholder={t('homepage.hero.any')}
                  options={[{ value: '', label: t('homepage.hero.any') }, ...materialOptions]}
                  disabled={!canWrite}
                  onChange={v => field({ filter_material: v || null }, { filterMaterial: v || null })}
                />
              </div>
              <div>
                <label className="block text-[11px] text-foreground-muted mb-1">{signLabel(t('homepage.hero.minPrice'), currency)}</label>
                <input
                  type="number"
                  defaultValue={slide.filter_min_price ?? ''}
                  onBlur={e =>
                    field(
                      { filter_min_price: e.target.value ? Number(e.target.value) : null },
                      { filterMinPrice: e.target.value ? Number(e.target.value) : null }
                    )
                  }
                  disabled={!canWrite}
                  className="w-full px-3 h-control rounded-lg border border-border-default bg-surface text-sm focus:outline-none focus:ring-2 focus:ring-accent-400 disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-[11px] text-foreground-muted mb-1">{signLabel(t('homepage.hero.maxPrice'), currency)}</label>
                <input
                  type="number"
                  defaultValue={slide.filter_max_price ?? ''}
                  onBlur={e =>
                    field(
                      { filter_max_price: e.target.value ? Number(e.target.value) : null },
                      { filterMaxPrice: e.target.value ? Number(e.target.value) : null }
                    )
                  }
                  disabled={!canWrite}
                  className="w-full px-3 h-control rounded-lg border border-border-default bg-surface text-sm focus:outline-none focus:ring-2 focus:ring-accent-400 disabled:opacity-60"
                />
              </div>
            </div>

            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 max-md:min-h-11 text-xs text-foreground-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={slide.filter_in_stock}
                  onChange={e => field({ filter_in_stock: e.target.checked }, { filterInStock: e.target.checked })}
                  disabled={!canWrite}
                  className="rounded border-border-strong text-accent-500 focus:ring-accent-400"
                />
                {t('homepage.hero.inStockOnly')}
              </label>
              <label className="flex items-center gap-2 max-md:min-h-11 text-xs text-foreground-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={slide.filter_on_sale}
                  onChange={e => field({ filter_on_sale: e.target.checked }, { filterOnSale: e.target.checked })}
                  disabled={!canWrite}
                  className="rounded border-border-strong text-accent-500 focus:ring-accent-400"
                />
                {t('homepage.hero.onSale')}
              </label>
            </div>

            <div>
              <label className="block text-[11px] text-foreground-muted mb-1">{t('homepage.hero.manualUrl')}</label>
              <input
                type="text"
                defaultValue={slide.cta_url ?? ''}
                placeholder={t('homepage.hero.manualUrlPlaceholder')}
                onBlur={e => field({ cta_url: e.target.value || null }, { ctaUrl: e.target.value || null })}
                disabled={!canWrite}
                className="w-full px-3 h-control rounded-lg border border-border-default bg-surface text-sm focus:outline-none focus:ring-2 focus:ring-accent-400 disabled:opacity-60"
              />
            </div>

            <p className="text-[11px] text-foreground-muted">
              {t.rich('homepage.hero.linksTo', {
                href,
                path: chunks => <span className="font-mono text-accent-600 dark:text-accent-400 [overflow-wrap:anywhere]">{chunks}</span>,
              })}
            </p>
          </div>

          {/* Delete */}
          <RequireWrite scope="settings:write">
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={onDelete}
                className="px-3 h-control-sm whitespace-nowrap rounded-lg text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
              >
                {t('homepage.hero.deleteSlide')}
              </button>
            </div>
          </RequireWrite>
        </LockedFieldset>
      )}
    </div>
  )
}

export default function HeroSlideManager({
  initialSlides,
  surface = 'web',
  audience = 'store',
  categoryOptions,
  brandOptions,
  gradeOptions,
  materialOptions,
}: Props) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const { showToast, showConfirm } = useToast()
  const homepage = useHomepageLock()
  // Read-only while another admin holds the homepage draft.
  const canWrite = useCanWrite('settings:write') && !homepage.readOnly
  const [slides, setSlides] = useState<HeroSlideRow[]>(() => initialSlides.filter(s => rowAudience(s) === audience))
  const [creating, setCreating] = useState(false)

  async function addSlide() {
    setCreating(true)
    try {
      const res = await fetch('/api/admin/hero-slides', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...homepage.headers() },
        credentials: 'include',
        body: JSON.stringify({ title: 'New slide', badgeColor: 'bg-primary-500', surface, audience }),
      })
      if (await homepage.locked(res)) return
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.slide) {
        setSlides(prev => [...prev, data.slide])
        showToast(t('homepage.hero.added'), 'success')
        notifyHomepageDraftChanged()
      } else showToast(data.error || t('homepage.hero.addFailed'), 'error')
    } catch {
      showToast(t('homepage.hero.addFailed'), 'error')
    } finally {
      setCreating(false)
    }
  }

  function patchSlide(id: string, patch: Partial<HeroSlideRow>) {
    setSlides(prev => prev.map(s => (s.id === id ? { ...s, ...patch } : s)))
  }

  function deleteSlide(id: string) {
    showConfirm({
      title: t('homepage.hero.deleteTitle'),
      message: t('homepage.hero.deleteMessage'),
      confirmText: tc('actions.delete'),
      cancelText: tc('actions.cancel'),
      type: 'danger',
      onConfirm: async () => {
        const res = await fetch(`/api/admin/hero-slides/${id}`, { method: 'DELETE', credentials: 'include', headers: homepage.headers() })
        if (res.ok) {
          setSlides(prev => prev.filter(s => s.id !== id))
          showToast(t('homepage.hero.removed'), 'success')
          notifyHomepageDraftChanged()
        } else if (!(await homepage.locked(res))) showToast(t('homepage.hero.deleteFailed'), 'error')
      },
    })
  }

  async function move(id: string, dir: -1 | 1) {
    const idx = slides.findIndex(s => s.id === id)
    const target = idx + dir
    if (target < 0 || target >= slides.length) return
    const next = [...slides]
    ;[next[idx], next[target]] = [next[target], next[idx]]
    setSlides(next)
    const res = await fetch('/api/admin/hero-slides', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...homepage.headers() },
      credentials: 'include',
      body: JSON.stringify({ order: next.map(s => s.id) }),
    }).catch(() => null)
    if (res?.ok) notifyHomepageDraftChanged()
    else if (res && (await homepage.locked(res))) setSlides(slides)
  }

  return (
    <div className="space-y-3">
      {slides.length === 0 && (
        <p className="text-sm text-foreground-muted py-4 text-center">{t('homepage.hero.empty')}</p>
      )}
      {slides.map((slide, i) => (
        <div key={slide.id} className="flex items-start gap-2">
          {/* Reorder controls */}
          <RequireWrite scope="settings:write">
            <LockedFieldset readOnly={!canWrite} className="flex flex-col gap-1 pt-3 max-md:pt-0">
              <button
                type="button"
                onClick={() => move(slide.id, -1)}
                disabled={i === 0}
                className="p-0.5 max-md:p-2 rounded text-foreground-muted hover:text-foreground disabled:opacity-30"
                title={t('homepage.hero.moveUp')}
                aria-label={t('homepage.hero.moveUp')}
              >
                <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path d="M4 10l4-4 4 4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => move(slide.id, 1)}
                disabled={i === slides.length - 1}
                className="p-0.5 max-md:p-2 rounded text-foreground-muted hover:text-foreground disabled:opacity-30"
                title={t('homepage.hero.moveDown')}
                aria-label={t('homepage.hero.moveDown')}
              >
                <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </LockedFieldset>
          </RequireWrite>
          <div className="flex-1 min-w-0">
            <SlideCard
              slide={slide}
              categoryOptions={categoryOptions}
              brandOptions={brandOptions}
              gradeOptions={gradeOptions}
              materialOptions={materialOptions}
              canWrite={canWrite}
              onChange={patch => patchSlide(slide.id, patch)}
              onDelete={() => deleteSlide(slide.id)}
            />
          </div>
        </div>
      ))}
      <RequireWrite scope="settings:write">
        <button
          type="button"
          onClick={addSlide}
          disabled={creating || !canWrite}
          className="w-full py-2.5 max-md:py-1.5 max-md:min-h-control rounded-xl border-2 border-dashed border-border-default text-sm font-medium text-foreground-secondary hover:border-accent-400 hover:text-accent-600 dark:hover:text-accent-400 transition-colors disabled:opacity-50"
        >
          {creating ? t('homepage.hero.adding') : t('homepage.hero.addSlide')}
        </button>
      </RequireWrite>
    </div>
  )
}
