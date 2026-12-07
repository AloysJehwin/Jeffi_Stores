'use client'

import { useTranslations } from 'next-intl'
import { MailCheck, Star, ShieldCheck, Store } from 'lucide-react'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { type DemoStep } from './kit'
import { Bar, Chip, Film, Head, Press, Show, Stars, Status, Tile, Typed, useSample } from './motion-a'

const SPREAD = [19, 3, 1, 0, 0]
const COUNT = SPREAD.reduce((a, b) => a + b, 0)

export default function ReviewsDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'request', label: t('apps.demos.reviews.stepRequest'), icon: MailCheck },
    { id: 'rate', label: t('apps.demos.reviews.stepRate'), icon: Star },
    { id: 'moderate', label: t('apps.demos.reviews.stepModerate'), icon: ShieldCheck },
    { id: 'pdp', label: t('apps.demos.reviews.stepPdp'), icon: Store },
  ]
  const product = item('headphones')
  return (
    <Film steps={STEPS} beats={[4, 8, 4, 4]} caption={step => (step === 'pdp' ? 'novastore.jeffistores.in' : t('apps.demos.reviews.caption'))}>
      {(step, beat) => (
        <>
          {step === 'request' && (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <h3 className="font-display text-xl font-black text-foreground">{t('apps.demos.reviews.deliveredTitle', { id: '#1043', count: 3 })}</h3>
              <Show when={beat >= 1} x={-40} y={0} className="mt-4 w-full max-w-xs rounded-3xl rounded-bl-md org-sand p-4 text-left">
                <p className="text-xs font-semibold org-burgundy-text">Nova Shop</p>
                <p className="mt-1 text-sm text-foreground">{t('apps.demos.reviews.requestCopy')}</p>
                <div className="mt-3 flex items-center gap-3"><Tile kind="headphones" /><Stars n={0} className="h-5 w-5" /></div>
              </Show>
              <div className="mt-4 max-w-full"><Press icon={MailCheck} label={t('apps.demos.reviews.sendRequest')} done={beat >= 2} doneLabel={t('apps.demos.reviews.requestSent')} /></div>
              <Show when={beat >= 3} className="mt-3"><Chip tone="ok">✓✓ {t('apps.demos.reviews.opened')}</Chip></Show>
            </div>
          )}

          {step === 'rate' && (
            <div className="grid h-full grid-cols-1 place-items-center">
              <div className="w-full max-w-sm rounded-[2rem] org-sand p-6 text-center">
                <p className="text-xs text-foreground-muted">Ananya Iyer · {product}</p>
                <div className="mt-4"><Stars n={Math.min(beat, 5)} className="h-9 w-9" /></div>
                <p className="mt-4 min-h-16 text-sm text-foreground"><Typed text={t('apps.demos.reviews.quote')} run={beat >= 5} ms={20} /></p>
              </div>
            </div>
          )}

          {step === 'moderate' && (
            <>
              <Head title={t('apps.demos.reviews.pendingReviews')} />
              <div className="space-y-3">
                <Show when={beat >= 1} className="rounded-2xl bg-surface-elevated p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-semibold text-foreground">Ananya Iyer</span>
                    <Status tone={beat >= 3 ? 'ok' : 'warn'} label={beat >= 3 ? t('apps.words.published') : t('apps.words.pending')} />
                  </div>
                  <div className="mt-1 flex items-center gap-2"><Stars n={5} /><span className="min-w-0 truncate text-xs text-foreground-muted">{product}</span></div>
                  <p className="mt-2 text-sm text-foreground-secondary">{t('apps.demos.reviews.quoteShort')}</p>
                  <div className="mt-3"><Press icon={ShieldCheck} label={t('apps.words.approve')} done={beat >= 3} doneLabel={t('apps.words.approved')} /></div>
                </Show>
                <Show when={beat >= 2} className="rounded-2xl bg-surface-elevated p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-semibold text-foreground">Rahul Menon</span>
                    <Chip tone="ok">{t('apps.words.published')}</Chip>
                  </div>
                  <div className="mt-1 flex items-center gap-2"><Stars n={4} /><span className="min-w-0 truncate text-xs text-foreground-muted">{item('mugSet')}</span></div>
                </Show>
              </div>
            </>
          )}

          {step === 'pdp' && (
            <div className="mx-auto max-w-md">
              <div className="flex items-center gap-3">
                <Tile kind="headphones" />
                <p className="min-w-0 break-words font-display text-xl font-black leading-tight text-foreground">{product}</p>
              </div>
              <div className="mt-3 flex items-center gap-4 rounded-3xl org-sand p-4">
                <div className="shrink-0 text-center">
                  <CountUp value={beat >= 1 ? 4.8 : 0} decimals={1} className="font-display text-4xl font-black ecom-accent-text" />
                  <div><Stars n={beat >= 1 ? 5 : 0} className="h-3.5 w-3.5" /></div>
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  {SPREAD.map((n, i) => (
                    <div key={i} className="flex items-center gap-2 text-[11px] tabular-nums text-foreground-muted">
                      <span className="w-5 shrink-0">{5 - i}★</span>
                      <Bar pct={beat >= 2 ? (n / COUNT) * 100 : 0} color="var(--org-gold)" className="flex-1" />
                      <span className="w-4 shrink-0 text-right">{n}</span>
                    </div>
                  ))}
                </div>
              </div>
              <p className="mt-2 text-xs text-foreground-muted">{t('apps.demos.reviews.summary', { rating: '4.8', count: COUNT })}</p>
              <Show when={beat >= 3} className="mt-2 rounded-2xl bg-surface-elevated p-3 text-sm">
                <p className="flex flex-wrap items-center gap-2 font-semibold text-foreground">Ananya Iyer <Chip tone="ok">✓ {t('apps.words.verified')}</Chip></p>
                <p className="mt-1 text-foreground-secondary">{t('apps.demos.reviews.quoteShort')}</p>
              </Show>
            </div>
          )}
        </>
      )}
    </Film>
  )
}
