'use client'

import { useTranslations } from 'next-intl'
import { Grid, HeadingFields, useSectionBinding, type EditorProps } from './fields'
import TileListEditor, { readTiles } from './TileListEditor'
import { SECTION_TILE_DEFAULTS } from '@/lib/catalog/homepage-sections'

const KEYS = ['icon', 'title', 'sub']

export default function BenefitsEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const { canWrite } = props
  const b = useSectionBinding(props)

  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.benefits.eyebrowHint')} />
      <TileListEditor
        label={t('homepage.editors.benefits.tiles')}
        tiles={readTiles(b.cfg.items, KEYS)}
        defaults={props.options?.tileDefaults?.benefits ?? SECTION_TILE_DEFAULTS.benefits}
        fields={[
          {
            key: 'title',
            label: t('homepage.editors.shared.title'),
            aiLabel: 'Title',
            placeholder: t('homepage.editors.benefits.titlePlaceholder'),
          },
          { key: 'sub', label: t('homepage.editors.shared.description'), aiLabel: 'Description', kind: 'textarea' },
        ]}
        blank={{ icon: 'Receipt', title: '', sub: '' }}
        disabled={!canWrite}
        max={6}
        onCommit={items => b.saveConfig({ items })}
      />
    </Grid>
  )
}
