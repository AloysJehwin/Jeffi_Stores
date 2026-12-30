'use client'

import { useState, useEffect, useRef } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { useDialogA11y } from '@/lib/a11y/use-dialog'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
import ImgWithSkeleton from '@/components/ui/ImgWithSkeleton'
import AdminSelect from '@/components/admin/AdminSelect'

interface Review {
  id: string
  user_id: string
  rating: number
  title: string | null
  comment: string
  is_verified_purchase: boolean
  is_approved: boolean
  image_urls: string[]
  image_thumbnail_urls: string[]
  created_at: string
  users: {
    first_name: string
    last_name: string
  }
  // Set when the review is shown translated: the author's words and their language.
  original_title?: string | null
  original_comment?: string | null
  translated_from?: string
}

interface ProductReviewsProps {
  productId: string
  productName: string
}

// The tag itself goes to the review writer; only its label is translated.
// i18n-keys: storefront.reviews.tags.*
const TAG_KEYS: Record<string, string> = {
  'Great quality': 'greatQuality',
  'Fast delivery': 'fastDelivery',
  'Worth the price': 'worthPrice',
  'Exactly as described': 'asDescribed',
  'Well packed': 'wellPacked',
  'Will buy again': 'buyAgain',
  'Highly recommend': 'recommend',
  'Good quality': 'goodQuality',
  'Decent delivery': 'decentDelivery',
  'Good value': 'goodValue',
  'Mostly as described': 'mostlyAsDescribed',
  'Nicely packed': 'nicelyPacked',
  'Would consider again': 'considerAgain',
  'Average quality': 'averageQuality',
  'Delivery was okay': 'deliveryOkay',
  'Acceptable price': 'acceptablePrice',
  'Somewhat as described': 'somewhatAsDescribed',
  'Packaging could improve': 'packagingImprove',
  'Below expectations': 'belowExpectations',
  'Delayed delivery': 'delayedDelivery',
  'Not worth the price': 'notWorthPrice',
  'Not as described': 'notAsDescribed',
  'Poor packaging': 'poorPackaging',
  'Very poor quality': 'veryPoorQuality',
  'Very late delivery': 'veryLateDelivery',
  'Not worth it': 'notWorthIt',
  'Totally different product': 'totallyDifferent',
  'Damaged on arrival': 'damagedOnArrival',
}

function StarRow({
  rating,
  interactive = false,
  onRate,
  hoverRating,
  onHover,
  size = 'md',
}: {
  rating: number
  interactive?: boolean
  onRate?: (n: number) => void
  hoverRating?: number
  onHover?: (n: number) => void
  size?: 'sm' | 'md' | 'lg'
}) {
  const t = useTranslations('storefront.reviews')
  const dim = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-7 h-7' : 'w-5 h-5'
  const active = interactive ? hoverRating || rating : rating
  return (
    <div className="flex gap-0.5" onMouseLeave={() => interactive && onHover?.(0)}>
      {[1, 2, 3, 4, 5].map(star => (
        <button
          key={star}
          type={interactive ? 'button' : 'button'}
          disabled={!interactive}
          onClick={() => interactive && onRate?.(star)}
          onMouseEnter={() => interactive && onHover?.(star)}
          className={
            interactive
              ? 'inline-flex items-center justify-center min-w-11 min-h-11 md:min-w-0 md:min-h-0 cursor-pointer hover:scale-110 transition-transform'
              : 'cursor-default pointer-events-none'
          }
          tabIndex={interactive ? 0 : -1}
          aria-label={interactive ? t('starAria', { count: star }) : undefined}
        >
          <svg
            className={`${dim} ${star <= active ? 'text-yellow-400' : 'text-border-default'}`}
            viewBox="0 0 24 24"
            fill={star <= active ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth={star <= active ? 0 : 1.5}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z"
            />
          </svg>
        </button>
      ))}
    </div>
  )
}

function languageName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}

function TranslatedNote({ review, original, onToggle }: { review: Review; original: boolean; onToggle: () => void }) {
  const t = useTranslations('storefront.reviews')
  const locale = useLocale()
  if (!review.translated_from) return null
  return (
    <p className="text-xs text-foreground-muted mt-1">
      {t('translatedFrom', { language: languageName(review.translated_from, locale) })} ·{' '}
      <button type="button" onClick={onToggle} className="relative hit-44 text-accent-600 dark:text-accent-400 hover:underline font-medium">
        {original ? t('showTranslation') : t('showOriginal')}
      </button>
    </p>
  )
}

