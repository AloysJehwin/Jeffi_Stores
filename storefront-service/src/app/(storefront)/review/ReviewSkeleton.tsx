import { useTranslations } from 'next-intl'
import { REVIEW_TAGS } from './tags'

// The page's own light palette, so the shimmer blocks use gray-100 rather than the theme surface.
function Bar({ className }: { className: string }) {
  return <span aria-hidden className={`sk block rounded bg-gray-100 ${className}`} />
}

export default function ReviewSkeleton({ storeName, rating = 5 }: { storeName?: string; rating?: number }) {
  const t = useTranslations('storefront')
  return (
    <div className="min-h-screen bg-gray-50 py-8 px-4" role="status" aria-busy="true" aria-label={t('reviewPage.loading')}>
      <div className="max-w-lg mx-auto">
        <div className="mb-6 text-center">
          {storeName ? (
            <span className="text-xl font-bold text-[#1a3a4a]">{storeName}</span>
          ) : (
            <Bar className="h-7 w-40 mx-auto" />
          )}
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 space-y-6">
          <div>
            <h1 className="text-xl font-bold text-gray-800">{t('reviewPage.title')}</h1>
            <p className="text-sm text-gray-500 mt-1">{t('reviewPage.subtitle')}</p>
          </div>

          <div className="flex items-center gap-3 py-3 border-y border-gray-100">
            <Bar className="w-14 h-14 rounded-lg flex-shrink-0" />
            <Bar className="h-4 w-3/5" />
          </div>

          <div>
            <p className="text-sm font-medium text-gray-700 mb-2">
              {t('reviewPage.yourRating')} <span className="text-red-600 dark:text-red-400">*</span>
            </p>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map(n => (
                <span key={n} className="inline-flex items-center justify-center min-w-11 min-h-11 md:min-w-0 md:min-h-0 text-4xl leading-none">
                  <span className={rating >= n ? 'text-yellow-400' : 'text-gray-200'}>★</span>
                </span>
              ))}
            </div>
          </div>

          <div>
            <p className="text-sm font-medium text-gray-700 mb-2">
              {t.rich('reviewPage.liked', { muted: chunks => <span className="text-gray-400">{chunks}</span> })}
            </p>
            <div className="flex flex-wrap gap-2">
              {REVIEW_TAGS.map(({ value, key }) => (
                <span key={value} className="inline-flex items-center min-h-control md:min-h-0 px-3 py-1.5 rounded-full text-xs font-medium border bg-gray-50 text-gray-600 border-gray-200">
                  {t(`reviews.tags.${key}`)}
                </span>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-sm font-medium text-gray-700 mb-1">
              {t.rich('reviewPage.titleLabel', { muted: chunks => <span className="text-gray-400">{chunks}</span> })}
            </span>
            <div className="w-full px-3 py-2.5 rounded-lg border border-gray-200 text-sm text-gray-400">{t('reviews.form.titlePlaceholder')}</div>
          </div>

          <div>
            <span className="block text-sm font-medium text-gray-700 mb-1">
              {t('reviewPage.yourReview')} <span className="text-red-600 dark:text-red-400">*</span>
            </span>
            <div className="w-full px-3 py-2.5 rounded-lg border border-gray-200 text-sm text-gray-400 h-[6.5rem]">
              {t('reviewPage.commentPlaceholder')}
            </div>
          </div>

          <div className="w-full py-3 rounded-lg bg-[#e07b3f] text-white text-sm font-bold text-center">{t('reviews.form.submit')}</div>
        </div>
      </div>
    </div>
  )
}
