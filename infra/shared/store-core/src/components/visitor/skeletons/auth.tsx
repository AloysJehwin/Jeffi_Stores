import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { dateHint } from '@jeffi/i18n'
import { Sk } from '@/components/admin/kit/skeleton'
import { AUTH_THEMES } from '@/components/auth/AuthSplitShell'
import ByRegion from '@/components/visitor/ByRegion'

// Sign-in / sign-up loading screens. The store name and the OTP channels (store settings) shimmer;
// the Google button shows only when the page shows it.

const INPUT = 'w-full px-4 py-3 max-md:flex max-md:h-control max-md:items-center max-md:py-0 border border-border-secondary rounded-lg bg-surface text-foreground-muted'
const google = !!process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID

function Label({ children }: { children: string }) {
  return <p className="block text-sm font-medium text-foreground-secondary mb-2">{children}</p>
}

function Divider({ text, bg = 'bg-surface-elevated', mb = 'mb-6' }: { text: string; bg?: string; mb?: string }) {
  return (
    <div className={`relative ${mb}`}>
      <div className="absolute inset-0 flex items-center">
        <div className="w-full border-t border-border-default" />
      </div>
      <div className="relative flex justify-center text-xs">
        <span className={`px-3 ${bg} text-foreground-muted`}>{text}</span>
      </div>
    </div>
  )
}

function GoogleButton({ label, mb = 'mb-4' }: { label: string; mb?: string }) {
  return (
    <div className={`w-full flex items-center justify-center gap-3 px-4 py-3 max-md:h-control max-md:py-0 rounded-lg border border-border-secondary bg-surface text-sm font-medium text-foreground ${mb}`}>
      <span className="w-5 h-5 rounded-full border-2 border-border-strong" />
      {label}
    </div>
  )
}

function Channels() {
  return (
    <div className="flex gap-2">
      <Sk className="flex-1 h-11 max-md:h-control rounded-lg" />
      <Sk className="flex-1 h-11 max-md:h-control rounded-lg" />
    </div>
  )
}

function Submit({ children }: { children: string }) {
  return <div className="ui-btn w-full bg-accent-500 text-white px-6 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold text-center">{children}</div>
}

/** /login and /signup on the store: the centred card. */
export function StoreAuthSkeleton({ kind }: { kind: 'login' | 'signup' }) {
  const login = kind === 'login'
  const t = useTranslations('storefront.skeleton.auth')
  const locale = useLocale()
  const tc = useTranslations('common')
  const store = () => <Sk className="inline-block h-4 w-20" />
  const link = (chunks: ReactNode) => <span className="text-accent-600 dark:text-accent-400 font-medium">{chunks}</span>
  return (
    <div
      className="min-h-screen bg-surface flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8"
      role="status"
      aria-busy="true"
      aria-label={login ? t('loadingLogin') : t('loadingSignup')}
    >
      <div className="max-w-md w-full">
        <div className="ui-card bg-surface-elevated rounded-lg shadow-lg p-4 sm:p-6 lg:p-8">
          <div className="text-center mb-8">
            <h2 className="ui-heading text-3xl font-bold text-foreground">{login ? t('welcome') : t('create')}</h2>
            <p className="mt-2 text-sm text-foreground-secondary flex items-center justify-center gap-1">
              {login ? t.rich('loginSubtitle', { store }) : t.rich('joinSubtitle', { store })}
            </p>
          </div>
          {google && (
            <>
              <GoogleButton label={login ? t('googleLogin') : t('googleSignup')} />
              <Divider text={login ? t('loginDivider') : t('signupDivider')} />
            </>
          )}
          {login ? (
            <div className="space-y-5">
              <div>
                <Label>{t('identifierLabel')}</Label>
                {/* The page's placeholder: no "10-digit" abroad. */}
                <div className={`${INPUT} max-md:text-[13px]`}>
                  <ByRegion india={t('identifierPlaceholder')} abroad={t('identifierPlaceholderIntl')} />
                </div>
              </div>
              <div>
                <Label>{t('sendVia')}</Label>
                <Channels />
              </div>
              <Submit>{tc('actions.continue')}</Submit>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label>{t('firstName')}</Label>
                  <div className={INPUT}>{t('firstNameExample')}</div>
                </div>
                <div>
                  <Label>{t('lastName')}</Label>
                  <div className={INPUT}>{t('lastNameExample')}</div>
                </div>
              </div>
              <div>
                <Label>{t('email')}</Label>
                <div className={INPUT}>{t('emailExample')}</div>
              </div>
              <div>
                <Label>{t('mobile')}</Label>
                {/* A store abroad takes a number as typed: no code box or Indian grouping. */}
                <ByRegion abroad={<div className={INPUT}>&nbsp;</div>} india={
                <div className="flex">
                  <span className="ui-addon inline-flex items-center px-4 py-3 max-md:py-0 border border-e-0 border-border-secondary rounded-s-lg bg-surface-secondary text-foreground-secondary text-sm font-medium">
                    +91
                  </span>
                  <div className={`${INPUT} rounded-s-none`}>00000 00000</div>
                </div>
                } />
              </div>
              <div>
                <Label>{t('dob')}</Label>
                <div className={INPUT}>{dateHint(locale)}</div>
              </div>
              <Submit>{t('sendCode')}</Submit>
            </div>
          )}
          <div className="mt-6 text-center text-sm text-foreground-secondary">
            {login ? t.rich('noAccount', { link }) : t.rich('haveAccount', { link })}
          </div>
        </div>
      </div>
    </div>
  )
}

