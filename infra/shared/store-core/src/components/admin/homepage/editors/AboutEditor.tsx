'use client'

import { useTranslations } from 'next-intl'
import AdminImage from '@/components/admin/AdminImage'
import { SECTION_TILE_DEFAULTS } from '@/lib/catalog/homepage-sections'
import {
  CtaFields,
  Grid,
  HeadingFields,
  Image,
  LABEL_CLASS,
  Text,
  TextArea,
  sectionCopy,
  useCopyHint,
  useSectionBinding,
  type EditorProps,
} from './fields'
import TileListEditor, { readTiles } from './TileListEditor'

const STAT_KEYS = ['value', 'label']

const optional = (v: string) => (v.trim() ? v : null)

export default function AboutEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const hintFor = useCopyHint()
  const { section, canWrite, options } = props
  const b = useSectionBinding(props)
  const d = sectionCopy(props)
  const body = typeof b.cfg.body === 'string' ? b.cfg.body : null
  const imageUrl = typeof b.cfg.imageUrl === 'string' ? b.cfg.imageUrl : null
  const video = typeof b.cfg.video === 'string' ? b.cfg.video : ''

  return (
    <Grid>
      <HeadingFields props={props} />
      <TextArea
        label={t('homepage.editors.about.story')}
        aiLabel="Story"
        value={section.subtitle ?? d.subtitle ?? ''}
        disabled={!canWrite}
        hint={hintFor(section.subtitle == null && !!d.subtitle, t('homepage.editors.about.storyHint'))}
        onCommit={b.subtitle}
      />
      <TextArea
        label={t('homepage.editors.about.secondParagraph')}
        aiLabel="Second paragraph"
        value={body ?? d.body ?? ''}
        disabled={!canWrite}
        hint={hintFor(body == null && !!d.body)}
        onCommit={v => b.saveConfig({ body: optional(v) })}
      />
      <Image
        label={t('homepage.editors.about.photo')}
        value={imageUrl ?? d.imageUrl ?? ''}
        video={video}
        allowVideo
        size={['wide', 'landscape']}
        disabled={!canWrite}
        hint={hintFor(imageUrl == null && !!d.imageUrl, t('homepage.editors.about.photoHint'))}
        onCommit={(img, vid) =>
          b.saveConfig({
            // Adding a video over the default photo keeps the photo a default.
            imageUrl: imageUrl == null && img === d.imageUrl ? null : optional(img),
            video: optional(vid),
          })
        }
      />
      <div>
        <p className={LABEL_CLASS}>{t('homepage.editors.about.photoPreview')}</p>
        <div className="aspect-video w-full max-w-xs overflow-hidden rounded-lg border border-border-default">
          <AdminImage src={imageUrl || d.imageUrl} alt={t('homepage.editors.about.photoAlt')} className="w-full h-full object-cover" />
        </div>
      </div>
      <TileListEditor
        label={t('homepage.editors.about.stats')}
        hint={t('homepage.editors.about.statsHint')}
        tiles={readTiles(b.cfg.stats, STAT_KEYS)}
        defaults={options?.tileDefaults?.about ?? SECTION_TILE_DEFAULTS.about}
        fields={[
          { key: 'value', label: t('homepage.editors.about.statValue'), placeholder: '10+' },
          {
            key: 'label',
            label: t('homepage.editors.shared.label'),
            aiLabel: 'Label',
            placeholder: t('homepage.editors.about.statLabelPlaceholder'),
          },
        ]}
        blank={{ value: '', label: '' }}
        showIcon={false}
        itemLabel={t('homepage.editors.about.stat')}
        disabled={!canWrite}
        max={4}
        onCommit={items => b.saveConfig({ stats: items })}
      />
      <CtaFields
        props={props}
        urlPlaceholder="/about"
        hint={t('homepage.editors.about.ctaHint')}
      />
    </Grid>
  )
}
