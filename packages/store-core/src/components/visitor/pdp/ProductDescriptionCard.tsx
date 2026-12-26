import { useTranslations } from 'next-intl'
import ProductPitchLine from '@/components/storefront-ai/ProductPitchLine'

/** The product description card, with the AI pitch line; renders nothing without a description. */
export default function ProductDescriptionCard({ product }: { product: Record<string, any> }) {
  const t = useTranslations('storefront.product.description')
  if (!product.description) return null
  return (
    <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-6 max-md:p-4 sm:p-8 mb-8 max-md:mb-4">
      <h2 className="ui-heading text-2xl font-bold text-foreground mb-4">{t('title')}</h2>
      <p className="text-foreground-secondary leading-relaxed whitespace-pre-line">{product.description}</p>
      <ProductPitchLine
        productName={product.name}
        brand={product.brands?.name || null}
        category={product.categories?.name || null}
      />
    </div>
  )
}
