import { getTranslations } from 'next-intl/server'
import { ecomMetadata } from '@controller/lib/ecom/seo'
import Link from '../EcomLink'
import { Eyebrow } from '../_ui'
import { Reveal, Stagger, StaggerItem, Zari } from '../_ui/motion'
import { TOOLS, isIndiaTool } from './registry'
import { IndiaBadge } from '../_visitor/Visitor'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return ecomMetadata({ path: '/tools', title: t('tools.metaTitle'), description: t('tools.metaDescription') })
}

const TONES = ['org-sand', 'org-peach', 'org-sage', 'org-rose', 'org-sand']

export default async function ToolsHubPage() {
  const t = await getTranslations('controller.ecom')
  return (
    <div className="text-foreground">
      <section className="relative overflow-hidden">
        <div aria-hidden className="ecom-float-slow absolute -top-28 -right-24 -z-10 h-[260px] w-[260px] rounded-full sm:-top-36 sm:h-[420px] sm:w-[420px]" style={{ background: 'radial-gradient(circle at 30% 30%, var(--org-gold-soft), var(--org-sand) 60%, transparent 72%)' }} />
        <div className="w-full px-4 sm:px-6 lg:px-12 pt-12 pb-8 sm:pt-20 sm:pb-10">
          <Reveal>
            <Eyebrow>{t('tools.eyebrow')}</Eyebrow>
            <h1 className="mt-3 font-display font-black text-5xl lg:text-7xl tracking-tight">{t('tools.title')}</h1>
            <p className="mt-4 sm:mt-5 text-lg text-foreground-secondary max-w-2xl">{t('tools.intro')}</p>
            <p className="mt-3 text-xs text-foreground-muted">{t('tools.privacyNote')}</p>
          </Reveal>
        </div>
        <Zari />
      </section>
      <section className="w-full px-4 sm:px-6 lg:px-12 py-10 sm:py-14">
        <Stagger as="ul" className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {TOOLS.map((tool, i) => (
            <StaggerItem as="li" key={tool.slug} className="flex min-w-0">
              <Link href={`/tools/${tool.slug}`} className={`ecom-lift ecom-focus flex min-w-0 flex-1 flex-col rounded-3xl sm:rounded-[2rem] p-6 sm:p-8 ${TONES[i]}`}>
                <h2 className="font-display font-black text-2xl break-words">{t(`tools.${tool.key}.name`)}</h2>
                {isIndiaTool(tool.key) && <IndiaBadge className="mt-2 self-start" />}
                <p className="mt-2 flex-1 text-sm text-foreground-secondary">{t(`tools.${tool.key}.blurb`)}</p>
                <span className="mt-5 org-burgundy-text text-sm font-display font-bold">{t('tools.open')}</span>
              </Link>
            </StaggerItem>
          ))}
        </Stagger>
      </section>
    </div>
  )
}
