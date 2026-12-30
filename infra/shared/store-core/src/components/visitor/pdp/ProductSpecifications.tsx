import { Flame, Timer, TriangleAlert, Wine, type LucideIcon } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { buildSpecGroups, type HandlingFlag, type SpecGroup, type SpecRow, type SpecSource } from './spec-groups'
import ByRegion from '@/components/visitor/ByRegion'

const HANDLING: Record<HandlingFlag, { Icon: LucideIcon; tone: string }> = {
  fragile: {
    Icon: Wine,
    tone: 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-300',
  },
  hazardous: {
    Icon: TriangleAlert,
    tone: 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300',
  },
  flammable: {
    Icon: Flame,
    tone: 'bg-orange-100 dark:bg-orange-900/30 text-orange-800 dark:text-orange-300',
  },
  perishable: {
    Icon: Timer,
    tone: 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300',
  },
}

const CHIP =
  'ui-badge px-2 py-1 rounded-md text-xs font-medium bg-surface-secondary border border-border-default text-foreground'

function RowValue({ row }: { row: SpecRow }) {
  if (row.chips?.length) {
    return (
      <div className="flex flex-wrap gap-2 mt-1">
        {row.chips.map(chip => (
          <span key={chip} className={CHIP}>
            {chip}
          </span>
        ))}
      </div>
    )
  }
  // A measure ("10 × 20 cm") keeps its order inside right-to-left text.
  return <bdi>{row.value}</bdi>
}

/** The product page Specifications card; renders nothing when the product has no specs or handling flags. */
export default function ProductSpecifications({ product }: { product: SpecSource }) {
  const t = useTranslations('storefront.product.specs')
  const locale = useLocale()
  const { handling, groups } = buildSpecGroups(product, t, locale)
  // GST rates and HSN codes are Indian, and a store in Europe may have to give more days than the product says (the
  // returns tile names them): stores abroad get the card without those rows.
  const indian = [t('labels.gstRate'), t('labels.hsnCode'), t('labels.returnWindow')]
  const india = <SpecCard handling={handling} groups={groups} />
  if (!groups.some(g => g.rows.some(row => indian.includes(row.label)))) return india
  const abroad = groups.map(g => ({ ...g, rows: g.rows.filter(row => !indian.includes(row.label)) })).filter(g => g.rows.length > 0)
  return <ByRegion india={india} abroad={<SpecCard handling={handling} groups={abroad} />} />
}

function SpecCard({ handling, groups }: { handling: HandlingFlag[]; groups: SpecGroup[] }) {
  const t = useTranslations('storefront.product.specs')
  if (groups.length === 0 && handling.length === 0) return null

  return (
    <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-6 max-md:p-4 sm:p-8 mb-8 max-md:mb-4">
      <h2 className="ui-heading text-xl font-bold text-foreground mb-6">{t('title')}</h2>

      <div className="space-y-6">
        {handling.length > 0 && (
          <ul aria-label={t('handling')} className="flex flex-wrap gap-2">
            {handling.map(flag => {
              const { Icon, tone } = HANDLING[flag]
              return (
                <li
                  key={flag}
                  className={`ui-badge inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${tone}`}
                >
                  <Icon aria-hidden="true" className="w-3.5 h-3.5" />
                  {/* i18n-keys: storefront.product.specs.flags.* */}
                  {t(`flags.${flag}`)}
                </li>
              )
            })}
          </ul>
        )}

        {groups.map((group, i) => (
          <div key={group.id} className={i > 0 ? 'border-t border-border-default pt-6' : undefined}>
            <h3 className="ui-heading text-xs font-semibold uppercase tracking-wide text-foreground-muted mb-3">{group.title}</h3>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-12 gap-y-4">
              {group.rows.map((row, j) => (
                <div key={`${row.label}:${j}`}>
                  <dt className="text-xs text-foreground-muted mb-0.5">{row.label}</dt>
                  <dd
                    className={`font-semibold text-foreground break-words ${group.id === 'codes' ? 'text-xs' : 'text-sm'}`}
                  >
                    <RowValue row={row} />
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </div>
  )
}
