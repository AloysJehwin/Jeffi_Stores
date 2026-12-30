'use client'

import type { ComponentProps } from 'react'
import { useTranslations } from 'next-intl'
import HeroSlideManager from '@/components/admin/HeroSlideManager'
import { rowSurface } from '@/lib/catalog/homepage-sections'

// The Hero section's slides on the device being edited: every device has a set of its own.
export default function HeroSlidesBySurface(props: ComponentProps<typeof HeroSlideManager>) {
  const t = useTranslations('admin.core')
  return (
    <div className="space-y-3">
      <p className="text-xs text-foreground-muted">
        {/* i18n-keys: admin.core.homepage.devices.* */}
        {t('homepage.heroBySurface', { device: t(`homepage.devices.${props.surface ?? 'web'}`) })}
      </p>
      <HeroSlideManager {...props} initialSlides={props.initialSlides.filter(r => rowSurface(r) === (props.surface ?? 'web'))} />
    </div>
  )
}
