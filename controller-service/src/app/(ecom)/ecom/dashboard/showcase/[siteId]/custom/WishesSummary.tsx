'use client'

import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Check, Loader2, Pencil } from 'lucide-react'
import { UI_STYLES } from '@/lib/site/studio/ui-styles'
import { priceText } from '@controller/lib/showcase-custom/price-text'
import type { CustomWishes, Price } from '@controller/lib/showcase-custom/types'
import { Card } from '../../../_components/Card'
import { ghostBtn, noteCls, primaryBtn } from '../../../../onboard/ui'
import type { CustomAnswer } from './api'
import Problem from './Problem'
import StepBar from './StepBar'

// "This is what we will make": the wishes as they were saved (what the design is made from), with the way back to
// change them, what happens next and the price, paid once from the wallet when the owner starts. Without a price in
// the wallet's currency there is nothing to pay yet: the wishes are kept.

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-border-default py-3 last:border-0 md:grid-cols-[12rem_1fr] md:gap-4">
      <dt className="text-sm text-foreground-secondary">{label}</dt>
      <dd className="min-w-0 break-words text-sm text-foreground">{children}</dd>
    </div>
  )
}

export default function WishesSummary({ wishes, price, busy, problem, onEdit, onPay }: {
  wishes: CustomWishes
  price: Price | null
  busy: boolean
  problem: CustomAnswer | null
  onEdit: () => void
  onPay: () => void
}) {
  const t = useTranslations('controller.ecom.showcaseCustom')
  const locale = useLocale()
  const amount = price ? priceText(price, locale) : null
  const looks = wishes.looks.map(id => UI_STYLES.find(s => s.id === id)?.name).filter(Boolean)
  return (
    <Card title={t('summary.heading')} zari>
      <dl>
        <Row label={t('summary.brings')}>{wishes.text}</Row>
        <Row label={t('wishes.looks')}>{looks.length ? looks.join(' · ') : t('summary.ourChoice')}</Row>
        <Row label={t('wishes.colours')}>
          {wishes.colours.length ? (
            <span className="flex flex-wrap gap-1.5">
              {wishes.colours.map(c => <span key={c} title={c} className="h-6 w-6 rounded-full border border-border-default" style={{ background: c }} />)}
            </span>
          ) : t('summary.ourChoice')}
        </Row>
        {wishes.likes.length > 0 && <Row label={t('wishes.likes')}><span dir="ltr">{wishes.likes.map(host).join(', ')}</span></Row>}
        {wishes.must && <Row label={t('wishes.must')}>{wishes.must}</Row>}
        {wishes.mustNot && <Row label={t('wishes.mustNot')}>{wishes.mustNot}</Row>}
        {wishes.photos.length > 0 && <Row label={t('wishes.photos')}>{t('summary.photos', { count: wishes.photos.length })}</Row>}
      </dl>
      <div className="mt-1 flex justify-end">
        <button type="button" onClick={onEdit} disabled={busy} className={`${ghostBtn} px-3`}>
          <Pencil className="h-4 w-4" aria-hidden /> {t('summary.edit')}
        </button>
      </div>

      <div className="mt-4 grid gap-4 rounded-2xl org-sand p-5 max-md:rounded-xl max-md:p-4 md:grid-cols-[1fr_auto] md:items-center">
        <div className="space-y-2 text-sm text-foreground">
          <p>{t('summary.steps')}</p>
          <ul className="space-y-1 text-foreground-secondary">
            {[t('summary.liveStays'), t('summary.changes'), t('summary.refund')].map(line => (
              <li key={line} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 ecom-accent-text" aria-hidden /> {line}</li>
            ))}
          </ul>
        </div>
        {amount && (
          <div className="text-start md:text-end">
            <p className="font-display text-3xl font-black tabular-nums [overflow-wrap:anywhere]">{amount}</p>
            <p className="text-xs text-foreground-secondary">{t('summary.price')}</p>
          </div>
        )}
      </div>

      {!amount && problem?.code !== 'no_price' && <p className={`${noteCls} mt-4 org-sand text-foreground`}>{t('problem.no_price')}</p>}
      <Problem answer={problem} className="mt-4" />
      {amount && (
        <StepBar>
          <button type="button" onClick={onPay} disabled={busy} className={primaryBtn}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {t('summary.pay', { price: amount })}
          </button>
        </StepBar>
      )}
    </Card>
  )
}
