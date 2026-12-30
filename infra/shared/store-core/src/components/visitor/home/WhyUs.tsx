import { useTranslations } from 'next-intl'
import IconByName from './IconByName'
import { tileDefaultsFor } from '@/lib/catalog/homepage-sections'


export interface WhyUsItem {
  icon: string
  title: string
  desc: string
  color: string
}

interface WhyUsProps {
  title?: string | null
  eyebrow?: string | null
  items?: WhyUsItem[] | null
  flagshipCopy?: boolean
}
// The built-in tiles by their English title, translated; saved tiles show as written.
const BUILT_IN = new Map([
  ['Fast Delivery', 'fastDelivery'],
  ['Wide Range', 'wideRange'],
  ['24/7 Support', 'support'],
  ['Packed with care', 'packed'],
  ['Secure checkout', 'checkout'],
  ['Here to help', 'help'],
])

export default function WhyUs({ title, eyebrow, items, flagshipCopy = true }: WhyUsProps = {}) {
  const t = useTranslations('storefront.home.whyUs')
  const builtIn = (item: WhyUsItem): WhyUsItem => {
    const key = BUILT_IN.get(item.title)
    // i18n-keys: storefront.home.whyUs.*
    return key ? { ...item, title: t(`${key}.title`), desc: t(`${key}.desc`) } : item
  }
  const tiles = items && items.length > 0 ? items : ((tileDefaultsFor('why_us', flagshipCopy) ?? []) as unknown as WhyUsItem[]).map(builtIn)

  return (
    <section className="py-12 md:py-20 bg-surface-secondary">
      <div className="container mx-auto px-4">
        <div className="text-center mb-10">
          <p className="text-primary-500 text-[10px] font-black uppercase tracking-[0.2em] mb-2">
            {eyebrow || t('eyebrow')}
          </p>
          <h2 className="ui-heading text-2xl md:text-4xl font-black text-foreground tracking-tight">{title || (flagshipCopy ? t('title') : t('tenantTitle'))}</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 md:gap-6">
          {tiles.map(item => (
            <div
              key={item.title}
              className="ui-card relative bg-surface-elevated rounded-2xl border border-border-default p-6 md:p-8 overflow-hidden group hover:border-primary-400/50 hover:shadow-lg transition-all"
            >
              <div
                className={`w-12 h-12 rounded-xl flex items-center justify-center mb-5
                ${item.color === 'primary' ? 'bg-primary-100 dark:bg-primary-900/30' : item.color === 'accent' ? 'bg-accent-100 dark:bg-accent-900/30' : 'bg-secondary-100 dark:bg-secondary-800/50'}`}
              >
                <IconByName
                  name={item.icon}
                  className={`w-6 h-6 ${item.color === 'primary' ? 'text-primary-600 dark:text-primary-400' : item.color === 'accent' ? 'text-accent-600 dark:text-accent-400' : 'text-secondary-600 dark:text-secondary-400'}`}
                />
              </div>
              <h3 className="ui-heading text-lg font-black text-foreground mb-2">{item.title}</h3>
              <p className="text-sm text-foreground-secondary leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
