'use client'

import { useEffect, useState, useCallback } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import Link from '@/components/i18n/LocaleLink'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useToast } from '@/contexts/ToastContext'
import { REVIEW_TAGS } from './tags'
import ReviewSkeleton from './ReviewSkeleton'


interface ProductInfo {
  productId: string
  productName: string
  productImage: string | null
  alreadyReviewed: boolean
}

export default function ReviewPage() {
  const t = useTranslations('storefront')
  const tCommon = useTranslations('common.empty')
  const { showToast } = useToast()
  const searchParams = useSearchParams()
  const token = searchParams.get('token')
  const ratingParam = parseInt(searchParams.get('rating') ?? '0', 10)

  const [loading, setLoading] = useState(true)
  const [tokenError, setTokenError] = useState('')
  const [product, setProduct] = useState<ProductInfo | null>(null)

  const [rating, setRating] = useState(ratingParam >= 1 && ratingParam <= 5 ? ratingParam : 5)
  const [hoverRating, setHoverRating] = useState(0)
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [title, setTitle] = useState('')
  const [comment, setComment] = useState('')
  const [isGenerating, setIsGenerating] = useState(false)
  const [aiOff, setAiOff] = useState(false)
  const storeConfig = useStoreConfig()
  const aiEnabled = storeConfig.flags.aiStorefrontEnabled && !aiOff
  const storeName = storeConfig.identity.name || t('reviewPage.store')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)

  const fetchProduct = useCallback(async () => {
    if (!token) {
      setTokenError(t('reviewPage.missingToken'))
      setLoading(false)
      return
    }
    try {
      const res = await fetch(`/api/reviews/from-token?token=${encodeURIComponent(token)}`)
      const data = await res.json()
      if (!res.ok) {
        setTokenError(data.error || t('reviewPage.invalidLink'))
        setLoading(false)
        return
      }
      setProduct(data)
    } catch {
      setTokenError(t('reviewPage.loadFailed'))
    } finally {
      setLoading(false)
    }
  }, [token, t])

  useEffect(() => {
    fetchProduct()
  }, [fetchProduct])

  function toggleTag(tag: string) {
    setSelectedTags(prev => (prev.includes(tag) ? prev.filter(x => x !== tag) : [...prev, tag]))
  }

  async function handleGenerate() {
    if (!rating || !product) return
    setIsGenerating(true)
    try {
      const res = await fetch('/api/reviews/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productName: product.productName, rating, tags: selectedTags }),
      })
      if (res.status === 403) {
        setAiOff(true)
        return
      }
      const data = await res.json()
      if (data.review) setComment(data.review)
    } finally {
      setIsGenerating(false)
    }
  }

  async function handleSubmit() {
    if (!rating) {
      setError(t('reviewPage.needRating'))
      return
    }
    if (!comment.trim()) {
      setError(t('reviews.toast.needComment'))
      return
    }
    setError('')
    setIsSubmitting(true)
    try {
      const res = await fetch('/api/reviews/from-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          rating,
          title: title.trim() || undefined,
          comment: comment.trim(),
          tags: selectedTags,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || t('reviews.toast.submitFailed'), 'error')
        return
      }
      setSuccess(true)
    } catch {
      showToast(tCommon('error'), 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  if (loading) return <ReviewSkeleton storeName={storeName} rating={rating} />

  if (tokenError) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 max-w-sm w-full text-center">
          <div className="w-14 h-14 rounded-full bg-red-50 flex items-center justify-center mx-auto mb-4">
            <svg className="w-7 h-7 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
          </div>
          <h2 className="text-lg font-bold text-gray-800 mb-2">{t('reviewPage.linkExpired')}</h2>
          <p className="text-sm text-gray-500 mb-6">{tokenError}</p>
          <Link
            href="/"
            className="inline-flex items-center justify-center min-h-control md:min-h-0 px-5 py-2.5 max-md:py-2 rounded-lg bg-accent-500 text-white text-sm font-semibold hover:bg-accent-600 transition-colors"
          >
            {t('reviewPage.goToStore')}
          </Link>
        </div>
      </div>
    )
  }

  if (product?.alreadyReviewed) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 max-w-sm w-full text-center">
          <div className="w-14 h-14 rounded-full bg-yellow-50 flex items-center justify-center mx-auto mb-4">
            <span className="text-3xl">⭐</span>
          </div>
          <h2 className="text-lg font-bold text-gray-800 mb-2">{t('reviewPage.alreadyTitle')}</h2>
          <p className="text-sm text-gray-500 mb-6">
            {t('reviewPage.alreadyBody')}
          </p>
          <Link
            href="/"
            className="inline-flex items-center justify-center min-h-control md:min-h-0 px-5 py-2.5 max-md:py-2 rounded-lg bg-accent-500 text-white text-sm font-semibold hover:bg-accent-600 transition-colors"
          >
            {t('reviewPage.shopMore')}
          </Link>
        </div>
      </div>
    )
  }

  if (success) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 max-w-sm w-full text-center">
          <div className="w-14 h-14 rounded-full bg-green-50 flex items-center justify-center mx-auto mb-4">
            <svg className="w-7 h-7 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h2 className="text-lg font-bold text-gray-800 mb-2">{t('reviewPage.thanksTitle')}</h2>
          <p className="text-sm text-gray-500 mb-6">{t('reviewPage.thanksBody')}</p>
          <Link
            href="/"
            className="inline-flex items-center justify-center min-h-control md:min-h-0 px-5 py-2.5 max-md:py-2 rounded-lg bg-accent-500 text-white text-sm font-semibold hover:bg-accent-600 transition-colors"
          >
            {t('reviewPage.continueShopping')}
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 py-8 px-4">
      <div className="max-w-lg mx-auto">
        <div className="mb-6 text-center">
          <Link href="/" className="text-xl font-bold text-[#1a3a4a]">
            {storeName}
          </Link>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 space-y-6">
          <div>
            <h1 className="text-xl font-bold text-gray-800">{t('reviewPage.title')}</h1>
            <p className="text-sm text-gray-500 mt-1">{t('reviewPage.subtitle')}</p>
          </div>

          {/* Product */}
          {product && (
            <div className="flex items-center gap-3 py-3 border-y border-gray-100">
              {product.productImage && (
                <img
                  src={product.productImage}
                  alt={product.productName}
                  className="w-14 h-14 rounded-lg object-cover border border-gray-100 flex-shrink-0"
                />
              )}
              <p className="min-w-0 text-sm font-semibold text-gray-800 line-clamp-2">{product.productName}</p>
            </div>
          )}

          {/* Stars */}
          <div>
            <p className="text-sm font-medium text-gray-700 mb-2">
              {t('reviewPage.yourRating')} <span className="text-red-600 dark:text-red-400">*</span>
            </p>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map(n => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRating(n)}
                  onMouseEnter={() => setHoverRating(n)}
                  onMouseLeave={() => setHoverRating(0)}
                  aria-label={t('reviews.starAria', { count: n })}
                  aria-pressed={rating === n}
                  className="inline-flex items-center justify-center min-w-11 min-h-11 md:min-w-0 md:min-h-0 text-4xl leading-none transition-transform hover:scale-110"
                >
                  <span aria-hidden="true" className={(hoverRating || rating) >= n ? 'text-yellow-400' : 'text-gray-200'}>★</span>
                </button>
              ))}
            </div>
          </div>

          {/* Tags */}
          <div>
            <p className="text-sm font-medium text-gray-700 mb-2">
              {t.rich('reviewPage.liked', { muted: chunks => <span className="text-gray-400">{chunks}</span> })}
            </p>
            <div className="flex flex-wrap gap-2">
              {REVIEW_TAGS.map(({ value, key }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => toggleTag(value)}
                  aria-pressed={selectedTags.includes(value)}
                  className={`inline-flex items-center min-h-control md:min-h-0 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                    selectedTags.includes(value)
                      ? 'bg-[#e07b3f] text-white border-[#e07b3f]'
                      : 'bg-gray-50 text-gray-600 border-gray-200 hover:border-[#e07b3f]'
                  }`}
                >
                  {t(`reviews.tags.${key}`)}
                </button>
              ))}
            </div>
          </div>

          {/* AI generate */}
          {aiEnabled && (
            <button
              type="button"
              onClick={handleGenerate}
              disabled={!rating || isGenerating}
              className="w-full flex items-center justify-center gap-2 min-h-control md:min-h-0 py-2.5 max-md:py-1.5 px-4 rounded-lg border border-[#e07b3f] text-[#e07b3f] text-sm font-medium hover:bg-orange-50 disabled:opacity-40 transition-colors"
            >
              {isGenerating ? (
                <>
                  <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                  </svg>{' '}
                  {t('reviews.form.generating')}
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>{' '}
                  {t('reviews.form.generate')}
                </>
              )}
            </button>
          )}

          {/* Title */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              {t.rich('reviewPage.titleLabel', { muted: chunks => <span className="text-gray-400">{chunks}</span> })}
            </label>
            <input
              type="text"
              value={title}
              onChange={e => setTitle(e.target.value)}
              maxLength={120}
              enterKeyHint="next"
              placeholder={t('reviews.form.titlePlaceholder')}
              className="w-full px-3 py-2.5 max-md:h-control rounded-lg border border-gray-200 text-sm text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#e07b3f]/40 focus:border-[#e07b3f]"
            />
          </div>

          {/* Comment */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              {t('reviewPage.yourReview')} <span className="text-red-600 dark:text-red-400">*</span>
            </label>
            <textarea
              value={comment}
              onChange={e => setComment(e.target.value)}
              maxLength={2000}
              rows={4}
              placeholder={t('reviewPage.commentPlaceholder')}
              className="w-full px-3 py-2.5 rounded-lg border border-gray-200 text-sm text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#e07b3f]/40 focus:border-[#e07b3f] resize-none"
            />
          </div>

          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="w-full py-3 max-md:min-h-control rounded-lg bg-[#e07b3f] hover:bg-[#c9692e] text-white text-sm font-bold disabled:opacity-50 transition-colors"
          >
            {isSubmitting ? t('reviews.form.submitting') : t('reviews.form.submit')}
          </button>
        </div>
      </div>
    </div>
  )
}
