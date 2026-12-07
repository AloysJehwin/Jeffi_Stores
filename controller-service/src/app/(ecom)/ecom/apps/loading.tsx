import { useTranslations } from 'next-intl'
import { Sk } from '@/components/admin/kit/skeleton'
import { APP_GROUPS } from '@controller/app/(ecom)/ecom/apps'
import { Eyebrow, Display } from '@controller/app/(ecom)/ecom/_ui'

// i18n-keys: controller.ecom.apps.groups.*

export default function Loading() {
  const t = useTranslations('controller.ecom')
  const first = APP_GROUPS[0]
  return (
    <div className="bg-surface text-foreground" aria-busy="true" aria-label={t('apps.index.loadingAria')}>
      <section className="px-4 sm:px-6 lg:px-12 pt-10 pb-10 sm:pt-20 sm:pb-16">
        <Eyebrow>{t('apps.index.eyebrow')}</Eyebrow>
        <Display as="h1" className="mt-3 text-5xl sm:text-6xl lg:text-7xl">{t('apps.allApps')}</Display>
        <p className="mt-4 sm:mt-5 max-w-2xl text-base sm:text-lg text-foreground-secondary">{t('apps.index.intro')}</p>
        <div className="mt-6 sm:mt-8 flex gap-10">
          <Sk className="h-14 w-20" />
          <Sk className="h-14 w-20" />
        </div>
      </section>
      <div className="px-4 sm:px-6 lg:px-12 py-2 sm:py-3">
        <Sk className="h-[52px] w-full max-w-3xl rounded-full" />
      </div>
      <section className="px-4 sm:px-6 lg:px-12 py-8 sm:py-12">
        <h2 className="break-words font-display font-black text-3xl sm:text-4xl tracking-tight text-foreground">{t(`apps.groups.${first.group}`)}</h2>
        <Sk className="mt-3 h-4 w-80 max-w-full" />
        <div className="mt-5 sm:mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {first.apps.map(a => <Sk key={a.slug} className="h-48 rounded-[1.75rem]" />)}
        </div>
      </section>
    </div>
  )
}
