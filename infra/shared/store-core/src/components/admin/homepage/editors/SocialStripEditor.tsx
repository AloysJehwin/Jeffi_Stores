'use client'

import { useTranslations } from 'next-intl'
import { safeHref } from '@/lib/catalog/homepage-sections'
import { CtaFields, Grid, HeadingFields, Note, useSectionBinding, type EditorProps } from './fields'
import TileListEditor, { readTiles } from './TileListEditor'

const KEYS = ['imageUrl', 'video', 'url', 'caption']

export default function SocialStripEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const { canWrite } = props
  const b = useSectionBinding(props)
  const items = readTiles(b.cfg.items, KEYS)
  const badLinks = items.filter(i => [i.url, i.imageUrl, i.video].some(v => v && !safeHref(v))).length

  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.socialStrip.eyebrowHint')} />
      <TileListEditor
        label={t('homepage.editors.socialStrip.posts')}
        hint={t('homepage.editors.socialStrip.postsHint')}
        tiles={items}
        fields={[
          { key: 'imageUrl', label: t('homepage.editors.shared.image'), kind: 'image', size: ['square', 'portrait'], videoKey: 'video' },
          { key: 'url', label: t('homepage.editors.socialStrip.postLink'), placeholder: 'https://instagram.com/p/…' },
          {
            key: 'caption',
            label: t('homepage.editors.socialStrip.caption'),
            aiLabel: 'Caption',
            placeholder: t('homepage.editors.socialStrip.captionPlaceholder'),
          },
        ]}
        blank={{ imageUrl: '', video: '', url: '', caption: '' }}
        disabled={!canWrite}
        max={12}
        showIcon={false}
        itemLabel={t('homepage.editors.socialStrip.post')}
        onCommit={next => b.saveConfig({ items: next })}
      />
      <CtaFields
        props={props}
        hint={t('homepage.editors.socialStrip.ctaHint')}
        urlPlaceholder="https://instagram.com/…"
      />
      {badLinks > 0 && (
        <Note>{t('homepage.editors.socialStrip.badLinks', { count: badLinks })}</Note>
      )}
    </Grid>
  )
}
