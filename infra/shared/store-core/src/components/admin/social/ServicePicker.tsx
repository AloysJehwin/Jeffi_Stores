'use client'

import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import type { EcomService } from '@/lib/social/surface'

// The ecom composer's subject: a plan, app or service sold on ecom.jeffistores.in (instead of a store product).
export default function ServicePicker({
  services,
  value,
  onChange,
  allowRotation,
}: {
  services: EcomService[]
  value: string
  onChange: (id: string) => void
  /** Recurring AI posts: also offer "the next plan / app / service each run". */
  allowRotation?: boolean
}) {
  const t = useTranslations('controller.marketing')
  // i18n-keys: controller.marketing.social.services.kinds.*
  const kind = (k: EcomService['kind']) => t(`social.services.kinds.${k}`)
  const rotation = allowRotation
    ? (['', 'plan', 'app', 'service'] as const).map(k => ({
        value: k,
        // i18n-keys: controller.marketing.social.services.rotate.*
        label: t(`social.services.rotate.${k || 'all'}`),
        group: t('social.services.rotateGroup'),
      }))
    : []
  return (
    <AdminSelect
      sm
      value={value}
      placeholder={t('social.services.pick')}
      ariaLabel={t('social.services.label')}
      options={[
        ...rotation,
        ...services.map(s => ({ value: s.id, label: s.name, group: s.group ? `${kind(s.kind)} · ${s.group}` : kind(s.kind), hint: s.blurb || undefined })),
      ]}
      onChange={onChange}
    />
  )
}