function RatingBar({
  star,
  count,
  total,
  isActive,
  onClick,
}: {
  star: number
  count: number
  total: number
  isActive: boolean
  onClick: () => void
}) {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0
  return (
    <button
      type="button"
      onClick={onClick}
      className={`ui-btn w-full flex items-center gap-2 text-xs px-1 py-0.5 min-h-control md:min-h-0 rounded transition-colors ${isActive ? 'bg-accent-50 dark:bg-accent-900/20' : 'hover:bg-surface-secondary'} ${count === 0 ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
      disabled={count === 0}
    >
      <span
        className={`w-3 text-end ${isActive ? 'text-accent-600 dark:text-accent-400 font-semibold' : 'text-foreground-muted'}`}
      >
        {star}
      </span>
      <svg className="w-3.5 h-3.5 text-yellow-400 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
      </svg>
      <div className="flex-1 h-1.5 bg-border-default rounded-full overflow-hidden">
        <div className="h-full bg-yellow-400 rounded-full transition-all" style={{ width: `${pct}%` }} />
      </div>
      <span className="w-6 text-foreground-muted">{count}</span>
    </button>
  )
}

export default function ProductReviews({ productId, productName }: ProductReviewsProps) {
  const t = useTranslations('storefront.reviews')
  const tCommon = useTranslations('common.actions')
  const tProduct = useTranslations('storefront.product.reviews')
  const tGallery = useTranslations('storefront.product.gallery')
  const locale = useLocale()
  const fmt = useStoreFormatters()
  const { user, isLoading: authLoading, unsure } = useAuth()
  const { showToast } = useToast()
  const router = useLocaleRouter()
  const editLinkHandled = useRef(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const portalHeaders: Record<string, string> = user?.isBusiness ? { 'X-Auth-Portal': 'business' } : {}
  const [reviews, setReviews] = useState<Review[]>([])
  const [originals, setOriginals] = useState<ReadonlySet<string>>(() => new Set())
  const textOf = (r: Review) =>
    r.translated_from && originals.has(r.id)
      ? { title: r.original_title ?? null, comment: r.original_comment ?? r.comment }
      : { title: r.title, comment: r.comment }
  const toggleOriginal = (id: string) =>
    setOriginals(prev => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const [isLoading, setIsLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [showForm, setShowForm] = useState(false)

  const [rating, setRating] = useState(5)
  const [hoverRating, setHoverRating] = useState(0)
  const [title, setTitle] = useState('')
  const [comment, setComment] = useState('')
  const [images, setImages] = useState<File[]>([])
  const [imagePreviews, setImagePreviews] = useState<string[]>([])
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [isGenerating, setIsGenerating] = useState(false)
  const [aiOff, setAiOff] = useState(false)
  const aiEnabled = useStoreConfig().flags.aiStorefrontEnabled && !aiOff
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)
  const [expandedReview, setExpandedReview] = useState<Review | null>(null)
  const [editingReview, setEditingReview] = useState<Review | null>(null)
  const formPanelRef = useRef<HTMLDivElement>(null)
  const closeForm = () => {
    setShowForm(false)
    setEditingReview(null)
    setSelectedTags([])
  }
  useDialogA11y(showForm || !!editingReview, formPanelRef, closeForm)
  const [editRating, setEditRating] = useState(5)
  const [editHoverRating, setEditHoverRating] = useState(0)
  const [editTitle, setEditTitle] = useState('')
  const [editComment, setEditComment] = useState('')
  const [editImages, setEditImages] = useState<File[]>([])
  const [editImagePreviews, setEditImagePreviews] = useState<string[]>([])
  const [editExistingUrls, setEditExistingUrls] = useState<string[]>([])
  const [editExistingThumbUrls, setEditExistingThumbUrls] = useState<string[]>([])
  const [isEditSubmitting, setIsEditSubmitting] = useState(false)
  const [filterStar, setFilterStar] = useState<number | null>(null)
  const [sortBy, setSortBy] = useState<'recent' | 'highest' | 'lowest' | 'helpful'>('recent')
  const [visibleCount, setVisibleCount] = useState(5)

  useEffect(() => {
    if (!lightboxUrl) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxUrl(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightboxUrl])

  useEffect(() => {
    if (!expandedReview) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpandedReview(null)
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [expandedReview])

  useEffect(() => {
    if (!editingReview) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditingReview(null)
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [editingReview])

  useEffect(() => {
    if (!showForm) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowForm(false)
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [showForm])

  useEffect(() => {
    fetchReviews()
  }, [productId, locale])

  // ?review=edit (the "add a photo" email link) opens the customer's own review for editing,
  // after sending them through sign-in if needed.
  useEffect(() => {
    if (editLinkHandled.current || authLoading || isLoading) return
    const url = new URL(window.location.href)
    if (url.searchParams.get('review') !== 'edit') return
    editLinkHandled.current = true
    if (!user) {
      router.push(`/login?redirect=${encodeURIComponent(url.pathname + url.search)}`)
      return
    }
    url.searchParams.delete('review')
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)
    const ownReview = reviews.find(r => r.user_id === user.id)
    if (!ownReview) {
      showToast(t('toast.notFound'), 'info')
      return
    }
    rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    openEdit(ownReview)
  }, [authLoading, isLoading, user, reviews, t])

  function handleImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []).slice(0, 3)
    setImages(files)
    setImagePreviews(files.map(f => URL.createObjectURL(f)))
  }

  function removeImage(idx: number) {
    setImages(prev => prev.filter((_, i) => i !== idx))
    setImagePreviews(prev => {
      URL.revokeObjectURL(prev[idx])
      return prev.filter((_, i) => i !== idx)
    })
  }

  function openEdit(review: Review) {
    setEditingReview(review)
    setEditRating(review.rating)
    // The author edits their own words, never a translation of them.
    setEditTitle((review.translated_from ? review.original_title : review.title) || '')
    setEditComment(review.translated_from ? (review.original_comment ?? review.comment) : review.comment)
    setEditHoverRating(0)
    setEditImages([])
    setEditImagePreviews([])
    setEditExistingUrls(review.image_urls || [])
    setEditExistingThumbUrls(review.image_thumbnail_urls || [])
  }

  function handleEditImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const totalExisting = editExistingUrls.length
    const slots = Math.max(0, 3 - totalExisting)
    const files = Array.from(e.target.files || []).slice(0, slots)
    setEditImages(files)
    setEditImagePreviews(files.map(f => URL.createObjectURL(f)))
  }

  function removeEditExistingImage(idx: number) {
    setEditExistingUrls(prev => prev.filter((_, i) => i !== idx))
    setEditExistingThumbUrls(prev => prev.filter((_, i) => i !== idx))
  }

  function removeEditNewImage(idx: number) {
    setEditImages(prev => prev.filter((_, i) => i !== idx))
    setEditImagePreviews(prev => {
      URL.revokeObjectURL(prev[idx])
      return prev.filter((_, i) => i !== idx)
    })
  }

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingReview) return
    if (!editComment.trim()) {
      showToast(t('toast.needComment'), 'warning')
      return
    }
    setIsEditSubmitting(true)
    try {
      const fd = new FormData()
      fd.append('reviewId', editingReview.id)
      fd.append('rating', String(editRating))
      fd.append('comment', editComment.trim())
      if (editTitle.trim()) fd.append('title', editTitle.trim())
      fd.append('existingImageUrls', JSON.stringify(editExistingUrls))
      fd.append('existingImageThumbUrls', JSON.stringify(editExistingThumbUrls))
      for (const img of editImages) fd.append('images', img)
      const res = await fetch('/api/reviews', {
        method: 'PATCH',
        body: fd,
        credentials: 'include',
        headers: portalHeaders,
      })
      const data = await res.json()
      if (res.ok) {
        showToast(data.message || t('toast.updated'), 'success')
        setEditingReview(null)
        setEditImages([])
        setEditImagePreviews([])
        fetchReviews()
      } else {
        showToast(data.error || t('toast.updateFailed'), 'error')
      }
    } catch {
      showToast(t('toast.updateFailed'), 'error')
    } finally {
      setIsEditSubmitting(false)
    }
  }

  const fetchReviews = async () => {
    try {
      const res = await fetch(`/api/reviews?productId=${productId}&locale=${encodeURIComponent(locale)}`)
      if (res.ok) {
        const data = await res.json()
        setReviews(data.reviews || [])
      }
    } catch {
    } finally {
      setIsLoading(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user && !unsure) {
      showToast(t('toast.loginSubmit'), 'warning')
      router.push(`/login?redirect=/products/${productName.toLowerCase().replace(/\s+/g, '-')}`)
      return
    }
    if (!comment.trim()) {
      showToast(t('toast.needComment'), 'warning')
      return
    }
    setIsSubmitting(true)
    try {
      const fd = new FormData()
      fd.append('productId', productId)
      fd.append('rating', String(rating))
      fd.append('comment', comment.trim())
      if (title.trim()) fd.append('title', title.trim())
      for (const img of images) fd.append('images', img)

      const res = await fetch('/api/reviews', {
        method: 'POST',
        body: fd,
        credentials: 'include',
        headers: portalHeaders,
      })
      const data = await res.json()
      if (res.ok) {
        showToast(data.message || t('toast.submitted'), 'success')
        setShowForm(false)
        setRating(5)
        setTitle('')
        setComment('')
        setImages([])
        setImagePreviews([])
        setSelectedTags([])
        fetchReviews()
      } else {
        showToast(data.error || t('toast.submitFailed'), 'error')
      }
    } catch {
      showToast(t('toast.submitFailed'), 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  const REVIEW_TAGS: Record<number, string[]> = {
    5: [
      'Great quality',
      'Fast delivery',
      'Worth the price',
      'Exactly as described',
      'Well packed',
      'Will buy again',
      'Highly recommend',
    ],
    4: [
      'Good quality',
      'Decent delivery',
      'Good value',
      'Mostly as described',
      'Nicely packed',
      'Would consider again',
    ],
    3: ['Average quality', 'Delivery was okay', 'Acceptable price', 'Somewhat as described', 'Packaging could improve'],
    2: ['Below expectations', 'Delayed delivery', 'Not worth the price', 'Not as described', 'Poor packaging'],
    1: ['Very poor quality', 'Very late delivery', 'Not worth it', 'Totally different product', 'Damaged on arrival'],
  }

  const activeTags = REVIEW_TAGS[rating] || []

  function toggleTag(tag: string) {
    setSelectedTags(prev => (prev.includes(tag) ? prev.filter(x => x !== tag) : [...prev, tag].slice(0, 4)))
  }

  const handleGenerateReview = async () => {
    setIsGenerating(true)
    try {
      const res = await fetch('/api/reviews/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productName, rating, tags: selectedTags }),
      })
      if (res.status === 403) {
        setAiOff(true)
        return
      }
      const data = await res.json()
      if (res.ok && data.review) {
        setComment(data.review)
      } else {
        showToast(data.error || t('toast.generateFailed'), 'error')
      }
    } catch {
      showToast(t('toast.unreachable'), 'error')
    } finally {
      setIsGenerating(false)
    }
  }

  const approved = reviews.filter(r => r.is_approved)
  const avg = approved.length > 0 ? approved.reduce((s, r) => s + r.rating, 0) / approved.length : 0
  const avgDisplay = avg.toFixed(1)

  const ratingCounts = [5, 4, 3, 2, 1].map(star => ({
    star,
    count: approved.filter(r => r.rating === star).length,
  }))

  const filteredReviews = filterStar ? reviews.filter(r => r.rating === filterStar) : reviews
  const sortedReviews = [...filteredReviews].sort((a, b) => {
    const aOwn = user && a.user_id === user.id ? 1 : 0
    const bOwn = user && b.user_id === user.id ? 1 : 0
    if (bOwn !== aOwn) return bOwn - aOwn
    if (sortBy === 'highest')
      return b.rating - a.rating || new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    if (sortBy === 'lowest')
      return a.rating - b.rating || new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    const aScore = (a.image_urls?.length > 0 ? 2 : 0) + (a.rating >= 4 ? 1 : 0)
    const bScore = (b.image_urls?.length > 0 ? 2 : 0) + (b.rating >= 4 ? 1 : 0)
    if (bScore !== aScore) return bScore - aScore
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  })
  const visibleReviews = sortedReviews.slice(0, visibleCount)
  const hasMore = sortedReviews.length > visibleCount

  return (
    <div ref={rootRef} id="reviews" className="mt-10 sm:mt-14 scroll-mt-20">
      {/* Section title — always on top, sticky */}
      <div className="sticky top-16 lg:top-[80px] z-10 bg-surface py-3 mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4">
        <div>
          <p className="ui-heading text-accent-500 text-xs font-bold uppercase tracking-widest mb-0.5">{t('eyebrow')}</p>
          <h2 className="ui-heading text-xl sm:text-2xl font-extrabold text-foreground">{t('title')}</h2>
        </div>
        <div className="flex items-center gap-3 sm:shrink-0">
          {reviews.length > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <span className="text-foreground-muted hidden sm:inline">{t('sortBy')}</span>
              <div className="w-36 sm:w-40">
                <AdminSelect
                  value={sortBy}
                  onChange={val => {
                    setSortBy(val as any)
                    setVisibleCount(5)
                  }}
                  options={[
                    { value: 'recent', label: t('sort.recent') },
                    { value: 'highest', label: t('sort.highest') },
                    { value: 'lowest', label: t('sort.lowest') },
                  ]}
                  sm
                />
              </div>
            </label>
          )}
          {!showForm &&
            (() => {
              const ownReview = user ? reviews.find(r => r.user_id === user.id) : null
              if (ownReview) {
                return (
                  <button
                    onClick={() => openEdit(ownReview)}
                    className="ui-btn inline-flex min-h-11 max-md:min-h-control items-center gap-2 bg-surface-elevated hover:bg-surface-secondary border border-border-secondary text-foreground px-4 py-2 max-md:py-1.5 rounded-lg text-sm font-semibold transition-colors"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                      />
                    </svg>
                    <span className="hidden sm:inline">{t('editYours')}</span>
                    <span className="sm:hidden">{tCommon('edit')}</span>
                  </button>
                )
              }
              return (
                <button
                  onClick={() => {
                    if (!user && !unsure) {
                      showToast(t('toast.loginWrite'), 'warning')
                      router.push(`/login?redirect=/products/${productName.toLowerCase().replace(/\s+/g, '-')}`)
                      return
                    }
                    setShowForm(true)
                  }}
                  className="ui-btn inline-flex min-h-11 max-md:min-h-control items-center gap-2 bg-accent-500 hover:bg-accent-600 text-white px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                    />
                  </svg>
                  <span className="hidden sm:inline">{t('write')}</span>
                  <span className="sm:hidden">{t('writeShort')}</span>
                </button>
              )
            })()}
        </div>
      </div>

      {/* Two-column layout: left = rating summary (sticky), right = sort/write + review list */}
      {!isLoading && reviews.length === 0 ? (
        <div className="ui-card bg-surface-elevated border border-border-default rounded-xl p-8 max-md:px-4 sm:p-12 flex flex-col items-center gap-4 text-center">
          <div className="w-16 h-16 rounded-full bg-surface-secondary flex items-center justify-center">
            <svg
              className="w-8 h-8 text-foreground-muted"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.5} aria-hidden="true">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z"
              />
            </svg>
          </div>
          <div>
            <p className="text-base font-semibold text-foreground">{t('none')}</p>
            <p className="text-sm text-foreground-muted mt-1">
              {t('noneHint')}
            </p>
          </div>
          <div className="flex gap-0.5 opacity-30">
            {[1, 2, 3, 4, 5].map(s => (
              <svg key={s} className="w-6 h-6 text-yellow-400" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
              </svg>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-col lg:flex-row gap-6 items-start">
          {/* Left column — rating summary only (sticky) */}
          <div className="w-full lg:w-64 lg:shrink-0 lg:sticky lg:top-[160px] lg:self-start space-y-4">
            {isLoading ? (
              <div className="ui-card bg-surface-elevated border border-border-default rounded-xl p-5 max-md:p-4 shadow-sm animate-pulse">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-12 h-12 bg-surface-secondary rounded" />
                  <div className="flex-1">
                    <div className="h-3 bg-surface-secondary rounded w-24 mb-2" />
                    <div className="h-2 bg-surface-secondary rounded w-16" />
                  </div>
                </div>
                <div className="space-y-2">
                  {[1, 2, 3, 4, 5].map(i => (
                    <div key={i} className="h-2 bg-surface-secondary rounded" />
                  ))}
                </div>
              </div>
            ) : approved.length > 0 ? (
              <div className="ui-card bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5 shadow-sm">
                <div className="flex items-center gap-3 mb-4">
                  <span className="text-5xl font-black text-foreground leading-none">{avgDisplay}</span>
                  <div>
                    <StarRow rating={Math.round(avg)} size="md" />
                    <p className="text-xs text-foreground-muted mt-1">
                      {tProduct('count', { count: approved.length })}
                    </p>
                  </div>
                </div>
                <div className="space-y-1.5">
                  {ratingCounts.map(({ star, count }) => (
                    <RatingBar
                      key={star}
                      star={star}
                      count={count}
                      total={approved.length}
                      isActive={filterStar === star}
                      onClick={() => {
                        setFilterStar(filterStar === star ? null : star)
                        setVisibleCount(5)
                      }}
                    />
                  ))}
                </div>
                {filterStar && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterStar(null)
                      setVisibleCount(5)
                    }}
                    className="text-xs text-accent-600 dark:text-accent-400 hover:underline mt-2"
                  >
                    {t('clearFilter')}
                  </button>
                )}
              </div>
            ) : (
              <div className="ui-card bg-surface-elevated border border-border-default rounded-xl p-5 max-md:p-4 shadow-sm flex flex-col items-center gap-3 text-center">
                <div className="w-12 h-12 rounded-full bg-surface-secondary flex items-center justify-center">
                  <svg
                    className="w-6 h-6 text-foreground-muted"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={1.5} aria-hidden="true">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z"
                    />
                  </svg>
                </div>
                <div>
                  <p className="text-sm font-semibold text-foreground">{t('noRatings')}</p>
                  <p className="text-xs text-foreground-muted mt-0.5">{t('rateFirst')}</p>
                </div>
                <div className="flex gap-0.5 opacity-30">
                  {[1, 2, 3, 4, 5].map(s => (
                    <svg key={s} className="w-5 h-5 text-yellow-400" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
                    </svg>
                  ))}
                </div>
              </div>
            )}

            {/* Write Review Form moved to modal overlay below */}
          </div>

          {/* Right column — reviews list */}
          <div className="flex-1 min-w-0 w-full">
            {isLoading ? (
              <div role="status" aria-busy="true" data-testid="reviews-skeleton" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <span className="sr-only">{t('loading')}</span>
                {[1, 2, 3].map(i => (
                  <div
                    key={i}
                    className={`ui-card bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5 animate-pulse${i === 3 ? ' hidden xl:block' : ''}`}
                  >
                    <div className="flex items-start gap-3 mb-3">
                      <div className="w-9 h-9 rounded-full bg-surface-secondary shrink-0" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3 bg-surface-secondary rounded w-1/2" />
                        <div className="h-2.5 bg-surface-secondary rounded w-1/3" />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <div className="h-2.5 bg-surface-secondary rounded" />
                      <div className="h-2.5 bg-surface-secondary rounded w-11/12" />
                      <div className="h-2.5 bg-surface-secondary rounded w-3/4" />
                    </div>
                  </div>
                ))}
              </div>
            ) : reviews.length === 0 ? (
              <div className="ui-card bg-surface-elevated border border-border-default rounded-xl py-14 flex flex-col items-center gap-3">
                <svg className="w-12 h-12 text-foreground-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                  />
                </svg>
                <p className="font-semibold text-foreground">{t('none')}</p>
                <p className="text-sm text-foreground-muted">{t('noneHintShort')}</p>
              </div>
            ) : (
              <div className="space-y-4">
                {filterStar && (
                  <div className="flex items-center justify-between gap-3 flex-wrap text-xs text-foreground-muted bg-accent-50 dark:bg-accent-900/20 px-3 py-2 rounded-lg">
                    <span>
                      {t('showing', { count: sortedReviews.length, stars: filterStar })}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setFilterStar(null)
                        setVisibleCount(5)
                      }}
                      className="text-accent-600 dark:text-accent-400 hover:underline font-medium"
                    >
                      {t('clearFilter')}
                    </button>
                  </div>
                )}
                {visibleReviews.map(review => {
                  const initials =
                    `${review.users.first_name?.[0] || ''}${review.users.last_name?.[0] || ''}`.toUpperCase() || '?'
                  return (
                    <div
                      key={review.id}
                      className="ui-card bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5"
                    >
                      <div className="flex items-start gap-3 mb-3">
                        <div className="w-9 h-9 rounded-full bg-accent-100 dark:bg-accent-900/40 flex items-center justify-center text-sm font-bold text-accent-700 dark:text-accent-300 shrink-0">
                          {initials}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="font-semibold text-sm text-foreground">
                              {review.users.first_name} {review.users.last_name}
                            </span>
                            <StarRow rating={review.rating} size="sm" />
                            {review.is_approved && (
                              <span className="ui-badge inline-flex items-center gap-1 bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400 text-xs px-2 py-0.5 rounded-full font-medium">
                                <svg
                                  className="w-3 h-3"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth={2.5} aria-hidden="true">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                </svg>
                                {t('verified')}
                              </span>
                            )}
                            <span className="text-xs text-foreground-muted ms-auto shrink-0">
                              {fmt.date(review.created_at, {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric',
                              })}
                            </span>
                            {user && review.user_id === user.id && (
                              <button
                                type="button"
                                onClick={() => openEdit(review)}
                                className="relative hit-44 inline-flex items-center gap-1 text-xs text-accent-600 dark:text-accent-400 hover:underline font-medium shrink-0"
                              >
                                <svg
                                  className="w-3 h-3"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                  strokeWidth={2} aria-hidden="true">
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                                  />
                                </svg>
                                {tCommon('edit')}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {!review.is_approved && <p className="text-xs text-foreground-muted mb-2">{t('waiting')}</p>}
                      {textOf(review).title && <p className="font-semibold text-sm text-foreground mb-1">{textOf(review).title}</p>}
                      <div className="flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-foreground-secondary leading-relaxed line-clamp-2 whitespace-pre-wrap">
                            {textOf(review).comment}
                          </p>
                          <TranslatedNote review={review} original={originals.has(review.id)} onToggle={() => toggleOriginal(review.id)} />
                          {textOf(review).comment.length > 120 && (
                            <button
                              type="button"
                              onClick={() => setExpandedReview(review)}
                              className="relative hit-44 text-xs text-accent-600 dark:text-accent-400 hover:underline mt-0.5 font-medium"
                            >
                              {t('readMore')}
                            </button>
                          )}
                        </div>
                        {review.image_urls?.length > 0 && (
                          <div className="flex gap-1.5 shrink-0">
                            {review.image_urls.slice(0, 3).map((url, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => setLightboxUrl(url)}
                                aria-label={tGallery('showImage', { number: idx + 1 })}
                                className="ui-media w-16 h-16 sm:w-20 sm:h-20 rounded-lg overflow-hidden border border-border-secondary hover:border-accent-500 transition-colors"
                              >
                                <ImgWithSkeleton
                                  src={review.image_thumbnail_urls?.[idx] || url}
                                  alt=""
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
                {visibleReviews.length === 0 && (
                  <div className="ui-card bg-surface-elevated border border-border-default rounded-xl py-10 flex flex-col items-center gap-2">
                    <p className="text-sm text-foreground-muted">{t('noneWithStars', { stars: filterStar ?? '' })}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setFilterStar(null)
                        setVisibleCount(5)
                      }}
                      className="text-sm text-accent-600 dark:text-accent-400 hover:underline"
                    >
                      {t('clearFilter')}
                    </button>
                  </div>
                )}
                {hasMore && (
                  <button
                    type="button"
                    onClick={() => setVisibleCount(c => c + 5)}
                    className="ui-btn w-full py-3 max-md:min-h-control rounded-xl border border-border-secondary text-sm font-semibold text-foreground hover:bg-surface-secondary transition-colors"
                  >
                    {t('showMore', { count: sortedReviews.length - visibleCount })}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Write / Edit Review Modal */}
      {(showForm || editingReview) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto"
          onClick={() => {
            setShowForm(false)
            setEditingReview(null)
            setSelectedTags([])
          }}
        >
          <div
            ref={formPanelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="review-form-title"
            className="ui-raised bg-surface-elevated rounded-xl border border-border-default shadow-2xl w-full max-w-lg my-8 max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border-default sticky top-0 bg-surface-elevated z-10">
              <h3 id="review-form-title" className="ui-heading text-base font-bold text-foreground">
                {editingReview ? t('form.editTitle') : t('write')}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false)
                  setEditingReview(null)
                  setSelectedTags([])
                }}
                className="ui-btn inline-flex min-h-[24px] min-w-[24px] items-center justify-center p-1 text-foreground-muted hover:text-foreground rounded-lg transition-colors"
                aria-label={tCommon('close')}
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <form onSubmit={editingReview ? handleEditSubmit : handleSubmit} className="p-5 space-y-4">
              <div>
                <p id="review-rating-label" className="block text-sm font-medium text-foreground-secondary mb-2">{t('form.rating')}</p>
                <StarRow
                  rating={editingReview ? editRating : rating}
                  interactive
                  onRate={n => {
                    if (editingReview) {
                      setEditRating(n)
                    } else {
                      setRating(n)
                      setSelectedTags([])
                    }
                  }}
                  hoverRating={editingReview ? editHoverRating : hoverRating}
                  onHover={editingReview ? setEditHoverRating : setHoverRating}
                  size="lg"
                />
                <p className="text-xs text-foreground-muted mt-1">
                  {
                    ['', t('words.poor'), t('words.fair'), t('words.good'), t('words.veryGood'), t('words.excellent')][
                      editingReview ? editHoverRating || editRating : hoverRating || rating
                    ]
                  }
                </p>
              </div>

              <div>
                <label htmlFor="review-title" className="block text-sm font-medium text-foreground-secondary mb-1.5">
                  {t.rich('form.titleLabel', { muted: chunks => <span className="text-foreground-muted font-normal">{chunks}</span> })}
                </label>
                <input
                  id="review-title"
                  type="text"
                  value={editingReview ? editTitle : title}
                  onChange={e => (editingReview ? setEditTitle(e.target.value) : setTitle(e.target.value))}
                  placeholder={t('form.titlePlaceholder')}
                  maxLength={255}
                  className="ui-input w-full px-3 py-2.5 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent text-sm"
                />
              </div>

              {!editingReview && aiEnabled && (
                <div>
                  <label className="block text-sm font-medium text-foreground-secondary mb-2">
                    {t.rich('form.standsOut', { muted: chunks => <span className="text-foreground-muted font-normal">{chunks}</span> })}
                  </label>
                  <div className="flex flex-wrap gap-2 mb-3">
                    {activeTags.map(tag => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTag(tag)}
                        className={`ui-btn px-3 py-1.5 min-h-control md:min-h-0 rounded-full text-xs font-medium border transition-all ${
                          selectedTags.includes(tag)
                            ? 'bg-accent-500 text-white border-accent-500'
                            : 'bg-surface text-foreground-secondary border-border-secondary hover:border-accent-400 hover:text-accent-600 dark:hover:text-accent-400'
                        }`}
                      >
                        {t(`tags.${TAG_KEYS[tag]}`)}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleGenerateReview}
                    disabled={isGenerating}
                    className="ui-btn inline-flex items-center gap-2 px-4 py-2 max-md:py-1.5 max-md:min-h-control rounded-lg text-sm font-semibold border border-accent-400 text-accent-600 dark:text-accent-400 hover:bg-accent-50 dark:hover:bg-accent-900/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isGenerating ? (
                      <>
                        <div className="w-3.5 h-3.5 border-2 border-accent-500 border-t-transparent rounded-full animate-spin" />
                        {t('form.generating')}
                      </>
                    ) : (
                      <>
                        <svg
                          className="w-4 h-4"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={1.8} aria-hidden="true">
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z"
                          />
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z"
                          />
                        </svg>
                        {t('form.generate')}
                      </>
                    )}
                  </button>
                  <p className="text-[11px] text-foreground-muted mt-1.5">
                    {t('form.aiNote')}
                  </p>
                </div>
              )}

              <div>
                <label htmlFor="review-comment" className="block text-sm font-medium text-foreground-secondary mb-1.5">
                  {t('form.review')} <span className="text-red-600 dark:text-red-400" aria-hidden="true">*</span>
                </label>
                <textarea
                  id="review-comment"
                  aria-required="true"
                  value={editingReview ? editComment : comment}
                  onChange={e => (editingReview ? setEditComment(e.target.value) : setComment(e.target.value))}
                  placeholder={t('form.reviewPlaceholder')}
                  rows={5}
                  required
                  className="ui-input w-full px-3 py-2.5 border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent resize-none text-sm"
                />
              </div>

              {editingReview ? (
                <div>
                  <label className="block text-sm font-medium text-foreground-secondary mb-1.5">
                    {t.rich('form.photos', { muted: chunks => <span className="text-foreground-muted font-normal">{chunks}</span> })}
                  </label>
                  {(editExistingUrls.length > 0 || editImagePreviews.length > 0) && (
                    <div className="flex gap-2 mb-2 flex-wrap">
                      {editExistingUrls.map((url, idx) => (
                        <div
                          key={`ex-${idx}`}
                          className="ui-media relative w-20 h-20 rounded-lg overflow-hidden border border-border-secondary"
                        >
                          <ImgWithSkeleton
                            src={editExistingThumbUrls[idx] || url}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                          {/* phone-controls: keep (a × on the picture keeps its face; on phones its 44 px area hangs inward from the corner, inside the clip) */}
                          <button
                            type="button"
                            onClick={() => removeEditExistingImage(idx)}
                            className="ui-btn hit-44 absolute top-0.5 end-0.5 w-7 h-7 sm:w-5 sm:h-5 bg-black/60 text-white rounded-full flex items-center justify-center text-xs leading-none hover:bg-black/80 max-md:before:top-0 max-md:before:start-auto max-md:before:end-0"
                            aria-label={tCommon('remove')}
                          >
                            ×
                          </button>
                        </div>
                      ))}
                      {editImagePreviews.map((src, idx) => (
                        <div
                          key={`new-${idx}`}
                          className="ui-media relative w-20 h-20 rounded-lg overflow-hidden border border-border-secondary"
                        >
                          <img src={src} alt="" className="w-full h-full object-cover" />
                          {/* phone-controls: keep (a × on the picture keeps its face; on phones its 44 px area hangs inward from the corner, inside the clip) */}
                          <button
                            type="button"
                            onClick={() => removeEditNewImage(idx)}
                            className="ui-btn hit-44 absolute top-0.5 end-0.5 w-7 h-7 sm:w-5 sm:h-5 bg-black/60 text-white rounded-full flex items-center justify-center text-xs leading-none hover:bg-black/80 max-md:before:top-0 max-md:before:start-auto max-md:before:end-0"
                            aria-label={tCommon('remove')}
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {editExistingUrls.length + editImages.length < 3 && (
                    <label className="ui-btn inline-flex items-center gap-2 cursor-pointer px-3 py-2 border border-dashed border-border-secondary rounded-lg text-sm text-foreground-secondary hover:border-accent-500 hover:text-accent-500 transition-colors">
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M3 12V5.25A2.25 2.25 0 015.25 3h13.5A2.25 2.25 0 0121 5.25v13.5A2.25 2.25 0 0118.75 21H5.25A2.25 2.25 0 013 18.75V12zm10.5-1.5a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0z"
                        />
                      </svg>
                      {t('form.addPhotos')}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        className="sr-only"
                        onChange={handleEditImageChange}
                      />
                    </label>
                  )}
                </div>
              ) : (
                <div>
                  <label className="block text-sm font-medium text-foreground-secondary mb-1.5">
                    {t.rich('form.photos', { muted: chunks => <span className="text-foreground-muted font-normal">{chunks}</span> })}
                  </label>
                  <label className="ui-btn inline-flex items-center gap-2 cursor-pointer px-3 py-2 border border-dashed border-border-secondary rounded-lg text-sm text-foreground-secondary hover:border-accent-500 hover:text-accent-500 transition-colors">
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M3 12V5.25A2.25 2.25 0 015.25 3h13.5A2.25 2.25 0 0121 5.25v13.5A2.25 2.25 0 0118.75 21H5.25A2.25 2.25 0 013 18.75V12zm10.5-1.5a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0z"
                      />
                    </svg>
                    {t('form.addPhotos')}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      className="sr-only"
                      onChange={handleImageChange}
                    />
                  </label>
                  {imagePreviews.length > 0 && (
                    <div className="flex gap-2 mt-2 flex-wrap">
                      {imagePreviews.map((src, idx) => (
                        <div
                          key={idx}
                          className="ui-media relative w-20 h-20 rounded-lg overflow-hidden border border-border-secondary"
                        >
                          <img src={src} alt="" className="w-full h-full object-cover" />
                          {/* phone-controls: keep (a × on the picture keeps its face; on phones its 44 px area hangs inward from the corner, inside the clip) */}
                          <button
                            type="button"
                            onClick={() => removeImage(idx)}
                            className="ui-btn hit-44 absolute top-0.5 end-0.5 w-7 h-7 sm:w-5 sm:h-5 bg-black/60 text-white rounded-full flex items-center justify-center text-xs leading-none hover:bg-black/80 max-md:before:top-0 max-md:before:start-auto max-md:before:end-0"
                            aria-label={tCommon('remove')}
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex gap-2 pt-2 sticky bottom-0 bg-surface-elevated">
                <button
                  type="submit"
                  disabled={editingReview ? isEditSubmitting : isSubmitting}
                  className="ui-btn bg-accent-500 hover:bg-accent-600 text-white px-5 py-2.5 max-md:py-2 max-md:min-h-control rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  {(editingReview ? isEditSubmitting : isSubmitting) && (
                    <div className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                  )}
                  {editingReview
                    ? isEditSubmitting
                      ? t('form.saving')
                      : t('form.save')
                    : isSubmitting
                      ? t('form.submitting')
                      : t('form.submit')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false)
                    setEditingReview(null)
                    setSelectedTags([])
                  }}
                  className="ui-btn px-5 py-2.5 max-md:py-2 max-md:min-h-control rounded-lg text-sm font-semibold text-foreground-secondary bg-surface-secondary hover:bg-border-default transition-colors"
                >
                  {tCommon('cancel')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {expandedReview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto"
          onClick={() => setExpandedReview(null)}
        >
          <div
            className="ui-raised bg-surface-elevated rounded-xl border border-border-default shadow-2xl w-full max-w-lg my-8 max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border-default sticky top-0 bg-surface-elevated z-10">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-full bg-accent-100 dark:bg-accent-900/40 flex items-center justify-center text-sm font-bold text-accent-700 dark:text-accent-300 shrink-0">
                  {`${expandedReview.users.first_name?.[0] || ''}${expandedReview.users.last_name?.[0] || ''}`.toUpperCase() ||
                    '?'}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">
                    {expandedReview.users.first_name} {expandedReview.users.last_name}
                  </p>
                  <div className="flex items-center gap-2">
                    <StarRow rating={expandedReview.rating} size="sm" />
                    {expandedReview.is_approved && (
                      <span className="text-xs text-green-600 dark:text-green-400 font-medium">{t('verified')}</span>
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExpandedReview(null)}
                className="ui-btn relative hit-44 p-1 text-foreground-muted hover:text-foreground rounded-lg transition-colors shrink-0 ms-3"
                aria-label={tCommon('close')}
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="p-5 space-y-4">
              {textOf(expandedReview).title && <p className="font-semibold text-foreground">{textOf(expandedReview).title}</p>}
              <p className="text-sm text-foreground-secondary leading-relaxed whitespace-pre-wrap">
                {textOf(expandedReview).comment}
              </p>
              <TranslatedNote
                review={expandedReview}
                original={originals.has(expandedReview.id)}
                onToggle={() => toggleOriginal(expandedReview.id)}
              />
              {expandedReview.image_urls?.length > 0 && (
                <div className="flex gap-2 flex-wrap pt-1">
                  {expandedReview.image_urls.map((url, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setExpandedReview(null)
                        setLightboxUrl(url)
                      }}
                      aria-label={tGallery('showImage', { number: idx + 1 })}
                      className="ui-media w-20 h-20 rounded-lg overflow-hidden border border-border-secondary hover:border-accent-500 transition-colors"
                    >
                      <ImgWithSkeleton
                        src={expandedReview.image_thumbnail_urls?.[idx] || url}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
              <p className="text-xs text-foreground-muted">
                {fmt.date(expandedReview.created_at, {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </p>
            </div>
          </div>
        </div>
      )}

      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <img
            src={lightboxUrl}
            alt=""
            className="ui-raised max-w-full max-h-[90vh] rounded-lg object-contain shadow-2xl"
            onClick={e => e.stopPropagation()}
          />
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="ui-btn hit-44 absolute top-4 end-4 w-9 h-9 max-md:size-control flex items-center justify-center bg-black/60 text-white rounded-full hover:bg-black/80 text-xl leading-none"
            aria-label={tCommon('close')}
          >
            ×
          </button>
        </div>
      )}
    </div>
  )
}
