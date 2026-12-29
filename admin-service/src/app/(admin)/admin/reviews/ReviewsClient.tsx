'use client'

import { useState, useEffect, useMemo } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { canonicalQuery, normalizeParams } from '@jeffi/list-filters/client'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import ImgWithSkeleton from '@/components/ui/ImgWithSkeleton'
import { ap } from '@/lib/shared/admin-path'
import { productUrl } from '@/lib/social/product-url'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import { Dialog, EmptyState, InfiniteFooter, ListBusy, ListFilters, PageBody, PageHeader, badgeCls, fetchJson, useInfiniteList, useListNav } from '@/components/admin/kit'
import { Check, MessageSquare, ExternalLink, AlertTriangle } from 'lucide-react'
import RowActions from '@/components/admin/RowActions'
import { tabHref } from '@/lib/admin/filter-url'
import { REVIEW_ALIASES, REVIEW_FIELDS, REVIEW_LIST_PRESET, REVIEW_SEARCH } from '@/lib/filters/fields/reviews'
import ReviewsOverview from './_components/ReviewsOverview'
import { Sk } from '@/components/admin/kit/skeleton'
import { useExportRows } from '@/components/admin/export/export-rows'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import Ltr from '@/components/ui/Ltr'
import { DetailLines, useCardDetails, type CardDetail } from '@/components/admin/kit/card-details'

interface Review {
  id: string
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
    email: string
  }
  products: {
    name: string
    slug: string
  }
}

