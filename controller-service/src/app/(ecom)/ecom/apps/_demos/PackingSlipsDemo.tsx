'use client'

import { useTranslations } from 'next-intl'
import { ShoppingBag, FileText, Printer, Stamp as SealIcon } from 'lucide-react'
import clsx from 'clsx'
import { rs, type DemoStep } from './kit'
import { Barcode, Chip, Film, Head, Press, Printout, Row, Show, Stamp, Tick, Tile, useSample } from './motion-a'

export default function PackingSlipsDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'order', label: t('apps.demos.packingSlips.stepOrder'), icon: ShoppingBag },
    { id: 'generate', label: t('apps.demos.packingSlips.stepGenerate'), icon: FileText },
    { id: 'print', label: t('apps.words.print'), icon: Printer },
  ]
  const parts = [t('apps.demos.packingSlips.lineItems'), t('apps.demos.packingSlips.hsnCodes'), t('apps.demos.packingSlips.taxSplit'), t('apps.demos.packingSlips.seal')]
  const pair = (left: string, right: string) => <p className="flex justify-between gap-3"><span className="min-w-0">{left}</span><span className="shrink-0">{right}</span></p>
  const rule = <hr className="border-dashed border-border-secondary" />
  const slip = [
    <p key="title" className="font-sans text-sm font-bold">{t('apps.demos.packingSlips.slipTitle', { id: '#1043' })}</p>,
    <p key="shop" className="text-foreground-muted">Nova Shop · GSTIN 33AABCN0001A1Z9</p>,
    rule,
    pair(`1 × ${item('headphones')}`, rs(2499)),
    <p key="hsn" className="text-foreground-muted">{t('apps.demos.products.hsn')} 85183000</p>,
    pair('CGST 9% + SGST 9%', rs(381)),
    rule,
    <div key="total" className="text-sm font-bold">{pair(t('apps.words.total'), rs(2499))}</div>,
    <p key="to">{t('apps.demos.packingSlips.deliverTo', { address: 'Ananya Iyer, 14 Kasturba Road, Chennai 600001' })}</p>,
    <Barcode key="code" unit={1.5} className="h-7" />,
  ]
  return (
    <Film steps={STEPS} beats={[3, 6, slip.length + 1]} caption={t('apps.demos.packingSlips.caption')}>
      {(step, beat) => (
        <>
          {step === 'order' && (
            <>
              <Head title={t('apps.demos.packingSlips.stepOrder')} />
              <div className="space-y-2">
                <Show when={beat >= 1}>
                  <div className={clsx('rounded-[1.125rem] border-2', beat >= 3 ? 'ecom-accent-border' : 'border-transparent')}>
                    <Row lead={<Tile kind="headphones" />} title="#1043 · Ananya Iyer" sub={`${t('apps.demos.packingSlips.items')}: 1`} right={<Chip tone="warn">{t('apps.demos.packingSlips.packing')}</Chip>} />
                  </div>
                </Show>
                <Show when={beat >= 2}>
                  <Row lead={<Tile kind="mugSet" />} title="#1042 · Rahul Menon" sub={`${t('apps.demos.packingSlips.items')}: 2`} right={<Chip tone="ok">{t('apps.words.shipped')}</Chip>} />
                </Show>
              </div>
            </>
          )}

          {step === 'generate' && (
            <div className="mx-auto max-w-sm">
              <Head title={t('apps.demos.packingSlips.gstTitle')} />
              <p className="mb-3 text-sm text-foreground-secondary">{t('apps.demos.packingSlips.gstCopy')}</p>
              <div className="space-y-2">
                {parts.map((part, i) => (
                  <Show key={part} when={beat > i} x={-20} y={0}><Row lead={<Tick on={beat > i} />} title={part} /></Show>
                ))}
              </div>
              <div className="mt-3 flex flex-col items-center gap-2">
                <Press icon={FileText} label={t('apps.words.generate')} done={beat >= 5} doneLabel={t('apps.demos.packingSlips.slipReady')} />
                <Show when={beat >= 6}><Chip tone="ok">PS-1043.pdf</Chip></Show>
              </div>
            </div>
          )}

          {step === 'print' && (
            <div className="relative">
              <Printout lines={slip} shown={beat} />
              <Stamp when={beat > slip.length} tilt={-14} className="absolute bottom-10 right-2 sm:right-24">
                <span className="grid h-16 w-16 place-items-center rounded-full border-2 border-dashed ecom-accent-border org-burgundy-text"><SealIcon className="h-7 w-7" /></span>
              </Stamp>
            </div>
          )}
        </>
      )}
    </Film>
  )
}
