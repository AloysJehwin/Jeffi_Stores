'use client'

import { useTranslations } from 'next-intl'
import { Package, Boxes, ImageIcon, Rocket, Store, Plus, ShoppingCart } from 'lucide-react'
import clsx from 'clsx'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { rs, type DemoStep } from './kit'
import { Art, Cell, Chip, Film, Head, Press, Row, Show, Stamp, Tick, Typed, useSample } from './motion-a'

const VARIANTS = [
  { color: 'black', swatch: 'var(--color-foreground)', sku: 'NS-HD-01-BLK', price: 2499, tone: 'ok', stock: 'inStock' },
  { color: 'burgundy', swatch: 'var(--org-burgundy)', sku: 'NS-HD-01-BUR', price: 2699, tone: 'warn', stock: 'lowStock' },
  { color: 'sand', swatch: 'var(--org-sand-deep)', sku: 'NS-HD-01-SND', price: 2499, tone: 'ok', stock: 'inStock' },
] as const
const SHOTS = ['org-rose', 'org-gold-soft', 'org-sage', 'org-sand', 'org-rose', 'org-gold-soft']

// i18n-keys: controller.ecom.apps.words.*
export default function ProductsDemo() {
  const t = useTranslations('controller.ecom')
  const sample = useSample()
  const STEPS: DemoStep[] = [
    { id: 'details', label: t('apps.demos.products.stepDetails'), icon: Package },
    { id: 'variants', label: t('apps.demos.products.stepVariants'), icon: Boxes },
    { id: 'media', label: t('apps.demos.products.stepMedia'), icon: ImageIcon },
    { id: 'publish', label: t('apps.demos.products.stepPublish'), icon: Rocket },
    { id: 'live', label: t('apps.demos.products.stepLive'), icon: Store },
  ]
  const name = sample.item('headphones')
  const category = sample.cat('electronics')
  const off = t('apps.words.pctOff', { pct: '22%' })
  return (
    <Film steps={STEPS} beats={[6, 4, 5, 5, 4]} caption={step => (step === 'live' ? 'novastore.jeffistores.in' : t('apps.demos.products.caption'))}>
      {(step, beat) => (
        <>
          {step === 'details' && (
            <div className="grid grid-cols-[6rem_minmax(0,1fr)] content-start gap-3 sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-x-5">
              <Show when={beat >= 1} className="grid h-24 place-items-center rounded-3xl org-rose sm:row-span-3 sm:h-60">
                <Art kind="headphones" className="h-16 w-16 sm:h-36 sm:w-36" />
              </Show>
              <div className="min-w-0 self-center sm:self-start">
                <p className="break-words font-display text-lg font-black leading-tight text-foreground sm:text-2xl">
                  <Typed text={name} run={beat >= 2} />
                </p>
                <Show when={beat >= 2} className="mt-2 flex flex-wrap gap-1.5">
                  <Chip tone="rose">{category}</Chip>
                  <Chip>NS-HD-01 · {t('apps.words.auto')}</Chip>
                </Show>
              </div>
              <Show when={beat >= 3} className="col-span-2 rounded-2xl bg-surface-elevated p-3 sm:col-span-1">
                <span className="block text-[11px] font-medium text-foreground-muted">{t('apps.demos.products.sellingPrice')}</span>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <CountUp value={beat >= 3 ? 2499 : 0} format="inr" className="font-display text-3xl font-black ecom-accent-text" />
                  <s className="text-sm text-foreground-muted">MRP {rs(3199)}</s>
                  <Stamp when={beat >= 4}><Chip tone="bad">{off}</Chip></Stamp>
                </div>
              </Show>
              <div className="col-span-2 grid grid-cols-2 content-start gap-2 sm:col-span-1">
                <Show when={beat >= 5}><Cell label="GST">18%</Cell></Show>
                <Show when={beat >= 5} delay={0.08}><Cell label={t('apps.demos.products.hsn')}>85183000</Cell></Show>
                <Show when={beat >= 6} className="col-span-2"><Cell label={t('apps.demos.products.metaDescription')} wrap>{t('apps.demos.products.metaSample')}</Cell></Show>
              </div>
            </div>
          )}

          {step === 'variants' && (
            <>
              <Head title={t('apps.demos.products.variants')} right={<Press icon={Plus} label={t('apps.demos.products.addVariant')} tick={Math.min(beat, 3)} />} />
              <div className="space-y-2">
                {VARIANTS.map((v, i) => (
                  <Show key={v.sku} when={beat > i} x={28} y={0}>
                    <Row
                      lead={<span className="h-9 w-9 shrink-0 rounded-full border-2 border-border-secondary" style={{ background: v.swatch }} />}
                      title={t(`apps.demos.products.colors.${v.color}`)}
                      sub={v.sku}
                      right={<><b className="text-sm tabular-nums text-foreground">{rs(v.price)}</b><Chip tone={v.tone}>{t(`apps.words.${v.stock}`)}</Chip></>}
                    />
                  </Show>
                ))}
              </div>
            </>
          )}

          {step === 'media' && (
            <div className="grid grid-cols-1 content-start gap-3 sm:grid-cols-2 sm:gap-5">
              <div className="grid grid-cols-6 content-start gap-1.5 sm:grid-cols-3 sm:gap-2">
                {SHOTS.map((tone, i) => (
                  <Show key={i} when={beat >= 1 + Math.floor(i / 3)} delay={(i % 3) * 0.09} className={clsx('grid aspect-square place-items-center rounded-xl sm:rounded-2xl', tone)}>
                    <Art kind="headphones" className="h-3/4 w-3/4" />
                  </Show>
                ))}
              </div>
              <div className="space-y-2">
                <Show when={beat >= 3}>
                  <Cell label={t('apps.words.seoTitle')} hint={t('apps.demos.products.seoChars', { count: 52 })}><Typed text={`${name} — Nova Shop`} run={beat >= 3} /></Cell>
                </Show>
                <Show when={beat >= 4}>
                  <Cell label={t('apps.demos.products.metaDescription')} wrap><Typed text={t('apps.demos.products.metaSample')} run={beat >= 4} ms={16} /></Cell>
                </Show>
                <Show when={beat >= 5}><Cell label="URL">/products/wireless-headphones</Cell></Show>
              </div>
            </div>
          )}

          {step === 'publish' && (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <h3 className="font-display text-2xl font-black text-foreground">{t('apps.demos.products.readyTitle')}</h3>
              <div className="mt-3 w-full max-w-xs space-y-2 text-left">
                {STEPS.slice(0, 3).map((s, i) => (
                  <Show key={s.id} when={beat > i} x={-16} y={0}><Row lead={<Tick on={beat > i} />} title={s.label} /></Show>
                ))}
              </div>
              <p className="mt-3 max-w-xs text-xs text-foreground-secondary">{t('apps.demos.products.readyCopy', { count: 3 })}</p>
              <div className="mt-3 max-w-full"><Press icon={Rocket} label={t('apps.demos.products.publishProduct')} done={beat >= 4} doneLabel={t('apps.words.published')} /></div>
              <Show when={beat >= 5} className="mt-2"><Chip tone="rose">{t('apps.demos.products.seeOnStorefront')}</Chip></Show>
            </div>
          )}

          {step === 'live' && (
            <div className="grid h-full grid-cols-1 place-items-center">
              <div className="w-full max-w-xs overflow-hidden rounded-[2rem] org-sand">
                <div className="relative grid aspect-[16/10] place-items-center org-rose">
                  <Art kind="headphones" className="h-28 w-28" />
                  <span className="absolute right-3 top-3 grid h-10 w-10 place-items-center rounded-full bg-surface-elevated">
                    <ShoppingCart className="h-4 w-4 text-foreground" />
                    <Stamp when={beat >= 3} tilt={0} className="absolute -right-1 -top-1">
                      <span className="grid h-5 w-5 place-items-center rounded-full org-burgundy-bg text-[11px] font-bold">1</span>
                    </Stamp>
                  </span>
                </div>
                <div className="p-4">
                  <span className="text-[11px] text-foreground-muted">{category}</span>
                  <p className="break-words font-display text-lg font-black leading-tight text-foreground">{name}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <CountUp value={beat >= 1 ? 2499 : 0} format="inr" className="text-base font-bold text-foreground" />
                    <s className="text-xs text-foreground-muted">{rs(3199)}</s>
                    <Stamp when={beat >= 2}><Chip tone="bad">{off}</Chip></Stamp>
                  </div>
                  <div className="mt-3"><Press icon={ShoppingCart} label={t('apps.demos.products.addToCart')} done={beat >= 3} /></div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </Film>
  )
}
