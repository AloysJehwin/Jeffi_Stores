'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { intlTag } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import Toggle from '@/components/ui/Toggle'
import { Banner, api, btnGhost, money } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton } from '@/components/admin/kit/form'
import { invalidateEnrichmentStatus } from '@/components/admin/ai/useEnrichmentEnabled'
import { Panel, StatusLine } from './parts'

// Settings → Providers in a store admin: AI enrichment is off until the store accepts the per-call charge.

export const ENRICHMENT_URL = '/api/admin/settings/ai-enrichment'

type Quote = { perCallInr: number; basis: 'call' | 'tokens'; recentAvgInr: number | null; recentCalls: number }
type Status = { enabled: boolean; priceAckInr: number | null; changedBy: string | null; changedAt: string | null; quote: Quote }

// i18n-keys: admin.kit.providers.enrichment.*
const SAMPLE_CALLS = 100

export default function AiEnrichmentCard() {
  const t = useTranslations('admin.kit')
  const region = useStoreConfig().region
  const zone = region?.isIndia === false ? region.timeZone : undefined
  const canWrite = useCanWrite('credentials:write')
  const [status, setStatus] = useState<Status | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [moved, setMoved] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { ok, data } = await api<Status>(ENRICHMENT_URL).catch(() => ({ ok: false, data: {} as Status & { error?: string } }))
    if (ok) setStatus(data)
    else setError(data.error || t('providers.enrichment.loadFailed'))
  }, [t])
  useEffect(() => {
    load()
  }, [load])

  const close = () => {
    setAsking(false)
    setMoved(false)
  }
  const turnOff = async () => {
    setBusy(true)
    setError(null)
    const { ok, data } = await api<Status>(ENRICHMENT_URL, { method: 'PUT', json: { enabled: false } })
    setBusy(false)
    if (!ok) return setError(data.error || t('providers.enrichment.saveFailed'))
    invalidateEnrichmentStatus()
    await load()
  }
  const turnOn = async () => {
    if (!quote) return
    setBusy(true)
    setError(null)
    const { ok, data } = await api<{ quote?: Quote }>(ENRICHMENT_URL, { method: 'PUT', json: { enabled: true, confirmPerCallInr: quote.perCallInr } })
    setBusy(false)
    if (ok) {
      close()
      invalidateEnrichmentStatus()
      return load()
    }
    if (data.quote) {
      setQuote(data.quote)
      setMoved(true)
    } else setError(data.error || t('providers.enrichment.saveFailed'))
  }

  const on = status?.enabled === true
  const sfx = quote?.basis === 'tokens' ? 'UpTo' : ''

  return (
    <Panel id="providers-enrichment" title={t('providers.enrichment.title')} description={t('providers.enrichment.description')}>
      {error && <Banner ok={false}>{error}</Banner>}
      {!status ? (
        !error && (
          <p role="status" className="text-sm text-foreground-muted">
            {t('providers.enrichment.loading')}
          </p>
        )
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <StatusLine ok={on}>{on ? t('providers.enrichment.on') : t('providers.enrichment.off')}</StatusLine>
            <Toggle
              checked={on}
              disabled={!canWrite || busy}
              ariaLabel={t('providers.enrichment.toggle')}
              onChange={next => {
                if (!next) return void turnOff()
                setQuote(status.quote)
                setMoved(false)
                setAsking(true)
              }}
            />
          </div>
          {on && status.changedBy && (
            <p className="text-xs text-foreground-muted">
              {t('providers.enrichment.changed', { by: status.changedBy, at: status.changedAt ? new Date(status.changedAt).toLocaleString(intlTag('en', region?.country), { timeZone: zone }) : '' })}
            </p>
          )}
          {!canWrite && <p className="text-xs text-foreground-muted">{t('providers.enrichment.needsWrite')}</p>}
        </div>
      )}
      <Dialog
        open={asking && !!quote}
        onClose={close}
        title={t('providers.enrichment.dialogTitle')}
        description={t('providers.enrichment.dialogBody')}
        footer={
          <>
            <button type="button" className={btnGhost} onClick={close} disabled={busy}>
              {t('providers.enrichment.cancel')}
            </button>
            <FormButton type="button" pending={busy} onClick={turnOn}>
              {t('providers.enrichment.accept')}
            </FormButton>
          </>
        }
      >
        {quote && (
          <div className="space-y-3 text-sm text-foreground">
            {moved && <Banner ok={false}>{t('providers.enrichment.priceMoved')}</Banner>}
            <p className="text-base font-semibold">{t(`providers.enrichment.perCall${sfx}`, { price: money(quote.perCallInr, 2) })}</p>
            {quote.basis === 'tokens' && <p className="text-xs text-foreground-muted">{t('providers.enrichment.tokensNote')}</p>}
            <p>{t(`providers.enrichment.estimate${sfx}`, { calls: SAMPLE_CALLS, total: money(quote.perCallInr * SAMPLE_CALLS, 2) })}</p>
            {quote.recentCalls > 0 && quote.recentAvgInr != null && (
              <p className="text-xs text-foreground-muted">{t('providers.enrichment.recent', { avg: money(quote.recentAvgInr, 2), count: quote.recentCalls })}</p>
            )}
            {error && <Banner ok={false}>{error}</Banner>}
          </div>
        )}
      </Dialog>
    </Panel>
  )
}
