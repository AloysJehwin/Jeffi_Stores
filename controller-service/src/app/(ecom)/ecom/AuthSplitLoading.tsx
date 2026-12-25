import { useTranslations } from 'next-intl'
import { Sk } from '@/components/admin/kit/skeleton'
import AuthArt from './AuthArt'

// i18n-keys: controller.ecom.auth.split.*
const POINTS = ['storefront', 'payments', 'delivery', 'live'] as const

/** AuthSplit while it checks the session: the brand panel and the form's own heading. */
export default function AuthSplitLoading({ mode }: { mode: 'signup' | 'signin' }) {
  const t = useTranslations('controller.ecom')
  return (
    <div className="min-h-screen grid lg:grid-cols-2" aria-busy="true" aria-label={t('auth.loading')}>
      <AuthArt link={false} title={t('auth.split.title')} points={POINTS.map(p => t(`auth.split.${p}`))} footnote={t('auth.split.footnote')} />
      <div className="flex flex-col justify-center px-4 py-10 sm:px-12 sm:py-12 bg-surface">
        <div className="w-full max-w-sm mx-auto">
          <h1 className="font-display font-black text-3xl sm:text-4xl text-foreground text-center sm:text-start">
            {mode === 'signup' ? t('auth.createTitle') : t('auth.welcomeBack')}
          </h1>
          <p className="text-sm text-foreground-muted mt-2 text-center sm:text-start">
            {mode === 'signup' ? t('auth.signupSubtitle') : t('auth.signinSubtitle')}
          </p>
          <div className="mt-6 space-y-4">
            {mode === 'signup' && <Sk className="h-control w-full rounded-xl" />}
            <Sk className="h-control w-full rounded-xl" />
            <Sk className="h-12 w-full rounded-full" />
            <Sk className="h-12 w-full rounded-full" />
          </div>
        </div>
      </div>
    </div>
  )
}
