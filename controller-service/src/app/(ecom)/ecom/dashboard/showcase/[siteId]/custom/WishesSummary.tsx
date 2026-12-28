'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Check, Loader2, Pencil } from 'lucide-react'
import { usePlatformMoney } from '@/hooks/usePlatformMoney'
import { UI_STYLES } from '@/lib/site/studio/ui-styles'
import type { CustomWishes } from '@controller/lib/showcase-custom/types'
import { Card } from '../../../_components/Card'
import { primaryBtn, secondaryBtn } from '../../../../onboard/ui'
import type { CustomAnswer } from './api'
import Problem from './Problem'

// "This is what we will make": the wishes as they were saved (what the design is made from), what happens next and
// the price, paid once from the wallet when the owner starts.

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

export default function WishesSummary({ wishes, priceInr, busy, problem, onEdit, onPay }: {
  wishes: CustomWishes
  priceInr: number
  busy: boolean
  problem: CustomAnswer | null
  onEdit: () => void
  onPay: () => void
}) {
  const t = useTranslations('controller.ecom.showcaseCustom')
  const money = usePlatformMoney()
  const price = money(priceInr, { fractionDigits: 0 })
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

      <div className="mt-5 grid gap-4 rounded-2xl org-sand p-5 max-md:p-4 md:grid-cols-[1fr_auto] md:items-center">
        <div className="space-y-2 text-sm text-foreground">
          <p>{t('summary.steps')}</p>
          <ul className="space-y-1 text-foreground-secondary">
            {[t('summary.liveStays'), t('summary.changes'), t('summary.refund')].map(line => (
              <li key={line} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 ecom-accent-text" aria-hidden /> {line}</li>
            ))}
          </ul>
        </div>
        <div className="text-start md:text-end">
          <p className="font-display text-3xl font-black tabular-nums">{price}</p>
          <p className="text-xs text-foreground-secondary">{t('summary.price')}</p>
        </div>
      </div>

      <div className="mt-4"><Problem answer={problem} /></div>
      <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-border-default pt-5">
        <button type="button" onClick={onEdit} disabled={busy} className={secondaryBtn}>
          <Pencil className="h-4 w-4" aria-hidden /> {t('summary.edit')}
        </button>
        <button type="button" onClick={onPay} disabled={busy} className={primaryBtn}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {t('summary.pay', { price })}
        </button>
      </div>
    </Card>
  )
}