function Stars({ rating }: { rating: number }) {
  return (
    <div className="flex gap-0.5">
      {[1, 2, 3, 4, 5].map(star => (
        <svg
          key={star}
          className={`w-4 h-4 ${star <= rating ? 'text-amber-400' : 'text-border-default'}`}
          viewBox="0 0 24 24"
          fill={star <= rating ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth={star <= rating ? 0 : 1.5}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z"
          />
        </svg>
      ))}
    </div>
  )
}

type View = 'overview' | 'list'

const LIST_OPTS = { aliases: REVIEW_ALIASES, search: REVIEW_SEARCH.param }
const DAY = { day: 'numeric', month: 'short', year: 'numeric' } as const
const reviewId = (r: Review) => r.id

/** ?tab, else the old ?view, else any list param (old ?filter / ?q links) opens the list. */
function viewOf(sp: URLSearchParams): View {
  const t = sp.get('tab') ?? (sp.get('view') === 'reviews' ? 'list' : sp.get('view'))
  if (t === 'list' || t === 'overview') return t
  return canonicalQuery(sp, REVIEW_FIELDS, { ...LIST_OPTS, omit: ['from', 'to'] }) ? 'list' : 'overview'
}

export default function ReviewsClient({ canWrite = false }: { canWrite?: boolean }) {
  const t = useTranslations('admin.commerce')
  const searchParams = useSearchParams()
  const router = useRouter()
  const { replace: tabReplace, pending: tabPending } = useListNav()
  const view = viewOf(new URLSearchParams(searchParams.toString()))

  // Old links: ?view= becomes ?tab=, and ?filter=all (every review) is no filter at all.
  useEffect(() => {
    const p = new URLSearchParams(searchParams.toString())
    if (!p.has('view') && p.get('filter') !== 'all') return
    p.delete('view')
    if (p.get('filter') === 'all') p.delete('filter')
    p.set('tab', view)
    router.replace(ap(`/admin/reviews?${p}`), { scroll: false })
  }, [searchParams, view, router])

  function switchView(v: View) {
    const p = new URLSearchParams(searchParams.toString())
    p.delete('view')
    let href = tabHref('/admin/reviews', v, p, REVIEW_FIELDS, LIST_OPTS)
    // The list opens on pending reviews unless filters came along.
    if (v === 'list' && !canonicalQuery(p, REVIEW_FIELDS, { ...LIST_OPTS, omit: ['from', 'to'] })) href += `&${REVIEW_LIST_PRESET}`
    tabReplace(ap(href), { scroll: false })
  }

  return (
    <PageBody>
      <PageHeader
        title={t('reviews.title')}
        description={t('reviews.description')}
      />
      <TabActionsHost keepLine={view === 'list'}>
        <div data-tour="reviews.tabs">
        <Tabs
          tabs={[
            { id: 'overview', label: t('reviews.tabs.overview') },
            { id: 'list', label: t('reviews.tabs.list') },
          ]}
          value={view}
          onChange={switchView}
        />
        </div>
        <ListBusy nav={false} busy={tabPending}>{view === 'overview' ? <div data-tour="reviews.overview"><ReviewsOverview /></div> : <ReviewsList canWrite={canWrite} />}</ListBusy>
      </TabActionsHost>
    </PageBody>
  )
}

function ReviewsList({ canWrite: canWriteProp = false }: { canWrite?: boolean }) {
  const searchParams = useSearchParams()
  const hasWriteScope = useCanWrite('reviews:write')
  const canWrite = canWriteProp && hasWriteScope

  // The list's filters from the URL; no approval choice means every review (the API defaults to pending).
  const query = canonicalQuery(normalizeParams(searchParams, REVIEW_ALIASES).params, REVIEW_FIELDS, LIST_OPTS)
  const approval = new URLSearchParams(query).get('filter') || 'all'
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const { showToast } = useToast()
  const confirm = useConfirm()
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()

  const PAGE_SIZE = 25
  const list = useInfiniteList<Review>({
    key: query,
    pageSize: PAGE_SIZE,
    getKey: r => r.id,
    fetchPage: async (p, signal) => {
      const params = new URLSearchParams(query)
      if (!params.has('filter')) params.set('filter', 'all')
      params.set('page', String(p))
      params.set('pageSize', String(PAGE_SIZE))
      const data = await fetchJson(`/api/admin/reviews?${params}`, signal)
      return { rows: data.reviews || [], total: data.total || 0 }
    },
  })
  const reviews = list.rows
  useExportRows('reviews', reviews.map(r => String(r.id)))
  // The column menu shows or hides these where they sit in the card; added columns line up under the review.
  const reviewDetails = useMemo<CardDetail<Review>[]>(
    () => [
      { key: 'email', label: t('reviews.details.email'), render: r => r.users.email },
      { key: 'verified', label: t('reviews.details.verified'), render: r => (r.is_verified_purchase ? t('reviews.list.verified') : null) },
      { key: 'date', label: t('reviews.details.date'), render: r => f.date(r.created_at, DAY) },
      { key: 'rating', label: t('reviews.details.rating'), render: r => String(r.rating) },
      { key: 'product', label: t('reviews.details.product'), render: r => r.products.name },
      { key: 'photos', label: t('reviews.details.photos'), render: r => (r.image_urls?.length ? String(r.image_urls.length) : null) },
    ],
    [t, f]
  )
  const details = useCardDetails({ list: 'reviews', details: reviewDetails, rows: reviews, id: reviewId })
  const shows = new Set(details.map(d => d.key))
  const extras = details.filter(d => d.extra)
  const isLoading = list.loading

  useEffect(() => {
    if (!lightboxUrl) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxUrl(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightboxUrl])

  const handleApprove = async (reviewId: string) => {
    try {
      const response = await fetch('/api/admin/reviews', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewId, action: 'approve' }),
      })
      if (response.ok) {
        list.setRows(rows => (approval === 'pending' ? rows.filter(r => r.id !== reviewId) : rows.map(r => (r.id === reviewId ? { ...r, is_approved: true } : r))))
        showToast(t('reviews.list.approved'), 'success')
      } else {
        showToast(t('reviews.list.approveFailed'), 'error')
      }
    } catch {
      showToast(t('reviews.list.approveFailed'), 'error')
    }
  }

  const handleReject = async (reviewId: string) => {
    const ok = await confirm({
      title: t('reviews.list.deleteTitle'),
      message: t('reviews.list.deleteMessage'),
      confirmLabel: tc('actions.delete'),
      cancelLabel: tc('actions.cancel'),
      variant: 'danger',
    })
    if (!ok) return
    try {
      const response = await fetch('/api/admin/reviews', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewId, action: 'reject' }),
      })
      if (response.ok) {
        list.setRows(rows => rows.filter(r => r.id !== reviewId))
        showToast(t('reviews.list.deleted'), 'success')
      } else {
        showToast(t('reviews.list.deleteFailed'), 'error')
      }
    } catch {
      showToast(t('reviews.list.deleteFailed'), 'error')
    }
  }

  const pendingCount = reviews.filter(r => !r.is_approved).length

  return (
    <div>
      {approval === 'pending' && !isLoading && pendingCount > 0 && (
        <div className="mb-3 flex justify-end">
          <span className={`${badgeCls('amber')} inline-flex items-center gap-1.5 text-xs`}>
            <AlertTriangle className="h-3.5 w-3.5" />
            {t('reviews.list.awaiting', { count: pendingCount })}
          </span>
        </div>
      )}

      <div data-tour="reviews.filters" className="mb-4">
        <ListFilters
          entity="reviews" cards="reviews.list.kpis"
          fields={REVIEW_FIELDS}
          aliases={REVIEW_ALIASES}
          search={REVIEW_SEARCH}
          noun={t('reviews.title')}
          tab="list"
          exportable
        />
      </div>

      {/* Content */}
      <ListBusy busy={isLoading} dim={!isLoading}>
      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="bg-surface-elevated rounded-xl border border-border-default p-4">
              <div className="flex items-start gap-3">
                <Sk className="w-9 h-9 rounded-full shrink-0" />
                <div className="flex-1 space-y-2">
                  <Sk className="h-4 w-1/3" />
                  <Sk className="h-3 w-1/4" />
                  <Sk className="h-3 w-full" />
                  <Sk className="h-3 w-5/6" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : reviews.length === 0 ? (
        <EmptyState
          icon={<MessageSquare className="h-5 w-5" />}
          title={t('reviews.list.emptyTitle')}
          body={
            approval === 'pending' ? t('reviews.list.emptyPending') : t('reviews.list.emptyFiltered')
          }
        />
      ) : (
        <div data-tour="reviews.list" className="space-y-3">
          {reviews.map(review => {
            const initials =
              `${review.users.first_name?.[0] || ''}${review.users.last_name?.[0] || ''}`.toUpperCase() || '?'
            const isExpanded = expandedId === review.id
            return (
              <div
                key={review.id}
                className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden"
              >
                {/* Card header row */}
                <div className="px-4 pt-4 pb-3">
                  {/* Phones: the buttons take a line of their own under the text, which keeps the card's width. */}
                  <div className="flex items-start gap-3 max-md:flex-wrap">
                    {/* Avatar */}
                    <div className="w-9 h-9 rounded-full bg-accent-500/10 flex items-center justify-center text-sm font-bold text-accent-500 shrink-0 mt-0.5">
                      {initials}
                    </div>

                    {/* Main content */}
                    <div className="flex-1 min-w-0">
                      {/* Top row: name + badges + date */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1">
                        <span className="min-w-0 font-semibold text-sm text-foreground [overflow-wrap:anywhere]">
                          {review.users.first_name} {review.users.last_name}
                        </span>
                        {shows.has('email') && <span className="text-xs text-foreground-muted hidden min-w-0 break-all sm:inline"><Ltr>{review.users.email}</Ltr></span>}
                        {shows.has('verified') && review.is_verified_purchase && (
                          <span className={`${badgeCls('green')} inline-flex items-center gap-1`}>
                            <Check className="h-3 w-3" />
                            {t('reviews.list.verified')}
                          </span>
                        )}
                        {review.is_approved ? (
                          <span className={badgeCls('blue')}>{t('reviews.list.approvedBadge')}</span>
                        ) : (
                          <span className={badgeCls('amber')}>{tc('status.pending')}</span>
                        )}
                        {shows.has('date') && <span className="text-xs text-foreground-muted ms-auto">{f.date(review.created_at, DAY)}</span>}
                      </div>

                      {/* Stars + product link */}
                      {(shows.has('rating') || shows.has('product')) && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-2">
                        {shows.has('rating') && <Stars rating={review.rating} />}
                        {shows.has('product') && (
                        <a
                          href={productUrl(review.products.slug)}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={review.products.name}
                          className="inline-flex min-w-0 items-center gap-1 text-xs text-accent-500 hover:underline font-medium max-w-[160px] sm:max-w-xs md:max-w-md max-md:relative max-md:hit-44"
                        >
                          <ExternalLink className="h-3 w-3 shrink-0" />
                          <span className="truncate">{review.products.name}</span>
                        </a>
                        )}
                      </div>
                      )}

                      {/* Review text */}
                      {review.title && <p className="font-semibold text-sm text-foreground mb-0.5 break-words">{review.title}</p>}
                      <p
                        className={`text-sm text-foreground-secondary leading-relaxed whitespace-pre-wrap break-words ${!isExpanded && review.comment.length > 160 ? 'line-clamp-3' : ''}`}
                      >
                        {review.comment}
                      </p>
                      {review.comment.length > 160 && (
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : review.id)}
                          className="text-xs text-accent-500 hover:underline mt-0.5"
                        >
                          {isExpanded ? t('reviews.list.showLess') : t('reviews.list.readMore')}
                        </button>
                      )}

                      {/* Images */}
                      {shows.has('photos') && review.image_urls?.length > 0 && (
                        <div className="flex gap-2 mt-2.5 flex-wrap">
                          {review.image_urls.map((url, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setLightboxUrl(url)}
                              aria-label={t('reviews.list.photo')}
                              className="w-16 h-16 rounded-lg overflow-hidden border border-border-secondary hover:border-accent-500 transition-colors shrink-0"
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
                      <DetailLines r={review} details={extras} />
                    </div>

                    {!review.is_approved && canWrite && (
                      <RowActions
                        className="shrink-0 max-md:basis-full"
                        size="sm"
                        actions={[
                          { key: 'approve', icon: Check, label: t('reviews.list.approve'), variant: 'accent', onSelect: () => handleApprove(review.id) },
                          // handleReject asks first itself.
                          { key: 'delete', kind: 'delete', danger: false, variant: 'danger', onSelect: () => handleReject(review.id) },
                        ]}
                      />
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
      </ListBusy>

      {!isLoading && <InfiniteFooter shown={reviews.length} control={list} noun={t('reviews.list.noun')} />}

      <Dialog open={!!lightboxUrl} onClose={() => setLightboxUrl(null)} title={t('reviews.list.photo')} size="xl" zIndex="z-[300]">
        {lightboxUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={lightboxUrl} alt="" className="mx-auto max-h-[75vh] max-w-full rounded-lg object-contain" />
        )}
      </Dialog>
    </div>
  )
}
