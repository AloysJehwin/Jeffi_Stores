import { formatMoney } from '@jeffi/i18n'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { demoTotal, type DemoLine } from './demo'

// Markup the cart and checkout parts share for the studio preview's sample lines.

// India's, for callers outside a store's config; the parts themselves use the store's (useStoreFormatters).
export const money = (n: number) => formatMoney(n)

export function DemoTotals({ lines, delivery = false }: { lines: DemoLine[]; delivery?: boolean }) {
  const t = useTranslations('checkout')
  const fmt = useStoreFormatters()
  const total = demoTotal(lines)
  const count = lines.reduce((s, l) => s + l.qty, 0)
  return (
    <div className="space-y-3">
      <div className="flex justify-between text-foreground-secondary">
        <span>{t('parts.subtotalItems', { count })}</span>
        <span>{fmt.money(total)}</span>
      </div>
      {delivery && (
        <div className="flex justify-between text-foreground-secondary text-sm">
          <span>{t('parts.delivery')}</span>
          <span>{t('parts.free')}</span>
        </div>
      )}
      <div className="border-t border-border-default pt-3 flex justify-between text-lg font-bold text-foreground">
        <span>{t('parts.total')}</span>
        <span>{fmt.money(total)}</span>
      </div>
      <p className="text-xs text-foreground-muted">{t('parts.allTaxes')}</p>
    </div>
  )
}
