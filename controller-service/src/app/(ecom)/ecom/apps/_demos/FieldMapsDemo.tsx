'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { ArrowRight, Columns3, Layers, ShieldCheck, Upload } from 'lucide-react'
import { type DemoStep } from './kit'
import { Tile, useSample } from './motion-a'
import { CARD, Chip, Film, Rise, Row, useFilm } from './motion-b'

export default function FieldMapsDemo() {
  const t = useTranslations('controller.ecom')
  const { item, cat } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'map', label: t('apps.demos.fieldMaps.stepMap'), icon: Columns3 },
    { id: 'fallback', label: t('apps.demos.fieldMaps.stepFallback'), icon: Layers },
    { id: 'rules', label: t('apps.demos.fieldMaps.stepRules'), icon: ShieldCheck },
    { id: 'push', label: t('apps.demos.fieldMaps.stepPush'), icon: Upload },
  ]
  const film = useFilm(STEPS, [4, 3, 3, 3])
  const b = film.beat
  const fields = [
    { ours: t('apps.demos.fieldMaps.brand'), theirs: 'brand' },
    { ours: t('apps.demos.fieldMaps.colour'), theirs: 'color' },
    { ours: t('apps.demos.fieldMaps.modelNo'), theirs: 'model_number' },
    { ours: t('apps.demos.fieldMaps.material'), theirs: 'material' },
  ]
  const units = [
    { sku: 'NS-AUD-01-BLK', ok: true },
    { sku: 'NS-AUD-01-WHT', ok: true },
    { sku: 'NS-AUD-01-RED', ok: false },
  ]
  return (
    <Film film={film} caption={t('apps.demos.fieldMaps.caption')}>
      {film.step === 'map' && (
        <>
          <div className="flex items-center justify-between gap-2">
            <p className="min-w-0 truncate text-sm font-semibold">Amazon · {cat('headphones')}</p>
            <Chip side tone="neutral">{t('apps.demos.fieldMaps.defaults')}</Chip>
          </div>
          {fields.map((f, i) => (
            <Rise key={f.theirs} show={b >= i + 1} x={-16} y={0} className={clsx(CARD, 'flex items-center gap-2 text-sm')}>
              <span className="min-w-0 flex-1 truncate">{f.ours}</span>
              <ArrowRight aria-hidden className="h-4 w-4 shrink-0 ecom-accent-text" />
              <span className="min-w-0 flex-1 truncate text-right font-mono text-xs">{f.theirs}</span>
            </Rise>
          ))}
        </>
      )}

      {film.step === 'fallback' && (
        <>
          <p className="break-words text-sm font-semibold">{t('apps.demos.fieldMaps.colour')} → <span className="font-mono text-xs">color</span></p>
          <div className={clsx(CARD, 'space-y-2')}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.fieldMaps.chain')}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <Rise show={b >= 1} x={-8} y={0}><Chip tone="neutral">{t('apps.demos.fieldMaps.variantColour')}</Chip></Rise>
              <Rise show={b >= 2} x={-8} y={0}><Chip tone="neutral">{t('apps.demos.fieldMaps.productColour')}</Chip></Rise>
              <Rise show={b >= 3} x={-8} y={0}><Chip tone="ok">{t('apps.demos.fieldMaps.fixedValue', { value: 'Black' })}</Chip></Rise>
            </div>
          </div>
          <Rise show={b >= 3} className={clsx(CARD, 'space-y-1')}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.fieldMaps.translations')}</p>
            <Row label="Jet black" value="Black" />
            <Row label="Matte white" value="White" />
          </Rise>
        </>
      )}

      {film.step === 'rules' && (
        <>
          <div className={clsx(CARD, 'space-y-1')}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.fieldMaps.ruleTitle')}</p>
            <p className="break-words text-sm">{t('apps.demos.fieldMaps.rule')}</p>
          </div>
          <Rise show={b >= 1} className={clsx(CARD, 'flex items-center gap-3')}>
            <Tile kind="headphones" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{item('headphones')}</p>
              <p className="truncate font-mono text-xs text-foreground-muted">NS-AUD-01-RED</p>
            </div>
          </Rise>
          <Rise show={b >= 2} y={6}><Chip tone="warn">{t('apps.demos.fieldMaps.missing', { fields: 'Color, Included Components' })}</Chip></Rise>
          <Rise show={b >= 3}><p className="text-sm text-foreground-secondary">{t('apps.demos.fieldMaps.formCheck')}</p></Rise>
        </>
      )}

      {film.step === 'push' && (
        <>
          {units.map((u, i) => (
            <Rise key={u.sku} show={b >= i + 1} x={24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
              <span className="min-w-0 flex-1 truncate font-mono text-xs sm:text-sm">{u.sku}</span>
              <Chip side tone={u.ok ? 'ok' : 'warn'}>{u.ok ? t('apps.demos.fieldMaps.pushed') : t('apps.demos.fieldMaps.heldBack')}</Chip>
            </Rise>
          ))}
          <Rise show={b >= 3}><p className="text-sm text-foreground-secondary">{t('apps.demos.fieldMaps.exportNote')}</p></Rise>
        </>
      )}
    </Film>
  )
}
