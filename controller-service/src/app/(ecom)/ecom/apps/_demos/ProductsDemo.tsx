'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Package, Boxes, ImageIcon, Rocket, Store, Plus } from 'lucide-react'
import ProductArt from '@controller/app/(ecom)/ecom/_demo/ProductArt'
import { AppDemoShell, useSteps, Field, Panel, Btn, Table, Tag, Done, rs, type DemoStep } from './kit'

// i18n-keys: controller.ecom.apps.words.*
const VARIANTS = [
  { name: 'Black', sku: 'NS-HD-01-BLK', price: 2499, mrp: 3199, stock: 'ok', label: 'inStock' },
  { name: 'White', sku: 'NS-HD-01-WHT', price: 2499, mrp: 3199, stock: 'warn', label: 'lowStock' },
  { name: 'Sand', sku: 'NS-HD-01-SND', price: 2699, mrp: 3399, stock: 'ok', label: 'inStock' },
] as const

export default function ProductsDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'details', label: t('apps.demos.products.stepDetails'), icon: Package },
    { id: 'variants', label: t('apps.demos.products.stepVariants'), icon: Boxes },
    { id: 'media', label: t('apps.demos.products.stepMedia'), icon: ImageIcon },
    { id: 'publish', label: t('apps.demos.products.stepPublish'), icon: Rocket },
    { id: 'live', label: t('apps.demos.products.stepLive'), icon: Store },
  ]
  const s = useSteps(STEPS)
  const [count, setCount] = useState(1)
  const [published, setPublished] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={s.step === 'live' ? 'novastore.jeffistores.in' : t('apps.demos.products.caption')}>
      {s.step === 'details' && (
        <div className="h-full flex flex-col sm:flex-row gap-4 sm:gap-6">
          <div className="shrink-0 w-full sm:w-56 rounded-2xl org-sand p-4 grid place-items-center">
            <ProductArt category="Electronics" className="w-28 h-28 sm:w-40 sm:h-40" />
          </div>
          <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3 content-start">
            <div className="sm:col-span-2"><Field label={t('apps.demos.products.productName')} value="Wireless Headphones" /></div>
            <Field label="SKU" value="NS-HD-01" hint={t('apps.words.auto')} />
            <Field label={t('apps.demos.products.category')} value="Electronics" />
            <Field label={t('apps.demos.products.sellingPrice')} value={rs(2499)} />
            <Field label="MRP" value={rs(3199)} hint={t('apps.words.pctOff', { pct: '22%' })} />
            <Field label="GST" value="18%" />
            <Field label={t('apps.demos.products.hsn')} value="85183000" />
          </div>
        </div>
      )}
      {s.step === 'variants' && (
        <Panel title={t('apps.demos.products.variants')} action={<Btn onClick={() => setCount(c => Math.min(3, c + 1))} disabled={count >= 3}><Plus className="w-3.5 h-3.5" /> {t('apps.demos.products.addVariant')}</Btn>}>
          <Table cols={[t('apps.demos.products.variant'), 'SKU', t('apps.words.price'), 'MRP', t('apps.demos.products.stock')]} rows={VARIANTS.slice(0, count).map(v => [v.name, v.sku, rs(v.price), <s key="m" className="opacity-60">{rs(v.mrp)}</s>, <Tag key="t" tone={v.stock}>{t(`apps.words.${v.label}`)}</Tag>])} />
        </Panel>
      )}
      {s.step === 'media' && (
        <div className="h-full grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
          <div className="grid grid-cols-3 gap-3 content-start">
            {['var(--org-peach)', 'var(--org-sage)', 'var(--org-apricot)', 'var(--org-sand)', 'var(--org-sage)', 'var(--org-peach)'].map((c, i) => (
              <div key={i} className="aspect-square rounded-2xl grid place-items-center" style={{ background: c }}>{i === 0 && <ProductArt category="Electronics" className="w-16 h-16" />}</div>
            ))}
          </div>
          <div className="space-y-3">
            <Field label={t('apps.words.seoTitle')} value="Wireless Headphones — Nova Shop" hint={t('apps.demos.products.seoChars', { count: 52 })} />
            <Field label={t('apps.demos.products.metaDescription')} value={t('apps.demos.products.metaSample')} hint="148" />
            <Field label="URL" value="/products/wireless-headphones" />
          </div>
        </div>
      )}
      {s.step === 'publish' && (
        <Done icon={Rocket} title={t('apps.demos.products.readyTitle')} copy={t('apps.demos.products.readyCopy', { count })} done={published} onAction={() => setPublished(true)} actionLabel={t('apps.demos.products.publishProduct')} doneLabel={t('apps.words.published')} action={<Btn onClick={() => s.go('live')}>{t('apps.demos.products.seeOnStorefront')}</Btn>} />
      )}
      {s.step === 'live' && (
        <div className="h-full grid place-items-center">
          <div className="w-full max-w-xs rounded-[2rem] org-sand overflow-hidden">
            <div className="aspect-square org-peach grid place-items-center"><ProductArt category="Electronics" className="w-32 h-32" /></div>
            <div className="p-5">
              <span className="text-[11px] text-foreground-muted">Electronics</span>
              <p className="font-display font-black text-lg text-foreground">Wireless Headphones</p>
              <div className="mt-1 flex items-baseline gap-2"><span className="text-base font-bold">{rs(2499)}</span><s className="text-xs opacity-60">{rs(3199)}</s><Tag tone="ok">{t('apps.words.pctOff', { pct: '22%' })}</Tag></div>
              <Btn>{t('apps.demos.products.addToCart')}</Btn>
            </div>
          </div>
        </div>
      )}
    </AppDemoShell>
  )
}
