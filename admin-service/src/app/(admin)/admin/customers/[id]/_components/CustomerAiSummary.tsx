'use client'

import { useEffect, useState } from 'react'
import { Sparkles, RefreshCw } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useCanUseAi } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import type { Formatters } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

interface AiSummary {
  summary: string | null
  generatedAt: string | null
}

type T = ReturnType<typeof useTranslations<'admin.customers'>>

function relTime(iso: string | null, t: T, sf: Formatters): string {
  if (!iso) return ''
  const then = new Date(iso).getTime()
  const sec = Math.round((Date.now() - then) / 1000)
  if (sec < 60) return t('customers.rel.justNow')
  if (sec < 3600) return t('customers.rel.minutesAgo', { n: String(Math.round(sec / 60)) })
  if (sec < 86400) return t('customers.rel.hoursAgo', { n: String(Math.round(sec / 3600)) })
  if (sec < 86400 * 30) return t('customers.rel.daysAgo', { n: String(Math.round(sec / 86400)) })
  return sf.date(iso, { day: '2-digit', month: 'short', year: 'numeric' })
}

export default function CustomerAiSummary({
  customerId,
  canWrite: canWriteProp = false,
}: {
  customerId: string
  canWrite?: boolean
}) {
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const canUseAi = useCanUseAi('customers:write')
  const canGenerate = canWriteProp && canUseAi
  const [data, setData] = useState<AiSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [unavailable, setUnavailable] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const { showToast } = useToast()

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const res = await fetch(`/api/admin/customers/${customerId}/ai-summary`, { credentials: 'include' })
        if (!alive) return
        if (res.status === 503) {
          setUnavailable(true)
          return
        }
        if (res.ok) setData(await res.json())
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [customerId])

  async function refresh() {
    setRefreshing(true)
    try {
      const res = await fetch(`/api/admin/customers/${customerId}/ai-summary`, {
        method: 'POST',
        credentials: 'include',
      })
      if (res.status === 503) {
        showToast(t('customers.ai.unavailable'), 'error')
        return
      }
      if (res.ok) setData(await res.json())
      else showToast((await res.json().catch(() => null))?.error || t('customers.ai.failed'), 'error')
    } catch {
      showToast(t('customers.ai.unavailable'), 'error')
    } finally {
      setRefreshing(false)
    }
  }

  if (unavailable) return null

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('customers.ai.title')}</h2>
        {canGenerate && (data?.summary || !loading) && (
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing}
            className="flex items-center gap-1.5 text-xs font-medium text-accent-500 hover:text-accent-600 transition-colors disabled:opacity-50 max-md:relative max-md:hit-44"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {data?.summary ? t('customers.ai.refresh') : t('customers.ai.generate')}
          </button>
        )}
      </div>

      {loading ? (
        <LoadingLines lines={3} />
      ) : data?.summary ? (
        <div className="flex gap-3">
          <Sparkles className="w-4 h-4 text-accent-500 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-sm text-foreground whitespace-pre-line leading-relaxed">{data.summary}</p>
            {data.generatedAt && (
              <p className="text-[10px] text-foreground-muted mt-2">{t('customers.ai.generated', { time: relTime(data.generatedAt, t, sf) })}</p>
            )}
          </div>
        </div>
      ) : (
        <p className="text-sm text-foreground-muted">
          {canGenerate ? t('customers.ai.emptyGenerate') : t('customers.ai.empty')}
        </p>
      )}
    </div>
  )
}
