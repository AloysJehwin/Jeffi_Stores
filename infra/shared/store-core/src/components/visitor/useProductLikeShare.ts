'use client'

import { useCallback, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useLocalizedHref, useLocaleRouter } from '@/components/i18n/LocaleRouting'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { useWishlist } from '@/contexts/WishlistContext'

/** Wishlist toggle + share shared by the product card and its quick-add popup. */
export function useProductLikeShare({
  id,
  slug,
  name,
  href,
}: {
  id: string
  slug: string
  name: string
  href: string
}) {
  const { user, unsure } = useAuth()
  const { showToast, showConfirm } = useToast()
  const router = useLocaleRouter()
  const localize = useLocalizedHref()
  const t = useTranslations('storefront')
  const { has, toggle } = useWishlist()
  const [wishlistLoading, setWishlistLoading] = useState(false)
  const isInWishlist = has(id)

  const handleWishlist = useCallback(
    async (e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (!user && !unsure) {
        showConfirm({
          title: t('product.wishlist.signInTitle'),
          message: t('product.wishlist.signInMessage'),
          confirmText: t('product.wishlist.signIn'),
          cancelText: t('product.wishlist.later'),
          type: 'info',
          onConfirm: () => router.push(`/login?redirect=/products/${slug}`),
        })
        return
      }
      setWishlistLoading(true)
      const result = await toggle(id)
      setWishlistLoading(false)
      if (result === 'added') showToast(t('product.wishlist.added'), 'success')
      else if (result === 'removed') showToast(t('product.wishlist.removed'), 'success')
      else showToast(t('product.wishlist.failed'), 'error')
    },
    [id, slug, user, unsure, toggle, router, showConfirm, showToast, t]
  )

  const handleShare = useCallback(
    async (e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const url = `${window.location.origin}${localize(href)}`
      const shareData = { title: name, text: t('share.checkOut', { name }), url }
      if (navigator.share) {
        try {
          await navigator.share(shareData)
        } catch {}
      } else {
        await navigator.clipboard.writeText(url)
        showToast(t('share.linkCopied'), 'success')
      }
    },
    [href, name, showToast, localize, t]
  )

  return { isInWishlist, wishlistLoading, handleWishlist, handleShare }
}
