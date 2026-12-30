'use client'

import { useTranslations } from 'next-intl'
import AdminImage from '@/components/admin/AdminImage'
import { CtaFields, Grid, HeadingFields, Image, Note, Select, Text, useSectionBinding, type EditorProps } from './fields'

const BACKGROUNDS = [
  { value: '', color: 'default' },
  { value: 'bg-primary-500', color: 'primary' },
  { value: 'bg-accent-500', color: 'accent' },
  { value: 'bg-red-500', color: 'red' },
  { value: 'bg-blue-600', color: 'blue' },
  { value: 'bg-emerald-600', color: 'emerald' },
  { value: 'bg-orange-600', color: 'orange' },
  { value: 'bg-purple-600', color: 'purple' },
  { value: 'bg-slate-900', color: 'nearBlack' },
]

const TEXT_COLORS = [
  { value: '', color: 'default' },
  { value: 'text-white', color: 'white' },
  { value: 'text-slate-900', color: 'nearBlack' },
]

function Preview({ label, src, hint }: { label: string; src: string; hint: string }) {
  return (
    <div>
      <p className="text-[11px] text-foreground-muted mb-1">{label}</p>
      <div className="rounded-lg border border-border-default overflow-hidden bg-surface-secondary aspect-[16/6]">
        <AdminImage
          src={src || null}
          alt={label}
          blurhash={null}
          wrapperClassName="relative w-full h-full"
          className="w-full h-full object-cover"
          fallback={<span className="text-[10px] text-foreground-muted">{hint}</span>}
        />
      </div>
    </div>
  )
}

export default function PromoBannerEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const { section, canWrite } = props
  const b = useSectionBinding(props)
  const imageUrl = b.str('imageUrl')
  const imageUrlMobile = b.str('imageUrlMobile')
  const video = b.str('video')
  // i18n-keys: admin.core.homepage.colors.*
  const colors = (list: typeof BACKGROUNDS) => list.map(o => ({ value: o.value, label: t(`homepage.colors.${o.color}`) }))

  return (
    <Grid>
      <Image
        label={t('homepage.editors.promoBanner.bannerDesktop')}
        value={imageUrl}
        video={video}
        allowVideo
        size={['wide', 'hero']}
        defaultPrompt={section.title ?? ''}
        disabled={!canWrite}
        hint={t('homepage.editors.promoBanner.bannerHint')}
        onCommit={(img, vid) => b.saveConfig({ imageUrl: img || null, video: vid || null })}
      />
      <Image
        label={t('homepage.editors.promoBanner.imageMobile')}
        value={imageUrlMobile}
        size={['portrait', 'square']}
        defaultPrompt={section.title ?? ''}
        disabled={!canWrite}
        hint={t('homepage.editors.promoBanner.imageMobileHint')}
        onCommit={v => b.saveConfig({ imageUrlMobile: v || null })}
      />

      <Preview
        label={t('homepage.editors.promoBanner.desktopPreview')}
        src={imageUrl}
        hint={t('homepage.editors.promoBanner.noDesktopImage')}
      />
      <Preview
        label={t('homepage.editors.promoBanner.mobilePreview')}
        src={imageUrlMobile || imageUrl}
        hint={t('homepage.editors.promoBanner.noImage')}
      />

      <HeadingFields props={props} eyebrowHint={t('homepage.editors.promoBanner.eyebrowHint')} />

      <Text
        label={t('homepage.editors.shared.subtitle')}
        aiLabel="Subtitle"
        value={section.subtitle ?? ''}
        disabled={!canWrite}
        onCommit={b.subtitle}
      />
      <Select
        label={t('homepage.editors.promoBanner.background')}
        value={b.str('background')}
        options={colors(BACKGROUNDS)}
        disabled={!canWrite}
        hint={t('homepage.editors.promoBanner.backgroundHint')}
        onChange={v => b.saveConfig({ background: v || null })}
      />
      <Select
        label={t('homepage.editors.promoBanner.textColor')}
        value={b.str('textColor')}
        options={colors(TEXT_COLORS)}
        disabled={!canWrite}
        onChange={v => b.saveConfig({ textColor: v || null })}
      />

      <CtaFields props={props} />

      {!imageUrl && <Note>{t('homepage.editors.promoBanner.addImage')}</Note>}
    </Grid>
  )
}
