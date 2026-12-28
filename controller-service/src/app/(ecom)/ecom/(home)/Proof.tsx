import { useTranslations } from 'next-intl'
import { ArrowUpRight, Languages, MousePointerClick, Store } from 'lucide-react'
import type { ReactNode } from 'react'

/** What a visitor can check for themselves: our own shop runs on it, the languages, a demo to click through. */
export default function Proof({ storeUrl, languages }: { storeUrl: string; languages: number }) {
  const t = useTranslations('controller.ecom')
  const link = 'ecom-focus mt-2 inline-flex items-center gap-1 text-sm font-semibold ecom-accent-text hover:underline max-md:min-h-control'
  return (
    <section aria-label={t('site.home.v3.proof.label')} className="w-full px-4 sm:px-6 lg:px-12">
      <ul className="grid gap-6 border-y border-border-default py-8 sm:grid-cols-3 sm:gap-8">
        <Fact icon={<Store className="h-5 w-5" aria-hidden />} title={t('site.home.v3.proof.storeTitle')} text={t('site.home.v3.proof.storeText')}>
          <a href={storeUrl} target="_blank" rel="noopener" className={link}>
            {t('site.home.v3.proof.storeLink')}
            <ArrowUpRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden />
          </a>
        </Fact>
        <Fact
          icon={<Languages className="h-5 w-5" aria-hidden />}
          title={t('site.home.v3.proof.languagesTitle', { count: languages })}
          text={t('site.home.v3.proof.languagesText')}
        />
        <Fact icon={<MousePointerClick className="h-5 w-5" aria-hidden />} title={t('site.home.v3.proof.demoTitle')} text={t('site.home.v3.proof.demoText')}>
          <a href="#demo-stage" className={link}>
            {t('site.home.v3.proof.demoLink')}
          </a>
        </Fact>
      </ul>
    </section>
  )
}

function Fact({ icon, title, text, children }: { icon: ReactNode; title: string; text: string; children?: ReactNode }) {
  return (
    <li className="flex min-w-0 gap-3">
      <span className="org-sand org-burgundy-text inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full">{icon}</span>
      <div className="min-w-0">
        <p className="font-display text-lg font-black text-foreground">{title}</p>
        <p className="mt-1 text-sm leading-relaxed text-foreground-secondary">{text}</p>
        {children}
      </div>
    </li>
  )
}
