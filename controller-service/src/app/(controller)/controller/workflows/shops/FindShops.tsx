'use client'

import { useEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ChevronDown } from 'lucide-react'
import { countryName } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { api, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormField, FormGrid } from '@/components/admin/kit/form'
import Toggle from '@/components/ui/Toggle'
import { dateIN } from '@controller/components/admin/ecom/cells'
import MultiSelectField from '@controller/components/outreach/workflows/params/MultiSelectField'
import { CONTACT_RULES, OPEN_COUNTRIES } from '@controller/lib/outreach/shops/contact-rules'
import { LEFT_OUT, SHOPS_API, SHOPS_PER_SEARCH, TRADES, type ShopSearchResult, type ShopTrade } from '@controller/lib/outreach/shops/model'
import { SHOP_REGIONS } from '@controller/lib/outreach/shops/regions'

/** One search of the open map: a state, what the shops sell, and whether shops with a site count. Stays open for the next state. */
export default function FindShops({ open, country: from, onClose, onFound }: { open: boolean; country: string; onClose: () => void; onFound: () => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const locale = useLocale()
  const [picked, setPicked] = useState<string | null>(null)
  const country = picked ?? (OPEN_COUNTRIES.includes(from) ? from : OPEN_COUNTRIES[0])
  const [region, setRegion] = useState('')
  const [trades, setTrades] = useState<ShopTrade[]>([])
  const [withoutWebsite, setWithoutWebsite] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<(ShopSearchResult & { state: string }) | null>(null)
  const rule = CONTACT_RULES[country]
  const leftOut = LEFT_OUT.filter(k => result?.left[k])
  const answer = useRef<HTMLDivElement>(null)

  // On a phone the answer stands below the fold of the form.
  useEffect(() => {
    if (error || result) answer.current?.scrollIntoView?.({ block: 'nearest' })
  }, [error, result])

  async function search() {
    setBusy(true)
    setError(null)
    setResult(null)
    const { ok, data } = await api<ShopSearchResult & { code?: string }>(SHOPS_API, { method: 'POST', json: { region, trades: trades.length ? trades : TRADES, withoutWebsite } })
      .catch(() => ({ ok: false, data: { code: 'unreachable' } as ShopSearchResult & { code?: string; error?: string } }))
    setBusy(false)
    if (!ok) {
      // i18n-keys: controller.console.outreach.shops.errors.*
      const known = data.code && t.has(`outreach.shops.errors.${data.code}`)
      return setError(known ? t(`outreach.shops.errors.${data.code}`) : data.error || t('outreach.shops.errors.failed'))
    }
    setResult({ ...data, state: SHOP_REGIONS[country].find(r => r.code === region)?.name ?? region })
    if (data.added || data.updated) onFound()
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('outreach.shops.find')}
      dismissible={!busy}
      footer={
        <>
          <button type="button" className={btnGhost} disabled={busy} onClick={onClose}>{tc('actions.close')}</button>
          <button type="button" className={btnPrimary} disabled={busy || !region} onClick={search}>{busy ? t('outreach.shops.searching') : t('outreach.shops.find')}</button>
        </>
      }
    >
      <div className="space-y-4">
        <FormGrid>
          <FormField label={t('outreach.shops.country')}>
            <AdminSelect
              ariaLabel={t('outreach.shops.country')} className="w-full" value={country} disabled={busy}
              options={OPEN_COUNTRIES.map(c => ({ value: c, label: countryName(c, locale) }))}
              onChange={c => {
                setPicked(c)
                setRegion('')
              }}
            />
          </FormField>
          <FormField label={t('outreach.shops.state')}>
            <AdminSelect
              ariaLabel={t('outreach.shops.state')} className="w-full" value={region} disabled={busy} placeholder={t('outreach.shops.chooseState')}
              options={SHOP_REGIONS[country].map(r => ({ value: r.code, label: r.name }))} onChange={setRegion}
            />
          </FormField>
        </FormGrid>
        <FormField label={t('outreach.shops.cols.trade')} hint={t('outreach.shops.allTrades')}>
          <MultiSelectField
            label={t('outreach.shops.cols.trade')} value={trades} disabled={busy} onChange={v => setTrades(v as ShopTrade[])}
            options={TRADES.map(v => ({ value: v, label: t(`outreach.shops.trades.${v}`) }))}
          />
        </FormField>
        <Toggle checked={withoutWebsite} disabled={busy} onChange={setWithoutWebsite} label={t('outreach.shops.onlyWithout')} />
        <p className="break-words text-xs text-foreground-muted">
          {/* i18n-keys: controller.console.outreach.shops.wayHints.* */}
          {t(`outreach.shops.wayHints.${rule.ways[0]}`)}{' '}
          <a href={rule.source} target="_blank" rel="noopener noreferrer" className="underline hover:text-foreground">{t('outreach.shops.rule', { date: dateIN(rule.read, locale) })}</a>
        </p>
        {(error || result) && (
          <div ref={answer}>
            {error && <p role="alert" className="break-words text-sm text-red-600 dark:text-red-400">{error}</p>}
            {result && (
              <div role="status" className="rounded-lg border border-border-default bg-surface-secondary px-3 py-2 text-sm">
                <p className="font-medium text-foreground">{t('outreach.shops.result', { state: result.state, added: result.added, updated: result.updated })}</p>
                {result.cut && <p className="mt-1 text-xs text-foreground-muted">{t('outreach.shops.cut', { max: SHOPS_PER_SEARCH })}</p>}
                {leftOut.length > 0 && (
                  <details className="group text-xs text-foreground-muted">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden">
                      {t('outreach.shops.leftOut', { count: leftOut.reduce((n, k) => n + result.left[k], 0) })}
                      <ChevronDown aria-hidden className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
                    </summary>
                    <ul className="space-y-1 pb-1">
                      {/* i18n-keys: controller.console.outreach.shops.left.* */}
                      {leftOut.map(k => <li key={k}>{t(`outreach.shops.left.${k}`, { count: result.left[k] })}</li>)}
                    </ul>
                  </details>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  )
}
