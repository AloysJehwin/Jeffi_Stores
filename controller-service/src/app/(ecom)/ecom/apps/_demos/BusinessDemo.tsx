'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { Building2, ShieldCheck, Tags, ShoppingBag } from 'lucide-react'
import { rs, type DemoStep } from './kit'
import { CARD, Chip, Film, Num, Press, Rise, Row, Seal, TickRow, Typed, useFilm } from './motion-b'

export default function BusinessDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'apply', label: t('apps.demos.business.stepApply'), icon: Building2 },
    { id: 'approve', label: t('apps.words.approve'), icon: ShieldCheck },
    { id: 'pricing', label: t('apps.demos.business.stepPricing'), icon: Tags },
    { id: 'order', label: t('apps.demos.business.stepOrder'), icon: ShoppingBag },
  ]
  const film = useFilm(STEPS, [4, 4, 3, 5])
  const b = film.beat
  const application = [
    { label: t('apps.demos.business.business'), value: 'Meridian Cafés Pvt Ltd' },
    { label: 'GSTIN', value: '33AADCM4321K1ZP' },
    { label: t('apps.words.contact'), value: 'procurement@meridian.cafe' },
  ]
  const products = [
    { name: 'Clay mug set', retail: 899, wholesale: 760, moq: 20 },
    { name: 'Stoneware plate', retail: 249, wholesale: 190, moq: 50 },
  ]
  return (
    <Film film={film} caption={film.step === 'apply' ? 'novastore.business' : t('apps.demos.business.caption')}>
      {film.step === 'apply' && (
        <>
          {application.map((f, i) => (
            <div key={f.label} className={CARD}>
              <p className="text-[11px] text-foreground-muted">{f.label}</p>
              <p className="truncate text-sm" title={f.value}><Typed chars text={f.value} on={b >= i + 1} /></p>
            </div>
          ))}
          <Rise show={b >= 4} y={6}><Chip tone="warn">{t('apps.words.pendingApproval')}</Chip></Rise>
        </>
      )}

      {film.step === 'approve' && (
        <>
          <h3 className="break-words font-display text-lg font-black">{t('apps.demos.business.approveTitle', { name: 'Meridian Cafés' })}</h3>
          <TickRow state={b >= 2 ? 'done' : b >= 1 ? 'busy' : 'todo'}><span className="break-all font-mono text-xs">GSTIN 33AADCM4321K1ZP</span></TickRow>
          <p className="text-sm text-foreground-secondary">{t('apps.demos.business.approveCopy')}</p>
          <div className="flex items-center justify-between gap-3">
            <Press pressed={b >= 2} done={b >= 3} label={t('apps.words.approve')} doneLabel={t('apps.words.approved')} onClick={film.finish} />
            <Seal show={b >= 3} label={t('apps.words.approved')} />
          </div>
          <Rise show={b >= 4} y={6}><Chip tone="ok">{t('apps.demos.business.welcomeSent')}</Chip></Rise>
        </>
      )}

      {film.step === 'pricing' && products.map((p, i) => (
        <Rise key={p.name} show={b >= i + 1} x={-24} y={0} className={CARD}>
          <div className="flex items-center justify-between gap-3">
            <b className="min-w-0 truncate text-sm" title={p.name}>{p.name}</b>
            <Chip side>{`MOQ ${p.moq}`}</Chip>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-foreground-muted">{t('apps.demos.business.retail')}</p>
              <p className={clsx('text-lg tabular-nums text-foreground-secondary', b >= 3 && 'line-through')}>{rs(p.retail)}</p>
            </div>
            <Rise show={b >= 3} y={8} className="min-w-0 rounded-xl px-3 py-1 org-blush">
              <p className="text-[11px] text-foreground-muted">{t('apps.demos.business.wholesale')}</p>
              <p className="font-display text-lg font-black ecom-accent-text"><Num on={b >= 3} value={p.wholesale} /></p>
            </Rise>
          </div>
        </Rise>
      ))}

      {film.step === 'order' && (
        <>
          <div className={clsx(CARD, 'space-y-1.5')}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <b className="text-sm">{t('apps.demos.business.quote', { id: 'QT-0214' })}</b>
              <Chip tone={b >= 4 ? 'ok' : 'warn'}>{b >= 4 ? t('apps.words.approved') : t('apps.words.pendingApproval')}</Chip>
            </div>
            <p className="text-xs text-foreground-muted">{t('apps.words.buyer')}: Meridian Cafés</p>
            <Rise show={b >= 1} y={6}><Row label="40 × Clay mug set" value={rs(30400)} /></Rise>
            <Rise show={b >= 2} y={6} className="space-y-1.5">
              <Row label="50 × Stoneware plate" value={rs(9500)} />
              <Row label="GST 18%" value={rs(7182)} />
            </Rise>
            <Rise show={b >= 3} y={6}><Row label={t('apps.words.total')} value={<Num on={b >= 3} value={47082} />} strong /></Rise>
          </div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-2">
              <Press pressed={b >= 3} done={b >= 4} label={t('apps.words.approve')} doneLabel={t('apps.words.approved')} onClick={film.finish} />
              <Rise show={b >= 5} y={6} className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                {t('apps.words.orderRef', { id: '#1060' })}
                <Chip tone="ok">{t('apps.demos.business.b2bInvoice')}</Chip>
              </Rise>
            </div>
            <Seal show={b >= 4} label={t('apps.words.approved')} />
          </div>
        </>
      )}
    </Film>
  )
}
