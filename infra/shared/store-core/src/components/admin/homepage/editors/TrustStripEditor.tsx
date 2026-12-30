'use client'

import { useTranslations } from 'next-intl'
import { Grid, useSectionBinding, type EditorProps } from './fields'
import TileListEditor, { readTiles } from './TileListEditor'
import { SECTION_TILE_DEFAULTS } from '@/lib/catalog/homepage-sections'

const KEYS = ['icon', 'label']

export default function TrustStripEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const { canWrite } = props
  const b = useSectionBinding(props)

  return (
    <Grid>
      <TileListEditor
        label={t('homepage.editors.trustStrip.items')}
        hint={t('homepage.editors.trustStrip.hint')}
        tiles={readTiles(b.cfg.items, KEYS)}
        defaults={props.options?.tileDefaults?.trust_strip ?? SECTION_TILE_DEFAULTS.trust_strip}
        fields={[
          {
            key: 'label',
            label: t('homepage.editors.shared.label'),
            aiLabel: 'Label',
            placeholder: t('homepage.editors.trustStrip.placeholder'),
          },
        ]}
        blank={{ icon: 'Truck', label: '' }}
        disabled={!canWrite}
        max={6}
        onCommit={items => b.saveConfig({ items })}
      />
    </Grid>
  )
}
