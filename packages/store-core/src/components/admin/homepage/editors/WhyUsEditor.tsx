'use client'

import { useTranslations } from 'next-intl'
import { Grid, HeadingFields, useSectionBinding, type EditorProps } from './fields'
import TileListEditor, { readTiles } from './TileListEditor'
import { SECTION_TILE_DEFAULTS } from '@/lib/catalog/homepage-sections'

const KEYS = ['icon', 'title', 'desc', 'color']

const COLORS = ['primary', 'accent', 'secondary']

export default function WhyUsEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const { canWrite } = props
  const b = useSectionBinding(props)

  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.whyUs.eyebrowHint')} />
      <TileListEditor
        label={t('homepage.editors.whyUs.cards')}
        tiles={readTiles(b.cfg.items, KEYS)}
        defaults={props.options?.tileDefaults?.why_us ?? SECTION_TILE_DEFAULTS.why_us}
        fields={[
          {
            key: 'title',
            label: t('homepage.editors.shared.title'),
            aiLabel: 'Title',
            placeholder: t('homepage.editors.whyUs.titlePlaceholder'),
          },
          { key: 'desc', label: t('homepage.editors.shared.description'), aiLabel: 'Description', kind: 'textarea' },
          {
            key: 'color',
            label: t('homepage.editors.whyUs.accentColour'),
            kind: 'select',
            // i18n-keys: admin.core.homepage.colors.*
            options: COLORS.map(value => ({ value, label: t(`homepage.colors.${value}`) })),
          },
        ]}
        blank={{ icon: 'Truck', title: '', desc: '', color: 'primary' }}
        disabled={!canWrite}
        max={6}
        onCommit={items => b.saveConfig({ items })}
      />
    </Grid>
  )
}
