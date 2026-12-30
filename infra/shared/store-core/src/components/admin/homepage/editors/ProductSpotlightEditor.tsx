'use client'

import { useTranslations } from 'next-intl'
import { configId } from '@/lib/catalog/homepage-sections'
import { Grid, HeadingFields, Note, Text, sectionCopy, useCopyHint, useSectionBinding, type EditorProps } from './fields'
import ProductPickerField from './ProductPickerField'
import TileListEditor from './TileListEditor'

export default function ProductSpotlightEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const hintFor = useCopyHint()
  const { section, canWrite } = props
  const b = useSectionBinding(props)
  const d = sectionCopy(props)
  const productId = configId(section, 'productId')
  // Raw strings, not the trimmed reader, so a freshly added blank callout stays editable.
  const callouts = (Array.isArray(b.cfg.callouts) ? b.cfg.callouts : []).filter(
    (c): c is string => typeof c === 'string'
  )

  return (
    <Grid>
      <ProductPickerField
        label={t('homepage.editors.productSpotlight.product')}
        ids={productId ? [productId] : []}
        disabled={!canWrite}
        hint={t('homepage.editors.productSpotlight.productHint')}
        onCommit={ids => b.saveConfig({ productId: ids[0] ?? null })}
      />
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.productSpotlight.eyebrowHint')} />
      <Text
        label={t('homepage.editors.shared.headline')}
        aiLabel="Headline"
        value={b.str('headline')}
        disabled={!canWrite}
        hint={t('homepage.editors.productSpotlight.headlineHint')}
        onCommit={v => b.saveConfig({ headline: v || null })}
      />
      <Text
        label={t('homepage.fields.buttonLabel')}
        aiLabel="Button label"
        value={section.cta_label ?? d.ctaLabel ?? ''}
        disabled={!canWrite}
        hint={hintFor(section.cta_label == null && !!d.ctaLabel, t('homepage.editors.shared.opensProduct'))}
        onCommit={b.ctaLabel}
      />
      <TileListEditor
        label={t('homepage.editors.productSpotlight.callouts')}
        hint={t('homepage.editors.productSpotlight.calloutsHint')}
        tiles={callouts.map(text => ({ text }))}
        fields={[
          {
            key: 'text',
            label: t('homepage.editors.productSpotlight.callout'),
            aiLabel: 'Callout',
            placeholder: t('homepage.editors.productSpotlight.calloutPlaceholder'),
          },
        ]}
        blank={{ text: '' }}
        disabled={!canWrite}
        max={4}
        showIcon={false}
        itemLabel={t('homepage.editors.productSpotlight.callout')}
        onCommit={tiles => b.saveConfig({ callouts: tiles.map(row => row.text) })}
      />

      {!productId && <Note>{t('homepage.editors.shared.pickProductHidden')}</Note>}
    </Grid>
  )
}