function Check({ cls }: { cls: string }) {
  return (
    <span className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${cls}`}>
      <svg viewBox="0 0 20 20" fill="currentColor" className="h-3 w-3" aria-hidden>
        <path
          fillRule="evenodd"
          d="M16.7 5.3a1 1 0 010 1.4l-8 8a1 1 0 01-1.4 0l-4-4a1 1 0 111.4-1.4L8 12.6l7.3-7.3a1 1 0 011.4 0z"
          clipRule="evenodd"
        />
      </svg>
    </span>
  )
}

/** /business/signin and /business/signup: AuthSplitShell's split with its real copy; the brand shimmers. */
export function BusinessAuthSkeleton({ kind }: { kind: 'signin' | 'signup' }) {
  const t = useTranslations('storefront.skeleton')
  const tb = useTranslations('storefront.skeleton.businessAuth')
  const tc = useTranslations('common')
  // The pages' own abroad wording (useStoreIsIndia): no GST in the sign-up pitch or the history point.
  const tAbroad = useTranslations('business.abroad')
  const signin = kind === 'signin'
  const c = signin
    ? {
        headline: tb('signin.headline'),
        sub: tb('signin.sub'),
        footnote: tb('signin.footnote'),
        corner: [tb('signin.cornerPrompt'), tb('signin.cornerAction')],
        title: tb('signin.title'),
        submit: tc('actions.continue'),
      }
    : {
        headline: tb('signup.headline'),
        sub: <ByRegion india={tb('signup.sub')} abroad={tAbroad('signup.shellSub')} />,
        footnote: tb('signup.footnote'),
        corner: [tb('signup.cornerPrompt'), tb('signup.cornerAction')],
        title: tb('signup.title'),
        submit: tb('signup.sendCode'),
      }
  const link = (chunks: ReactNode) => <span className="text-accent-600 dark:text-accent-400 font-medium">{chunks}</span>
  const theme = AUTH_THEMES.business
  const points = (['rates', 'rfq', 'support', 'history'] as const).map(k => ({
    k,
    text: k === 'history' ? <ByRegion india={tb('points.history')} abroad={tAbroad('signin.history')} /> : tb(`points.${k}`),
  }))
  return (
    <div className="relative grid min-h-[100dvh] grid-cols-1 bg-surface lg:grid-cols-2" role="status" aria-busy="true" aria-label={t('loadingNamed', { title: c.title })}>
      <div className="absolute end-4 top-4 z-10 flex items-center gap-3 sm:end-6 sm:top-6">
        <span className="hidden sm:inline-flex items-center text-sm text-foreground-secondary bg-surface/90 px-3 py-2 rounded-lg border border-border-default">
          {c.corner[0]}
        </span>
        <span className="ui-btn inline-flex items-center px-4 py-2 rounded-lg bg-accent-500 text-white text-sm font-semibold shadow-sm">
          {c.corner[1]}
        </span>
      </div>
      <aside className={`relative hidden flex-col justify-between overflow-hidden p-12 lg:flex ${theme.panel}`}>
        {/* theme-exempt: translucent white tints on the brand-filled panel */}
        <div aria-hidden className="absolute -bottom-32 -end-32 h-[420px] w-[420px] rounded-full bg-white/10" />
        {/* theme-exempt: same tints */}
        <div aria-hidden className="absolute -start-16 top-24 h-40 w-40 rounded-full bg-white/10" />
        <div className="relative flex items-center gap-3">
          {/* theme-exempt: same tints */}
          <span aria-hidden className="sk block h-9 w-9 rounded-full bg-white/15" />
          {/* theme-exempt: same tints */}
          <span aria-hidden className="sk block h-6 w-36 rounded bg-white/15" />
        </div>
        <div className="relative max-w-lg">
          <h2 className="ui-heading text-4xl font-black leading-[1.1] xl:text-5xl">{c.headline}</h2>
          <p className="mt-4 text-base leading-relaxed opacity-80">{c.sub}</p>
          <ul className="mt-8 space-y-3">
            {points.map(p => (
              <li key={p.k} className="flex items-start gap-3 opacity-90">
                <Check cls={theme.check} />
                {p.text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm opacity-70">{c.footnote}</p>
      </aside>
      <main className="flex min-w-0 flex-col justify-center px-4 pb-10 pt-20 sm:px-12 sm:py-16">
        <div className="mb-8 flex items-center gap-2 self-center lg:hidden">
          <Sk className="h-9 w-9 rounded-full" />
          <Sk className="h-6 w-32" />
        </div>
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-8">
            <p className="text-sm text-foreground-muted mb-6">{tb('backToStore')}</p>
            <h1 className="ui-heading text-3xl font-bold text-foreground">{c.title}</h1>
            {signin ? (
              <p className="text-sm text-foreground-secondary mt-2 flex flex-wrap items-center gap-1">
                {tb.rich('signin.intro', { store: () => <Sk className="inline-block h-4 w-20" /> })}
              </p>
            ) : (
              <p className="text-sm text-foreground-secondary mt-2">{tb('signup.intro')}</p>
            )}
          </div>
          {google && (
            <>
              <GoogleButton label={tb('google')} mb="mb-5" />
              <Divider text={tb('orEmail')} bg="bg-surface" mb="mb-5" />
            </>
          )}
          <div className="space-y-5">
            <div>
              <p className="block text-sm font-medium text-foreground-secondary mb-1.5">{tb('emailLabel')}</p>
              <div className={INPUT}>you@company.com</div>
            </div>
            <Submit>{c.submit}</Submit>
          </div>
          <p className="mt-6 text-sm text-center text-foreground-secondary">
            {signin ? tb.rich('signin.footer', { link }) : tb.rich('signup.footer', { link })}
          </p>
        </div>
        <div className="ui-card mx-auto mt-10 w-full max-w-sm rounded-2xl border border-border-default bg-surface-elevated p-5 max-md:p-4 lg:hidden">
          <p className="text-base font-bold leading-snug text-foreground">{c.headline}</p>
          <ul className="mt-3 space-y-2.5">
            {points.map(p => (
              <li key={p.k} className="flex items-start gap-3 text-sm text-foreground-secondary">
                <Check cls={theme.accent} />
                <span className="min-w-0">{p.text}</span>
              </li>
            ))}
          </ul>
        </div>
      </main>
    </div>
  )
}
