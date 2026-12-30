'use client'

import { useTranslations } from 'next-intl'
import { motionHeroIntervalMs, motionHeroSlides, safeHref } from '@/lib/catalog/homepage-sections'
import { Grid, Note, NumberField, useSectionBinding, type EditorProps } from './fields'
import TileListEditor, { readTiles } from './TileListEditor'

const KEYS = ['bgImage', 'bgVideo', 'fgImage', 'fgFrame', 'eyebrow', 'headline', 'sub', 'ctaLabel', 'url']
const MAX_SECONDS = 20

export default function MotionHeroEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const { section, canWrite } = props
  const b = useSectionBinding(props)
  const slides = readTiles(b.cfg.slides, KEYS)
  const badLinks = slides.filter(s => [s.url, s.bgImage, s.bgVideo, s.fgImage].some(v => v && !safeHref(v))).length

  return (
    <Grid>
      <TileListEditor
        label={t('homepage.editors.shared.slides')}
        hint={t('homepage.editors.motionHero.slidesHint')}
        tiles={slides}
        fields={tile => [
          {
            key: 'bgImage',
            label: t('homepage.editors.motionHero.background'),
            kind: 'image',
            size: ['hero', 'wide'],
            videoKey: 'bgVideo',
            defaultPrompt: tile.headline,
          },
          {
            key: 'fgImage',
            label: t('homepage.editors.motionHero.foreground'),
            kind: 'image',
            size: ['square', 'portrait'],
          },
          {
            key: 'fgFrame',
            label: t('homepage.editors.motionHero.foregroundStyle'),
            kind: 'select',
            placeholder: t('homepage.editors.motionHero.frames.rounded'),
            options: [
              { value: 'rounded', label: t('homepage.editors.motionHero.frames.rounded') },
              { value: 'fade', label: t('homepage.editors.motionHero.frames.fade') },
              { value: 'none', label: t('homepage.editors.motionHero.frames.none') },
            ],
          },
          {
            key: 'eyebrow',
            label: t('homepage.fields.eyebrow'),
            aiLabel: 'Eyebrow',
            placeholder: t('homepage.editors.shared.newSeason'),
          },
          {
            key: 'headline',
            label: t('homepage.editors.shared.headline'),
            aiLabel: 'Headline',
            placeholder: t('homepage.editors.shared.builtToLast'),
          },
          { key: 'sub', label: t('homepage.editors.shared.subtitle'), aiLabel: 'Subtitle', kind: 'textarea' },
          {
            key: 'ctaLabel',
            label: t('homepage.fields.buttonLabel'),
            aiLabel: 'Button label',
            placeholder: t('homepage.editors.shared.shopNow'),
          },
          { key: 'url', label: t('homepage.fields.buttonLink'), placeholder: t('homepage.editors.shared.linkPlaceholder') },
        ]}
        blank={{ bgImage: '', bgVideo: '', fgImage: '', fgFrame: '', eyebrow: '', headline: '', sub: '', ctaLabel: '', url: '' }}
        disabled={!canWrite}
        max={8}
        showIcon={false}
        itemLabel={t('homepage.editors.shared.slide')}
        onCommit={next => b.saveConfig({ slides: next })}
      />
      <NumberField
        label={t('homepage.editors.shared.secondsPerSlide')}
        value={motionHeroIntervalMs(section) / 1000}
        disabled={!canWrite}
        min={3}
        hint={t('homepage.editors.motionHero.secondsHint', { max: MAX_SECONDS })}
        onCommit={v => b.saveConfig({ intervalSeconds: Math.min(MAX_SECONDS, v) })}
      />

      {motionHeroSlides(section).length === 0 && (
        <Note>{t('homepage.editors.motionHero.needOne')}</Note>
      )}
      {badLinks > 0 && (
        <Note>{t('homepage.editors.shared.badSlideLinks', { count: badLinks })}</Note>
      )}
      <Note>{t('homepage.editors.motionHero.replaces')}</Note>
    </Grid>
  )
}
