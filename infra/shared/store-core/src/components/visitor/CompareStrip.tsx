'use client'

import { useTranslations } from 'next-intl'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
import { useCompare } from '@/contexts/CompareContext'

export default function CompareStrip() {
  const t = useTranslations('storefront.compare')
  const tCommon = useTranslations('common.actions')
  const { compareList, removeFromCompare, clearCompare } = useCompare()
  const router = useLocaleRouter()

  if (compareList.length === 0) return null

  function handleCompare() {
    router.push(`/compare?ids=${compareList.map(p => p.id).join(',')}`)
  }

  return (
    <div className="ui-card mb-6 flex items-center gap-3 p-3 bg-accent-50 dark:bg-accent-900/20 border border-accent-200 dark:border-accent-800 rounded-xl">
      {/* Thumbnails */}
      <div className="flex items-center gap-2 flex-1 min-w-0">
        <span className="text-xs font-semibold text-accent-700 dark:text-accent-300 whitespace-nowrap hidden sm:block">
          {t('stripLabel')}
        </span>
        <div className="flex items-center gap-1.5 overflow-x-auto py-1.5 -my-1.5 pe-1.5">
          {compareList.map(p => (
            <div key={p.id} className="relative flex-shrink-0 group">
              <div className="ui-media w-10 h-10 rounded-lg border border-accent-200 dark:border-accent-700 bg-surface overflow-hidden">
                {p.image ? (
                  <img src={p.image} alt={p.name} className="w-full h-full object-contain p-0.5" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <svg
                      className="w-4 h-4 text-foreground-muted"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor" aria-hidden="true">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1.5}
                        d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                      />
                    </svg>
                  </div>
                )}
              </div>
              {/* phone-controls: keep (a × on the picture keeps its face; on phones its 44 px ::before hangs inward from its corner, inside the strip) */}
              <button
                onClick={() => removeFromCompare(p.id)}
                className="ui-btn absolute -top-1 -end-1 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100 transition-opacity shadow-sm before:absolute before:-inset-2.5 max-md:before:inset-auto max-md:before:top-0 max-md:before:end-0 max-md:before:size-11 before:content-['']"
                aria-label={t('remove', { name: p.name })}
              >
                <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          ))}
          {/* Empty slots */}
          {Array.from({ length: Math.max(0, 2 - compareList.length) }).map((_, i) => (
            <div
              key={`empty-${i}`}
              className="ui-media flex-shrink-0 w-10 h-10 rounded-lg border border-dashed border-accent-300 dark:border-accent-700 flex items-center justify-center"
            >
              <svg
                className="w-3.5 h-3.5 text-accent-400"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
              </svg>
            </div>
          ))}
        </div>
        <span className="text-xs text-accent-600 dark:text-accent-400 whitespace-nowrap">{compareList.length} / 4</span>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2 flex-shrink-0">
        <button
          onClick={clearCompare}
          className="text-xs text-accent-600 dark:text-accent-400 hover:text-foreground transition-colors px-2 py-1 min-h-[44px] lg:min-h-0"
        >
          {tCommon('clear')}
        </button>
        <button
          onClick={handleCompare}
          disabled={compareList.length < 2}
          className="ui-btn bg-accent-500 hover:bg-accent-600 text-white text-xs font-semibold px-3 py-2 min-h-[44px] max-md:min-h-control lg:min-h-0 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {compareList.length >= 2 ? t('compareCount', { count: compareList.length }) : t('compare')}
        </button>
      </div>
    </div>
  )
}
