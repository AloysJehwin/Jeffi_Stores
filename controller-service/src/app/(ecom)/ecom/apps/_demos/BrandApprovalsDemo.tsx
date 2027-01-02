'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { FileSpreadsheet, Images, BadgeCheck, Send } from 'lucide-react'
import { rs, type DemoStep } from './kit'
import { Art } from './motion-a'
import { CARD, Chip, Film, Rise, TickRow, useFilm } from './motion-b'

export default function BrandApprovalsDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'template', label: t('apps.demos.brandApprovals.stepTemplate'), icon: FileSpreadsheet },
    { id: 'photos', label: t('apps.demos.brandApprovals.stepPhotos'), icon: Images },
    { id: 'brands', label: t('apps.demos.brandApprovals.stepBrands'), icon: BadgeCheck },
    { id: 'submit', label: t('apps.demos.brandApprovals.stepSubmit'), icon: Send },
  ]
  const film = useFilm(STEPS, [4, 3, 3, 3])
  const b = film.beat
  const cells = [
    `${t('apps.demos.brandApprovals.fieldTitle')}: Nova Wireless Headphones`,
    `${t('apps.demos.brandApprovals.fieldBrand')}: Nova Audio`,
    `${t('apps.demos.brandApprovals.fieldMrp')}: ${rs(2999)}`,
    `${t('apps.demos.brandApprovals.fieldHsn')}: 8518`,
  ]
  const shots = [t('apps.demos.brandApprovals.photoMain'), t('apps.demos.brandApprovals.photoSide'), t('apps.demos.brandApprovals.photoBox')]
  const brands = [
    { name: 'Nova Audio', status: t('apps.demos.brandApprovals.approved'), tone: 'ok' as const },
    { name: 'Lumen Home', status: t('apps.demos.brandApprovals.requested'), tone: 'warn' as const },
    { name: 'Acme', status: t('apps.demos.brandApprovals.notApproved'), tone: 'neutral' as const },
  ]
  const ready = [t('apps.demos.brandApprovals.readyListing'), t('apps.demos.brandApprovals.packReady'), t('apps.demos.brandApprovals.readyBrand')]
  return (
    <Film film={film} caption={t('apps.demos.brandApprovals.caption')}>
      {film.step === 'template' && (
        <>
          <div className="flex items-center justify-between gap-2">
            <p className="min-w-0 truncate text-sm font-semibold">{t('apps.demos.brandApprovals.template', { channel: 'Flipkart' })}</p>
            <Chip side tone="ok">{t('apps.demos.brandApprovals.noKeys')}</Chip>
          </div>
          {cells.map((c, i) => <TickRow key={c} state={b > i ? 'done' : b === i ? 'busy' : 'todo'}>{c}</TickRow>)}
        </>
      )}

      {film.step === 'photos' && (
        <>
          <p className="text-sm text-foreground-secondary">{t('apps.demos.brandApprovals.photosCopy')}</p>
          <div className="grid grid-cols-3 gap-2">
            {shots.map((s, i) => (
              <Rise key={s} show={b >= i + 1} className="min-w-0 space-y-1 text-center">
                <span className="grid aspect-square place-items-center rounded-2xl org-blush"><Art kind={i === 2 ? 'parcel' : 'headphones'} className="h-3/5 w-3/5" /></span>
                <span className="block truncate text-xs font-medium text-foreground-secondary">{s}</span>
              </Rise>
            ))}
          </div>
          <Rise show={b >= 3} y={6}><Chip tone="ok">{t('apps.demos.brandApprovals.packReady')}</Chip></Rise>
        </>
      )}

      {film.step === 'brands' && (
        <>
          {brands.map((r, i) => (
            <Rise key={r.name} show={b >= i + 1} x={-24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{r.name}</span>
              <Chip side tone={r.tone}>{r.status}</Chip>
            </Rise>
          ))}
          <Rise show={b >= 3}><p className="text-sm text-foreground-secondary">{t('apps.demos.brandApprovals.neverPushed')}</p></Rise>
        </>
      )}

      {film.step === 'submit' && (
        <>
          {ready.map((r, i) => <TickRow key={r} state={b > i ? 'done' : 'todo'}>{r}</TickRow>)}
          <Rise show={b >= 3} y={6}><Chip tone="warn">{t('apps.demos.brandApprovals.waits', { channel: 'Flipkart' })}</Chip></Rise>
        </>
      )}
    </Film>
  )
}
