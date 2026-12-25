'use client'

import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import AiMediaButton from '@/components/admin/ai/AiMediaButton'
import { AI_SIZE_PRESETS } from '@/lib/ai/media-features'
import type { WizardBootstrap } from '@/lib/google-ads/manage-data'

type WizardImage = WizardBootstrap['images'][number]

// AI image asset from the first picked product photo (or the first listed one). The result is
// added to that product's images so the campaign spec still references product_images ids,
// which is why it also needs products:write.
export function AiAssetImage({ images, selected, max, onAdd }: { images: WizardImage[]; selected: string[]; max: number; onAdd: (added: WizardImage[]) => void }) {
  const t = useTranslations('admin.marketing')
  const canEditProducts = useCanWrite('products')
  const base = images.find(i => i.id === selected[0]) ?? images[0]
  if (!canEditProducts || !base?.productId) return null
  return (
    <AiMediaButton
      // What it made belongs to this product.
      key={base.productId}
      feature="ads_image"
      compact
      label={t('googleAds.wizard.aiImage.label')}
      sizes={[AI_SIZE_PRESETS.landscape, AI_SIZE_PRESETS.square, AI_SIZE_PRESETS.portrait]}
      defaultPrompt={`${base.productName} in a bright, aspirational lifestyle setting that shows who it is for and the benefit it brings, the product clearly visible and in sharp focus, Google Ads photo, no text`}
      subject={base.productName}
      referenceImageUrl={base.url}
      attachToProductId={base.productId}
      max={max}
      onPickMany={imgs => onAdd(imgs.flatMap(i => (i.productImageId ? [{ id: i.productImageId, productId: base.productId, productName: base.productName, url: i.url }] : [])))}
    />
  )
}
