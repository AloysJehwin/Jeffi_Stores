'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { Link2, ImagePlus, BarChart3, Send } from 'lucide-react'
import { type DemoStep } from './kit'
import { CARD, Chip, Film, Mini, Num, Press, Rise, Typed, useFilm } from './motion-b'

export default function MetaAdsDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'connect', label: t('apps.demos.metaAds.stepConnect'), icon: Link2 },
    { id: 'ad', label: t('apps.demos.metaAds.stepAd'), icon: ImagePlus },
    { id: 'results', label: t('apps.demos.metaAds.stepResults'), icon: BarChart3 },
    { id: 'capi', label: t('apps.demos.metaAds.stepCapi'), icon: Send },
  ]
  const film = useFilm(STEPS, [3, 4, 3, 4])
  const b = film.beat
  const events = [
    { id: '#1043', status: t('apps.demos.metaAds.sent'), tone: 'ok' as const },
    { id: '#1042', status: t('apps.demos.metaAds.sent'), tone: 'ok' as const },
    { id: '#1041', status: t('apps.demos.metaAds.skipped'), tone: 'warn' as const },
  ]
  return (
    <Film film={film} caption={t('apps.demos.metaAds.caption')}>
      {film.step === 'connect' && (
        <>
          <p className="text-sm text-foreground-secondary">{t('apps.demos.metaAds.intro')}</p>
          <Press pressed={b >= 1} done={b >= 2} label={t('apps.demos.metaAds.connect')} doneLabel={t('apps.demos.metaAds.signedIn')} onClick={film.finish} />
          <Rise show={b >= 2} className={CARD}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.metaAds.chooseAccount')}</p>
            <p className="text-sm font-semibold">Nova Shop</p>
          </Rise>
          <Rise show={b >= 3} y={6}><Chip tone="ok">{t('apps.demos.metaAds.connected')}</Chip></Rise>
        </>
      )}

      {film.step === 'ad' && (
        <>
          <Rise show={b >= 1} className={clsx(CARD, 'space-y-1')}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.metaAds.product')}</p>
            <p className="text-sm font-semibold">Wireless Headphones</p>
            <p className="text-xs text-foreground-muted">{t('apps.demos.metaAds.fills')}</p>
          </Rise>
          <div className={CARD}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.metaAds.headline')}</p>
            <p className="break-words text-sm font-bold"><Typed text={t('apps.demos.metaAds.headlineText')} on={b >= 2} /></p>
          </div>
          <div className={CARD}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.metaAds.primaryText')}</p>
            <p className="min-h-10 break-words text-sm"><Typed text={t('apps.demos.metaAds.primaryTextValue')} on={b >= 3} /></p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Press pressed={b >= 3} done={b >= 4} label={t('apps.demos.metaAds.createAd')} doneLabel={t('apps.demos.metaAds.createdPaused')} onClick={film.finish} />
            <Rise show={b >= 3} y={6}><Chip tone="neutral">{t('apps.demos.metaAds.shopNow')}</Chip></Rise>
          </div>
        </>
      )}

      {film.step === 'results' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Mini label={t('apps.demos.metaAds.spend')} value={<Num on={b >= 1} value={21500} />} />
            <Mini label={t('apps.demos.metaAds.purchases')} value={<Num on={b >= 1} value={58} format="number" />} />
            <Mini label={t('apps.demos.metaAds.roasMeta')} value={<><Num on={b >= 2} value={3.9} format="number" decimals={1} />x</>} />
            <Mini label={t('apps.demos.metaAds.trueRoas')} value={<><Num on={b >= 2} value={3.1} format="number" decimals={1} />x</>} accent />
          </div>
          <Rise show={b >= 3}><p className="text-sm text-foreground-secondary">{t('apps.demos.metaAds.trueNote')}</p></Rise>
        </>
      )}

      {film.step === 'capi' && (
        <>
          {events.map((e, i) => (
            <Rise key={e.id} show={b >= i + 1} x={24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{t('apps.demos.metaAds.purchaseEvent', { id: e.id })}</span>
              <Chip side tone={e.tone}>{e.status}</Chip>
            </Rise>
          ))}
          <Rise show={b >= 4}><p className="text-sm text-foreground-secondary">{t('apps.demos.metaAds.capiNote')}</p></Rise>
        </>
      )}
    </Film>
  )
}
