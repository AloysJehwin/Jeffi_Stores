'use client'

import { useLocale, useTranslations } from 'next-intl'
import { WHATSAPP_FEE_USD, type AbroadRate } from '@jeffi/pricing'
import { inputCls } from '@/components/admin/kit/core'
import Ltr from '@/components/ui/Ltr'

const num = (v: string) => (v === '' ? 0 : Number(v))

/** Message pricing, other countries: what an SMS part and a WhatsApp message cost there in dollars, and what a store pays. */
export default function AbroadPrices({
  rates,
  pays,
  canWrite,
  onChange,
}: {
  rates: Record<string, AbroadRate>
  /** Dollars to the rupees a store pays, at the day's rate and with the margin. */
  pays: (usd: number) => string
  canWrite: boolean
  onChange: (country: string, patch: Partial<AbroadRate>) => void
}) {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const names = new Intl.DisplayNames([locale, 'en'], { type: 'region' })
  const countries = Object.keys(rates)
    .map(code => ({ code, name: names.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, locale))
  const price = (c: { code: string; name: string }, key: keyof AbroadRate, channel: string) => (
    <input
      className={`${inputCls} max-w-[7rem] text-end tabular-nums`}
      type="number"
      min={0}
      max={1}
      step="any"
      aria-label={`${c.name} ${channel}`}
      value={rates[c.code][key]}
      disabled={!canWrite}
      onChange={e => onChange(c.code, { [key]: num(e.target.value) })}
    />
  )

  return (
    <section className="space-y-3 border-t border-border-default pt-5 min-w-0">
      <div>
        <h3 className="text-sm font-semibold text-foreground">{t('pricing.message.abroad.title')}</h3>
        <p className="mt-1 text-xs text-foreground-muted">{t('pricing.message.abroad.intro', { fee: `$${WHATSAPP_FEE_USD}` })}</p>
      </div>
      <div className="max-h-[28rem] overflow-auto -mx-4 sm:mx-0">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="sticky top-0 z-[1] bg-surface-elevated">
            <tr className="text-start text-xs uppercase tracking-wide text-foreground-muted border-b border-border-default">
              <th className="py-2 ps-4 sm:ps-0 pe-3 text-start font-medium">{t('pricing.message.abroad.country')}</th>
              <th className="py-2 pe-3 font-medium text-end">{t('pricing.message.abroad.sms')}</th>
              <th className="py-2 pe-3 font-medium text-end">{t('pricing.message.storePays')}</th>
              <th className="py-2 pe-3 font-medium text-end">{t('pricing.message.abroad.whatsapp')}</th>
              <th className="py-2 pe-4 sm:pe-0 font-medium text-end">{t('pricing.message.storePays')}</th>
            </tr>
          </thead>
          <tbody>
            {countries.map(c => (
              <tr key={c.code} className="border-b border-border-default last:border-0">
                <td className="py-2 ps-4 sm:ps-0 pe-3">
                  <span className="font-medium text-foreground">{c.name}</span> <span className="text-xs text-foreground-muted"><Ltr>{c.code}</Ltr></span>
                </td>
                <td className="py-2 pe-3 text-end">{price(c, 'smsUsd', 'SMS')}</td>
                <td className="py-2 pe-3 text-end tabular-nums whitespace-nowrap">{pays(rates[c.code].smsUsd)}</td>
                <td className="py-2 pe-3 text-end">{price(c, 'whatsappUsd', 'WhatsApp')}</td>
                <td className="py-2 pe-4 sm:pe-0 text-end tabular-nums whitespace-nowrap">{pays(rates[c.code].whatsappUsd + WHATSAPP_FEE_USD)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
