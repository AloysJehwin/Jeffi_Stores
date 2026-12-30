'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { SelectOption } from '@/components/admin/AdminSelect'
import AiCopyButton from '@/components/admin/ai/AiCopyButton'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { MAX_SLIDES, safeHref, slidesConfig } from '@/lib/catalog/homepage-sections'
import {
  Grid,
  HeadingFields,
  Note,
  NumberField,
  Select,
  ToggleField,
  useSectionBinding,
  type EditorProps,
} from './fields'
import ProductPickerField from './ProductPickerField'
import TileListEditor, { readTiles, type Tile, type TileField } from './TileListEditor'

const LAYOUTS = ['cards', 'banner', 'rail', 'fade']
const ASPECTS = [
  { value: '4:5', name: 'portrait' },
  { value: '1:1', name: 'square' },
  { value: '16:9', name: 'wide' },
]
const KINDS = ['offer', 'category', 'product', 'custom']
const MOTIONS = ['none', 'kenburns', 'parallax', 'reveal']
const MAX_SECONDS = 20

const REF_KEY: Record<string, string> = { offer: 'offerId', category: 'categoryId', product: 'productId' }
const CUSTOM_KEYS = ['image', 'video', 'imageCard', 'videoCard', 'eyebrow', 'title', 'sub', 'ctaLabel', 'url', 'motion']
const COPY_FIELDS = [
  { name: 'eyebrow', label: 'Tiny label above the title, 1-3 words', type: 'text' as const },
  { name: 'title', label: 'Slide title, 2-5 punchy words', type: 'text' as const },
  { name: 'sub', label: 'Supporting line, one concise sentence', type: 'text' as const },
  { name: 'ctaLabel', label: 'Button label, 1-3 words e.g. Shop now', type: 'text' as const },
]
// `id` rides along as a hidden tile key so a slide keeps its identity across edits.
const KEYS = ['id', 'kind', ...Object.values(REF_KEY), ...CUSTOM_KEYS]
const BLANK: Tile = { ...Object.fromEntries(KEYS.map(k => [k, ''])), kind: 'offer' }

// What gets saved: ids minted for new slides, and only the keys the slide's kind reads.
function serialize(tiles: Tile[]) {
  return tiles.map(t => {
    const kind = t.kind === 'custom' || REF_KEY[t.kind] ? t.kind : 'offer'
    const id = t.id || crypto.randomUUID()
    if (kind !== 'custom') return { id, kind, [REF_KEY[kind]]: t[REF_KEY[kind]] ?? '' }
    return { id, kind, ...Object.fromEntries(CUSTOM_KEYS.map(k => [k, t[k] ?? ''])) }
  })
}

interface OfferRow {
  id: string
  title: string
  is_active: boolean
  starts_at: string | null
  ends_at: string | null
  product_count: number
}

interface CategoryRow {
  id: string
  name: string
  parent_category_id: string | null
}

function offerState(o: OfferRow): 'live' | 'hidden' | 'ended' | 'notStarted' {
  const now = Date.now()
  if (!o.is_active) return 'hidden'
  if (o.ends_at && Date.parse(o.ends_at) < now) return 'ended'
  return o.starts_at && Date.parse(o.starts_at) > now ? 'notStarted' : 'live'
}

