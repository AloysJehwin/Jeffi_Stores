import { useTranslations } from 'next-intl'
import CategoryIcon from '@/components/visitor/CategoryIcon'
import { badgeCls } from '@/components/admin/kit'
import Ltr from '@/components/ui/Ltr'

interface CardCategory {
  name: string
  slug: string
  icon_name: string | null
  display_order: number
  is_active: boolean
}

interface Props {
  category: CardCategory
  isSubcat?: boolean
  subCount?: number
  /** The list's columns the person shows: status, slug and order only where shown. */
  shown?: ReadonlySet<string>
}

export default function CategoryMobileCardBody({ category, isSubcat, subCount, shown }: Props) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const has = (key: string) => !shown || shown.has(key)
  return (
    <>
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`rounded-md flex items-center justify-center shrink-0 ${
              isSubcat ? 'w-6 h-6 bg-surface-secondary' : 'w-7 h-7 bg-accent-500/10'
            }`}
          >
            <CategoryIcon
              iconName={category.icon_name}
              categoryName={category.name}
              className={isSubcat ? 'w-3.5 h-3.5 text-foreground-muted' : 'w-4 h-4 text-accent-500'}
            />
          </div>
          {isSubcat && <span className="text-foreground-muted">&#9492;</span>}
          <span className={`truncate ${isSubcat ? 'text-sm text-foreground' : 'text-sm font-semibold text-foreground'}`} title={category.name}>
            {category.name}
          </span>
          {!isSubcat && subCount != null && subCount > 0 && (
            <span className="text-xs text-foreground-muted bg-surface-secondary px-1.5 py-0.5 rounded-full">
              {subCount}
            </span>
          )}
        </div>
        {has('status') && (
          <span
            className={`flex-shrink-0 ${badgeCls(category.is_active ? 'green' : 'muted')}`}
          >
            {category.is_active ? tc('status.active') : tc('status.inactive')}
          </span>
        )}
      </div>
      {(has('slug') || has('order')) && (
        <div className="flex items-center justify-between text-xs text-foreground-muted">
          {has('slug') && <span className="truncate" title={category.slug}><Ltr>{category.slug}</Ltr></span>}
          {has('order') && <span className={`flex-shrink-0 ${has('slug') ? 'ms-2' : 'ms-auto'}`}>{t('categories.mobile.order', { order: category.display_order })}</span>}
        </div>
      )}
    </>
  )
}
