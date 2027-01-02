import { useTranslations } from 'next-intl'
import { Sk } from '@/components/admin/kit/skeleton'
import AuthArt, { authPoints } from './AuthArt'
import { authCard } from './_auth/parts'
import { Slash } from './_ui'

/** AuthSplit while it checks the session: the brand panel and the form's own heading. */
export default function AuthSplitLoading({ mode }: { mode: 'signup' | 'signin' }) {
  const t = useTranslations('controller.ecom')
  return (
    <div className="min-h-screen grid lg:grid-cols-2" aria-busy="true" aria-label={t('auth.loading')}>
      <AuthArt link={false} title={t('auth.split.title')} points={authPoints(t)} footnote={t('auth.split.footnote')} />
      <div className="flex flex-col justify-center px-4 py-10 sm:px-12 sm:py-12">
        <div className={authCard}>
          <h1 className="font-display font-black text-3xl sm:text-5xl leading-[1.05] text-foreground">
            <Slash />
            {mode === 'signup' ? t('auth.createTitle') : t('auth.welcomeBack')}
          </h1>
          <p className="text-sm text-foreground-muted mt-2">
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