// Departments in the catalogue's order, each followed by its sub-categories.
function categoryOptions(rows: CategoryRow[]): SelectOption[] {
  const children = new Map<string | null, CategoryRow[]>()
  for (const c of rows) children.set(c.parent_category_id, [...(children.get(c.parent_category_id) ?? []), c])
  const out: SelectOption[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const c of children.get(parent) ?? []) {
      out.push({ value: c.id, label: c.name, indent: depth > 0 })
      if (depth < 4) walk(c.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}

// `map` must be stable (module-level or memoised), or the list reloads on every render.
function useOptions<T>(url: string, key: string, map: (rows: T[]) => SelectOption[]) {
  const [state, setState] = useState<{ options: SelectOption[]; status: 'loading' | 'ready' | 'failed' }>({
    options: [],
    status: 'loading',
  })
  useEffect(() => {
    let cancelled = false
    fetch(url, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(d => {
        if (!cancelled) setState({ options: map(Array.isArray(d[key]) ? d[key] : []), status: 'ready' })
      })
      .catch(() => {
        if (!cancelled) setState({ options: [], status: 'failed' })
      })
    return () => {
      cancelled = true
    }
  }, [url, key, map])
  return state
}

const placeholder = (status: 'loading' | 'ready' | 'failed', ready: string, loading: string, failed: string) =>
  status === 'loading' ? loading : status === 'failed' ? failed : ready

export default function SlidesEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const { section, canWrite } = props
  const b = useSectionBinding(props)
  const storeName = useStoreConfig().identity.name || 'an online store'
  const config = slidesConfig(section)
  const tiles: Tile[] = readTiles(b.cfg.items, KEYS).map(row => ({ ...row, kind: row.kind || 'offer' }))
  const offerOptions = useCallback(
    (rows: OfferRow[]): SelectOption[] =>
      rows.map(o => ({
        value: o.id,
        label: o.title,
        // i18n-keys: admin.core.homepage.editors.slides.productState.*
        hint: t(`homepage.editors.slides.productState.${offerState(o)}`, { count: o.product_count }),
      })),
    [t]
  )
  const offers = useOptions('/api/admin/product-offers', 'offers', offerOptions)
  const categories = useOptions('/api/categories', 'categories', categoryOptions)
  const unused = tiles.length - config.items.length
  const badLinks = tiles.filter(
    row => row.kind === 'custom' && [row.image, row.video, row.imageCard, row.videoCard, row.url].some(v => v && !safeHref(v))
  ).length

  const kindField: TileField = {
    key: 'kind',
    label: t('homepage.editors.slides.shows'),
    kind: 'select',
    // i18n-keys: admin.core.homepage.editors.slides.kinds.*
    options: KINDS.map(value => ({ value, label: t(`homepage.editors.slides.kinds.${value}`) })),
  }
  const fieldsFor = (tile: Tile): TileField[] => {
    switch (tile.kind) {
      case 'category':
        return [
          kindField,
          {
            key: 'categoryId',
            label: t('homepage.editors.shared.category'),
            kind: 'select',
            options: categories.options,
            placeholder: placeholder(
              categories.status,
              t('homepage.editors.shared.chooseCategory'),
              t('homepage.editors.slides.loadingCategories'),
              t('homepage.editors.slides.categoriesFailed')
            ),
            hint: t('homepage.editors.slides.categoryHint'),
          },
        ]
      case 'product':
        return [
          kindField,
          {
            key: 'productId',
            label: t('homepage.editors.shared.product'),
            kind: 'custom',
            render: (value, commit) => (
              <ProductPickerField
                label={t('homepage.editors.shared.product')}
                ids={value ? [value] : []}
                disabled={!canWrite}
                hint={t('homepage.editors.slides.productHint')}
                onCommit={ids => commit(ids[0] ?? '')}
              />
            ),
          },
        ]
      case 'custom':
        return [
          kindField,
          {
            key: 'motion',
            label: t('homepage.editors.slides.motion'),
            kind: 'select',
            // i18n-keys: admin.core.homepage.editors.slides.motions.*
            options: MOTIONS.map(value => ({ value, label: t(`homepage.editors.slides.motions.${value}`) })),
            placeholder: t('homepage.editors.slides.motions.none'),
            hint: t('homepage.editors.slides.motionHint'),
          },
          {
            key: 'image',
            label: t('homepage.editors.shared.image'),
            kind: 'image',
            size: ['wide', 'hero'],
            videoKey: 'video',
            defaultPrompt: tile.title,
            hint: t('homepage.editors.slides.imageHint'),
          },
          {
            key: 'imageCard',
            label: t('homepage.editors.slides.cardImage'),
            kind: 'image',
            size: ['portrait', 'square'],
            videoKey: 'videoCard',
            defaultPrompt: tile.title,
            hint: t('homepage.editors.slides.cardImageHint'),
          },
          {
            key: 'copy',
            label: t('homepage.editors.slides.writeWithAi'),
            kind: 'custom',
            render: (_v, _c, patch) => (
              <AiCopyButton
                className="sm:col-span-2"
                scope="settings:write"
                disabled={!canWrite}
                context={`Homepage slide for ${storeName}.`}
                defaultBrief={tile.title || tile.sub}
                fields={COPY_FIELDS}
                onFill={patch}
              />
            ),
          },
          {
            key: 'eyebrow',
            label: t('homepage.fields.eyebrow'),
            aiLabel: 'Eyebrow',
            placeholder: t('homepage.editors.shared.newSeason'),
          },
          {
            key: 'title',
            label: t('homepage.editors.shared.title'),
            aiLabel: 'Title',
            placeholder: t('homepage.editors.shared.builtToLast'),
          },
          { key: 'sub', label: t('homepage.editors.shared.subtitle'), aiLabel: 'Subtitle', kind: 'textarea' },
          {
            key: 'ctaLabel',
            label: t('homepage.fields.buttonLabel'),
            aiLabel: 'Button label',
            placeholder: t('homepage.editors.shared.shopNow'),
          },
          { key: 'url', label: t('homepage.editors.shared.link'), placeholder: t('homepage.editors.shared.linkPlaceholder') },
        ]
      default:
        return [
          kindField,
          {
            key: 'offerId',
            label: t('homepage.editors.slides.kinds.offer'),
            kind: 'select',
            options: offers.options,
            placeholder: placeholder(
              offers.status,
              t('homepage.editors.slides.chooseOffer'),
              t('homepage.editors.slides.loadingOffers'),
              t('homepage.editors.slides.offersFailed')
            ),
            hint: t('homepage.editors.slides.offerHint'),
          },
        ]
    }
  }

  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.slides.eyebrowHint')} />
      <Select
        label={t('homepage.fields.layout')}
        value={config.layout}
        // i18n-keys: admin.core.homepage.editors.slides.layouts.*
        options={LAYOUTS.map(value => ({ value, label: t(`homepage.editors.slides.layouts.${value}`) }))}
        disabled={!canWrite}
        onChange={v => b.saveConfig({ layout: v })}
      />
      <Select
        label={t('homepage.editors.slides.shape')}
        value={config.aspect}
        // i18n-keys: admin.core.homepage.editors.slides.aspects.*
        options={ASPECTS.map(a => ({ value: a.value, label: t(`homepage.editors.slides.aspects.${a.name}`) }))}
        disabled={!canWrite}
        onChange={v => b.saveConfig({ aspect: v })}
      />
      <ToggleField
        label={t('homepage.editors.slides.autoplay')}
        checked={config.autoplay}
        disabled={!canWrite}
        hint={t('homepage.editors.slides.autoplayHint')}
        onChange={v => b.saveConfig({ autoplay: v })}
      />
      {config.autoplay && (
        <NumberField
          label={t('homepage.editors.shared.secondsPerSlide')}
          value={config.intervalSeconds}
          disabled={!canWrite}
          min={3}
          hint={t('homepage.editors.slides.secondsHint', { max: MAX_SECONDS })}
          onCommit={v => b.saveConfig({ intervalSeconds: Math.min(MAX_SECONDS, v) })}
        />
      )}

      <TileListEditor
        label={t('homepage.editors.shared.slides')}
        hint={t('homepage.editors.slides.slidesHint', { max: MAX_SLIDES })}
        tiles={tiles}
        fields={fieldsFor}
        blank={BLANK}
        disabled={!canWrite}
        max={MAX_SLIDES}
        showIcon={false}
        itemLabel={t('homepage.editors.shared.slide')}
        onCommit={next => b.saveConfig({ items: serialize(next) })}
      />

      {config.items.length === 0 && <Note>{t('homepage.editors.slides.needOne')}</Note>}
      {unused > 0 && (
        <Note>{t('homepage.editors.slides.unused', { count: unused })}</Note>
      )}
      {badLinks > 0 && (
        <Note>{t('homepage.editors.shared.badSlideLinks', { count: badLinks })}</Note>
      )}
      <Note>{t('homepage.editors.slides.skipped')}</Note>
    </Grid>
  )
}
