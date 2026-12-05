import { useTranslations } from 'next-intl'
import { badgeCls } from '@/components/admin/kit'
interface DetailCategory {
  slug: string
  display_order: number
  is_active: boolean
  sku_prefix?: string | null
  description: string | null
  return_allowed?: boolean | null
  return_window_days?: number | null
  replacement_allowed?: boolean | null
  replacement_window_days?: number | null
}

interface Props {
  category: DetailCategory
  parentName?: string | null
  subCount?: number
  productCount?: number
}

function Row({ label, value }: { label: string; value: string | null }) {
  if (!value) return null
  return (
    <div className="flex items-start justify-between gap-4 py-2 border-b border-border-default last:border-0">
      <span className="text-xs font-medium text-foreground-muted flex-shrink-0">{label}</span>
      <span className="text-sm text-foreground text-right break-words min-w-0">{value}</span>
    </div>
  )
}

function policyText(t: ReturnType<typeof useTranslations>, allowed: boolean | null | undefined, days: number | null | undefined) {
  if (allowed == null) return null
  if (!allowed) return t('categories.policy.notAllowed')
  return days != null ? t('categories.policy.nDays', { days }) : t('categories.policy.allowed')
}

export default function CategoryMobileDetailBody({ category, parentName, subCount, productCount }: Props) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  return (
    <div className="px-5 py-4">
      <div className="mb-3">
        <span
          className={`${badgeCls(category.is_active ? 'green' : 'muted')}`}
        >
          {category.is_active ? tc('status.active') : tc('status.inactive')}
        </span>
      </div>
      <Row label={t('categories.labels.slug')} value={category.slug} />
      <Row label={t('categories.labels.parent')} value={parentName || null} />
      <Row label={t('categories.labels.order')} value={String(category.display_order)} />
      <Row label={t('categories.labels.skuPrefix')} value={category.sku_prefix || null} />
      {subCount != null && <Row label={t('categories.labels.subcategories')} value={String(subCount)} />}
      {productCount != null && <Row label={t('categories.labels.products')} value={String(productCount)} />}
      <Row label={t('categories.labels.returnPolicy')} value={policyText(t, category.return_allowed, category.return_window_days)} />
      <Row
        label={t('categories.labels.replacementPolicy')}
        value={policyText(t, category.replacement_allowed, category.replacement_window_days)}
      />
      <Row label={t('categories.labels.description')} value={category.description} />
    </div>
  )
}
