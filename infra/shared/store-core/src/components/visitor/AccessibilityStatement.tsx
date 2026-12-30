import { useTranslations } from 'next-intl'

const MEASURES = ['keyboard', 'skip', 'focus', 'labels', 'contrast', 'motion'] as const
const LIMITS = ['payments', 'content', 'embeds'] as const

/** The accessibility statement every storefront, Showcase site and the Jeffi Commerce portal serves at /accessibility. */
export default function AccessibilityStatement({
  name,
  email,
  kind = 'store',
  abroad = false,
}: {
  name: string
  /** Where to report a problem: the store's contact email, else the platform's support address. */
  email?: string | null
  kind?: 'store' | 'showcase' | 'platform'
  /** A store outside India: no Indian standard or law. */
  abroad?: boolean
}) {
  const t = useTranslations('common.accessibility')
  const h2 = 'text-xl font-semibold text-foreground mt-8 mb-2'
  const p = 'text-foreground-secondary leading-relaxed'
  return (
    <article className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
      <h1 className="ui-heading text-3xl font-bold text-foreground">{t('title')}</h1>
      <p className={`${p} mt-4`}>{t('intro', { name })}</p>

      <h2 className={`ui-heading ${h2}`}>{t('standardTitle')}</h2>
      <p className={p}>{abroad ? t('abroad.standardBody') : t('standardBody')}</p>

      <h2 className={`ui-heading ${h2}`}>{t('coverTitle')}</h2>
      <p className={p}>{t('coverBody', { kind })}</p>

      <h2 className={`ui-heading ${h2}`}>{t('measuresTitle')}</h2>
      <ul className={`${p} list-disc ps-6 space-y-1`}>
        {MEASURES.map(m => (
          <li key={m}>{t(`measures.${m}`)}</li>
        ))}
      </ul>

      <h2 className={`ui-heading ${h2}`}>{t('limitsTitle')}</h2>
      <ul className={`${p} list-disc ps-6 space-y-1`}>
        {LIMITS.map(l => (
          <li key={l}>{t(`limits.${l}`)}</li>
        ))}
      </ul>

      <h2 className={`ui-heading ${h2}`}>{t('reportTitle')}</h2>
      <p className={p}>
        {email
          ? t.rich('reportBody', {
              email,
              link: chunks => (
                <a href={`mailto:${email}`} className="font-medium text-accent-600 underline underline-offset-2 break-words">
                  {chunks}
                </a>
              ),
            })
          : t('reportBodyNoEmail')}
      </p>
      <p className={`${p} mt-3`}>{t('acr')}</p>
    </article>
  )
}
