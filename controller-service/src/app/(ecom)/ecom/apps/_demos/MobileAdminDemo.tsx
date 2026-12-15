'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import type { ReactNode } from 'react'
import { LayoutList, Pointer, ScanLine } from 'lucide-react'
import { rs, type DemoStep } from './kit'
import { Barcode, Laser, Tile, useSample } from './motion-a'
import { CARD, Chip, Film, Press, Rise, useFilm } from './motion-b'

/** A phone outline the film plays inside. */
function Phone({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex h-full w-full max-w-[16.5rem] min-w-0 flex-col gap-2 overflow-hidden rounded-[1.75rem] border-4 border-border-default bg-surface px-2.5 pb-3 pt-2">
      <span aria-hidden className="mx-auto h-1.5 w-12 shrink-0 rounded-full bg-surface-elevated" />
      {children}
    </div>
  )
}

export default function MobileAdminDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'cards', label: t('apps.demos.mobileAdmin.stepCards'), icon: LayoutList },
    { id: 'tap', label: t('apps.demos.mobileAdmin.stepTap'), icon: Pointer },
    { id: 'scan', label: t('apps.demos.mobileAdmin.stepScan'), icon: ScanLine },
  ]
  const film = useFilm(STEPS, [3, 3, 3])
  const b = film.beat
  const orders = [
    { id: '#1043', name: 'Ananya Iyer', total: 2499, status: t('apps.words.processing'), tone: 'warn' as const },
    { id: '#1042', name: 'Rahul M.', total: 899, status: t('apps.words.new'), tone: 'neutral' as const },
    { id: '#1041', name: 'Priya S.', total: 1250, status: t('apps.words.shipped'), tone: 'ok' as const },
  ]
  return (
    <Film film={film} caption={t('apps.demos.mobileAdmin.caption')}>
      {film.step === 'cards' && (
        <Phone>
          <p className="px-1 text-sm font-bold">{t('apps.words.orders')}</p>
          {orders.map((o, i) => (
            <Rise key={o.id} show={b >= i + 1} className={clsx(CARD, 'space-y-1')}>
              <div className="flex items-center justify-between gap-2 text-xs">
                <b className="truncate">{o.id}</b>
                <span className="shrink-0 tabular-nums">{rs(o.total)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-xs text-foreground-muted">{o.name}</span>
                <Chip side tone={o.tone}>{o.status}</Chip>
              </div>
            </Rise>
          ))}
        </Phone>
      )}

      {film.step === 'tap' && (
        <Phone>
          <div className={clsx(CARD, 'space-y-1')}>
            <p className="text-sm font-bold">#1043 · Ananya Iyer</p>
            <p className="text-xs text-foreground-muted">{item('headphones')} · {rs(2499)}</p>
          </div>
          <Press pressed={b >= 1} done={b >= 2} label={t('apps.demos.mobileAdmin.markShipped')} doneLabel={t('apps.words.shipped')} onClick={film.finish} />
          <Rise show={b >= 3}><p className="px-1 text-xs text-foreground-secondary">{t('apps.demos.mobileAdmin.tapNote')}</p></Rise>
        </Phone>
      )}

      {film.step === 'scan' && (
        <Phone>
          <p className="px-1 text-sm font-bold">{t('apps.demos.mobileAdmin.scanTitle')}</p>
          <div className="relative overflow-hidden rounded-2xl org-sand px-3 py-4">
            <Laser on={b >= 1 && b < 2} />
            <Barcode className="h-12" unit={1.5} />
          </div>
          <Rise show={b >= 2} className={clsx(CARD, 'flex items-center gap-2')}>
            <Tile kind="lamp" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold">{item('lamp')}</p>
              <p className="truncate text-[11px] text-foreground-muted">{t('apps.demos.mobileAdmin.shelfAt', { code: 'A-02-3-B' })}</p>
            </div>
          </Rise>
          <Rise show={b >= 3}><p className="px-1 text-xs text-foreground-secondary">{t('apps.demos.mobileAdmin.scanNote')}</p></Rise>
        </Phone>
      )}
    </Film>
  )
}
