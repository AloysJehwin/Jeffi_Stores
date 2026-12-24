'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ThumbsUp, ThumbsDown } from 'lucide-react'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useAiLine, type CartLine } from './useAiLine'

export default function CheckoutRecapSummary({ items, total }: { items: CartLine[]; total: number }) {
  const t = useTranslations('storefront.ai.recap')
  const flags = useStoreConfig().flags
  const enabled = flags.aiStorefrontEnabled && flags.ondeviceSummaryEnabled && items.length > 0
  const body = useMemo(
    () => ({ cart: items, total: Math.round((total || 0) * 100) / 100, itemCount: items.reduce((s, c) => s + c.qty, 0) }),
    [items, total]
  )
  const { text, off } = useAiLine('/api/ai-recap', body, 'text', enabled)
  const [feedback, setFeedback] = useState<'liked' | 'disliked' | null>(null)

  if (!enabled || off || !text) return null

  return (
    <div className="ui-card rounded-xl border border-border-default bg-surface-elevated p-4 mb-4">
      <div className="flex items-center gap-2 mb-1.5">
        <svg className="w-4 h-4 text-accent-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
        </svg>
        <span className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide">{t('title')}</span>
        <span className="text-[10px] font-medium text-foreground-muted ml-auto">{t('badge')}</span>
      </div>

      <p className="text-sm text-foreground leading-relaxed">{text}</p>

      {!feedback ? (
        <div className="flex items-center gap-3 mt-2 pt-2 border-t border-border-default">
          <span className="text-xs text-foreground-muted">{t('helpful')}</span>
          <button
            type="button"
            onClick={() => setFeedback('liked')}
            className="relative hit-44 p-1 text-foreground-muted hover:text-accent-500 transition-colors"
            aria-label={t('liked')}
          >
            <ThumbsUp className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setFeedback('disliked')}
            className="relative hit-44 p-1 text-foreground-muted hover:text-red-500 transition-colors"
            aria-label={t('disliked')}
          >
            <ThumbsDown className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <p className="text-[10px] text-foreground-muted mt-2 pt-2 border-t border-border-default">
          {feedback === 'liked' ? t('thanks') : t('noted')}
        </p>
      )}
    </div>
  )
}
