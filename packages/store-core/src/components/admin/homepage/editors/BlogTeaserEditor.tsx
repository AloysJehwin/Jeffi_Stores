'use client'

import { useTranslations } from 'next-intl'
import { safeHref } from '@/lib/catalog/homepage-sections'
import { CtaFields, Grid, HeadingFields, Note, useSectionBinding, type EditorProps } from './fields'
import TileListEditor, { readTiles } from './TileListEditor'

const KEYS = ['title', 'excerpt', 'url', 'imageUrl', 'video']

export default function BlogTeaserEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const { canWrite } = props
  const b = useSectionBinding(props)
  const items = readTiles(b.cfg.items, KEYS)
  const badLinks = items.filter(i => [i.url, i.imageUrl, i.video].some(v => v && !safeHref(v))).length

  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.blogTeaser.eyebrowHint')} />
      <TileListEditor
        label={t('homepage.editors.blogTeaser.articles')}
        hint={t('homepage.editors.blogTeaser.articlesHint')}
        tiles={items}
        fields={[
          {
            key: 'title',
            label: t('homepage.editors.shared.title'),
            aiLabel: 'Title',
            placeholder: t('homepage.editors.blogTeaser.titlePlaceholder'),
          },
          { key: 'excerpt', label: t('homepage.editors.blogTeaser.summary'), aiLabel: 'Summary', kind: 'textarea' },
          { key: 'url', label: t('homepage.editors.shared.link'), placeholder: t('homepage.editors.blogTeaser.linkPlaceholder') },
          {
            key: 'imageUrl',
            label: t('homepage.editors.shared.image'),
            kind: 'image',
            size: ['wide', 'landscape'],
            videoKey: 'video',
          },
        ]}
        blank={{ title: '', excerpt: '', url: '', imageUrl: '', video: '' }}
        disabled={!canWrite}
        max={6}
        showIcon={false}
        itemLabel={t('homepage.editors.blogTeaser.article')}
        onCommit={next => b.saveConfig({ items: next })}
      />
      <CtaFields props={props} hint={t('homepage.editors.blogTeaser.ctaHint')} urlPlaceholder="https://…" />
      {badLinks > 0 && (
        <Note>{t('homepage.editors.blogTeaser.badLinks', { count: badLinks })}</Note>
      )}
    </Grid>
  )
}
