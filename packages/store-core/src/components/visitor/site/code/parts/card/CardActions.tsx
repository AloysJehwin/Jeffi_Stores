'use client'

import { useTranslations } from 'next-intl'
import { Heart } from 'lucide-react'
import QuickAddButton from '@/components/visitor/QuickAddButton'
import { useProductLikeShare } from '@/components/visitor/useProductLikeShare'
import { CardIcon, QUICK_ADD_CLASS, WISHLIST_CLASS, aboveLink, cardWord, iconRow, quickAddText, type CardIconName, type CardProduct } from './shared'

// The card's working buttons (QuickAdd, WishlistToggle), on the live store. They sit above the card's stretched link
// (relative z-10); the AI's className styles them. The studio preview draws the inert look-alikes in marks.tsx instead.

export function QuickAddPart({
  product: p,
  text,
  icon,
  className,
  portal,
}: {
  product: CardProduct
  text: string
  icon: CardIconName
  className?: string
  portal: 'storefront' | 'business'
}) {
  const t = useTranslations('storefront.siteProduct.card')
  const label = cardWord(text, t)
  return (
    <QuickAddButton
      productId={p.id}
      productName={p.name}
      slug={p.slug}
      hasVariants={p.hasVariants}
      inStock={p.inStock}
      imageUrl={p.image}
      brandName={p.brand}
      categoryName={p.category}
      displayPrice={p.price}
      pack={p.pack}
      mrp={p.mrp}
      discountPct={p.discountPct}
      priorPrice={portal === 'business' ? undefined : p.prior}
      isDigital={p.isDigital}
      portal={portal}
      quick
      triggerClassName="contents"
      buttonClassName={aboveLink(iconRow(className || QUICK_ADD_CLASS))}
      ariaLabel={`${label || cardWord(quickAddText(p), t)}: ${p.name}`}
      buttonContent={
        <>
          <CardIcon name={icon} />
          {label && <span>{label}</span>}
        </>
      }
    />
  )
}

export function WishlistTogglePart({ product: p, label, className }: { product: CardProduct; label?: string; className?: string }) {
  const t = useTranslations('storefront.siteProduct.card')
  const { isInWishlist, wishlistLoading, handleWishlist } = useProductLikeShare({ id: p.id, slug: p.slug, name: p.name, href: `/products/${p.slug}` })
  return (
    <button
      type="button"
      onClick={handleWishlist}
      disabled={wishlistLoading}
      aria-pressed={isInWishlist}
      aria-label={label ? undefined : isInWishlist ? t('wishlistRemove', { name: p.name }) : t('wishlistSave', { name: p.name })}
      className={aboveLink(iconRow(className || WISHLIST_CLASS))}
    >
      <Heart aria-hidden className={`h-[1.1em] w-[1.1em] shrink-0 transition-transform ${isInWishlist ? 'scale-110' : ''}`} fill={isInWishlist ? 'currentColor' : 'none'} strokeWidth={2} />
      {label && <span>{label}</span>}
    </button>
  )
}
