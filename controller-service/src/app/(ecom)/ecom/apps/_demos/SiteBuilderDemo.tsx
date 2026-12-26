'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { LayoutTemplate, PenLine, SlidersHorizontal, Rocket, GripVertical, ImageIcon } from 'lucide-react'
import { type DemoStep } from './kit'
import { CARD, Chip, Film, Press, Rise, Seal, Typed, useFilm } from './motion-b'

function Toggle({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={clsx('relative h-5 w-9 shrink-0 rounded-full transition-colors duration-500', on ? 'org-burgundy-bg' : 'org-sand')}>
      <span className={clsx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all duration-500', on ? 'start-[1.1rem]' : 'start-0.5')} />
    </span>
  )
}

export default function SiteBuilderDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'blocks', label: t('apps.demos.siteBuilder.stepBlocks'), icon: LayoutTemplate },
    { id: 'edit', label: t('apps.demos.siteBuilder.stepEdit'), icon: PenLine },
    { id: 'controls', label: t('apps.demos.siteBuilder.stepControls'), icon: SlidersHorizontal },
    { id: 'live', label: t('apps.demos.siteBuilder.stepLive'), icon: Rocket },
  ]
  const film = useFilm(STEPS, [4, 3, 4, 3])
  const b = film.beat
  const devices = [t('apps.demos.siteBuilder.desktop'), t('apps.demos.siteBuilder.phone'), t('apps.demos.siteBuilder.app')]
  const blocks = [t('apps.demos.siteBuilder.announcement'), t('apps.demos.siteBuilder.banner'), t('apps.demos.siteBuilder.products'), t('apps.demos.siteBuilder.faq')]
  const sides = [t('apps.demos.siteBuilder.left'), t('apps.demos.siteBuilder.right')]
  const switches = [t('apps.demos.siteBuilder.cod'), t('apps.demos.siteBuilder.whatsapp'), t('apps.demos.siteBuilder.loyalty'), t('apps.demos.siteBuilder.referral')]
  const heading = t('apps.demos.siteBuilder.headingText')
  return (
    <Film film={film} caption={t('apps.demos.siteBuilder.caption')}>
      {film.step === 'blocks' && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {devices.map((d, i) => (
              <span key={d} className={clsx('max-w-full truncate rounded-full px-3 py-1 text-xs font-medium', i === 0 ? 'org-burgundy-bg' : 'bg-surface-elevated text-foreground-secondary')}>{d}</span>
            ))}
          </div>
          {blocks.map((name, i) => (
            <Rise key={name} show={b >= i + 1} x={-24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
              <GripVertical aria-hidden className="h-4 w-4 shrink-0 text-foreground-muted" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</span>
            </Rise>
          ))}
        </>
      )}

      {film.step === 'edit' && (
        <>
          <div className={CARD}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.siteBuilder.heading')}</p>
            <p className="break-words text-sm font-bold"><Typed text={heading} on={b >= 1} /></p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-foreground-muted">{t('apps.demos.siteBuilder.imageSide')}</span>
            {sides.map((s, i) => (
              <span key={s} className={clsx('rounded-full px-3 py-1 text-xs font-medium transition-colors duration-500', i === 1 && b >= 2 ? 'org-burgundy-bg' : 'bg-surface-elevated text-foreground-secondary')}>{s}</span>
            ))}
          </div>
          <Rise show={b >= 3} className="grid grid-cols-2 gap-3 rounded-2xl p-3 org-sand">
            <span className={clsx('grid h-24 place-items-center rounded-xl org-rose', b >= 2 ? 'order-2' : 'order-1')}><ImageIcon aria-hidden className="h-8 w-8 ecom-accent-text" /></span>
            <span className="order-1 min-w-0 self-center break-words font-display text-base font-black">{heading}</span>
          </Rise>
        </>
      )}

      {film.step === 'controls' && (
        <>
          {switches.map((s, i) => (
            <div key={s} className={clsx(CARD, 'flex items-center gap-3')}>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{s}</span>
              <Toggle on={b >= i + 1} />
            </div>
          ))}
          <p className="text-sm text-foreground-secondary">{t('apps.demos.siteBuilder.controlsNote')}</p>
        </>
      )}

      {film.step === 'live' && (
        <>
          <Rise show={b >= 1} y={6}><Chip tone="neutral">{t('apps.demos.siteBuilder.draftSaved')}</Chip></Rise>
          <div className="flex flex-wrap items-center gap-4">
            <Press pressed={b >= 2} done={b >= 3} label={t('apps.demos.siteBuilder.makeLive')} doneLabel={t('apps.demos.siteBuilder.isLive')} onClick={film.finish} />
            <Seal show={b >= 3} label={t('apps.demos.siteBuilder.live')} />
          </div>
          <p className="text-sm text-foreground-secondary">{t('apps.demos.siteBuilder.switchBack')}</p>
        </>
      )}
    </Film>
  )
}
