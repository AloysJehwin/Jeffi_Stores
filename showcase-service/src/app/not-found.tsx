import { useTranslations } from 'next-intl'

// Next marks a not-found page noindex; the page's generateMetadata titles it.
const ROOT = process.env.PLATFORM_ROOT_DOMAIN || 'jeffistores.in'

export default function NotFound() {
  const t = useTranslations('showcase')
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <h1 className="text-2xl font-bold text-foreground sm:text-3xl">{t('notFound.title')}</h1>
      <p className="max-w-md text-foreground-secondary">{t('notFound.body')}</p>
      <a href={`https://ecom.${ROOT}`} className="mt-6 inline-flex min-h-11 items-center text-sm text-foreground-muted underline underline-offset-2 hover:text-foreground">
        {t('notFound.cta')}
      </a>
    </main>
  )
}
