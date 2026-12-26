'use client'

import { type ReactNode } from 'react'
import clsx from 'clsx'
import { useLocale, useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import {
  Boxes,
  ClipboardList,
  PackageCheck,
  Wallet,
  ReceiptText,
  LineChart,
  RotateCcw,
  FileSpreadsheet,
  Handshake,
} from 'lucide-react'
import { useDemo, type World } from './store'
import {
  STOCK_ROWS,
  SUPPLIER,
  PURCHASE_ORDER,
  SETTLEMENT,
  INVOICE,
  RECEIVABLES,
  RETURN_REQUEST,
  QUOTE,
  RFQ,
  demoDate,
} from './data'
import Ltr from '@/components/ui/Ltr'

const PANEL = 'bg-surface-elevated rounded-xl border border-border-default'
const BTN =
  'inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-control md:min-h-0 rounded-xl text-sm font-semibold text-white ecom-accent-bg disabled:opacity-40 disabled:cursor-not-allowed'
export const rupees = (n: number) => '₹' + formatNumber(Math.round(n))

const STOCK_KEY: Record<string, string> = {
  'In Stock': 'inStock',
  'Low Stock': 'lowStock',
  'Out of Stock': 'outOfStock',
}
const STOCK_TONE: Record<string, string> = {
  'In Stock': 'org-sage org-sage-text',
  'Low Stock': 'org-rose org-burgundy-text',
  'Out of Stock': 'bg-[var(--org-rose-deep)] text-[var(--org-burgundy-deep)]',
}
const AGE_TONE: Record<string, string> = {
  paid: 'org-sage org-sage-text',
  partial: 'org-rose org-burgundy-text',
  overdue: 'bg-[var(--org-rose-deep)] text-[var(--org-burgundy-deep)]',
}
const STAGE_TONE: Record<string, string> = {
  pending_approval: 'org-rose org-burgundy-text',
  approved: 'org-sand org-burgundy-text',
  received: 'org-sand org-burgundy-text',
  completed: 'org-sage org-sage-text',
  negotiating: 'org-rose org-burgundy-text',
  offer_accepted: 'org-sand org-burgundy-text',
  converted: 'org-sage org-sage-text',
  draft: 'org-rose org-burgundy-text',
  final: 'org-sage org-sage-text',
  sent: 'org-sand org-burgundy-text',
}

function Chip({ label, tone }: { label: string; tone: string }) {
  return <span className={clsx('px-2 py-0.5 text-xs font-semibold rounded-full', tone)}>{label}</span>
}
function Head({ icon, title, right }: { icon: ReactNode; title: string; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 shrink-0">
      <div className="flex items-center gap-2 min-w-0">
        <span className="ecom-accent-text shrink-0">{icon}</span>
        <p className="text-sm font-semibold text-foreground min-w-0 break-words">{title}</p>
      </div>
      {right ? <div className="flex shrink-0">{right}</div> : null}
    </div>
  )
}
export function Kv({
  label,
  value,
  strong,
  className,
}: {
  label: string
  value: ReactNode
  strong?: boolean
  className?: string
}) {
  return (
    <div className={clsx('bg-surface-secondary rounded-xl border border-border-default p-3 min-w-0', className)}>
      <p className="text-xs text-foreground-muted">{label}</p>
      <p
        className={clsx('text-sm text-foreground mt-0.5 break-words', strong ? 'font-bold tracking-wide' : 'font-medium')}
      >
        {value}
      </p>
    </div>
  )
}
function Note() {
  const t = useTranslations('controller.ecom')
  return <p className="text-[11px] text-foreground-muted mt-3 shrink-0">{t('demo.note')}</p>
}

export type Col = {
  head: string
  align?: 'left' | 'center' | 'right'
  cell: (row: Record<string, unknown>) => ReactNode
}
const AL: Record<string, string> = { left: 'text-start', center: 'text-center', right: 'text-end' }
export function DataTable({
  cols,
  rows,
  keyOf,
  phone,
}: {
  cols: Col[]
  rows: Record<string, unknown>[]
  keyOf: (r: Record<string, unknown>) => string
  phone?: { title?: number; aside?: number }
}) {
  const ti = phone?.title ?? 0
  const ai = phone?.aside
  const meta = cols.filter((_, i) => i !== ti && i !== ai)
  return (
    <div className="flex-1 min-h-0 overflow-hidden">
      <ul className="sm:hidden border-t border-border-default divide-y divide-border-default">
        {rows.map(r => (
          <li key={keyOf(r)} className="py-1.5 min-w-0">
            <div className="flex items-start justify-between gap-2 text-sm">
              <div className="min-w-0 break-words">{cols[ti].cell(r)}</div>
              {ai !== undefined ? <div className="flex shrink-0">{cols[ai].cell(r)}</div> : null}
            </div>
            {meta.length ? (
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                {meta.map(c => (
                  <span key={c.head} className="inline-flex items-center gap-1 text-foreground-muted">
                    {c.head}
                    {c.cell(r)}
                  </span>
                ))}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <table className="hidden sm:table w-full text-sm">
        <thead>
          <tr className="text-xs text-foreground-secondary uppercase tracking-wider border-b border-border-default">
            {cols.map(c => (
              <th key={c.head} className={clsx('font-semibold py-1.5', AL[c.align ?? 'left'])}>
                {c.head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border-default">
          {rows.map(r => (
            <tr key={keyOf(r)}>
              {cols.map(c => (
                <td key={c.head} className={clsx('py-2', AL[c.align ?? 'left'])}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
function Steps({ steps, idx }: { steps: string[]; idx: number }) {
  const t = useTranslations('controller.ecom')
  return (
    <ol className="space-y-1.5">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2 text-sm">
          <span
            className={clsx(
              'w-2 h-2 rounded-full',
              i <= idx ? 'ecom-accent-bg' : 'bg-surface-secondary border border-border-default'
            )}
          />
          <span className={i <= idx ? 'text-foreground font-medium' : 'text-foreground-muted'}>
            {/* i18n-keys: controller.ecom.demo.state.* */}
            {t(`demo.state.${s}`)}
          </span>
        </li>
      ))}
    </ol>
  )
}

export function InventoryView() {
  const t = useTranslations('controller.ecom')
  const value = STOCK_ROWS.reduce((s, r) => s + r.onHand, 0)
  const low = STOCK_ROWS.filter(r => r.status !== 'In Stock').length
  return (
    <div className={clsx(PANEL, 'h-full min-h-0 p-3 sm:p-4 flex flex-col')}>
      <Head
        icon={<Boxes className="w-4 h-4" />}
        title={t('demo.tabs.inventory')}
        right={<Chip label={t('demo.inventory.needAttention', { count: low })} tone="org-rose org-burgundy-text" />}
      />
      <div className="mt-3 flex-1 min-h-0 overflow-hidden flex flex-col">
        <DataTable
          keyOf={r => r.id as string}
          phone={{ title: 1, aside: 4 }}
          rows={STOCK_ROWS as unknown as Record<string, unknown>[]}
          cols={[
            {
              head: 'SKU',
              cell: r => <span className="font-mono text-xs text-foreground-secondary">{r.sku as string}</span>,
            },
            { head: t('demo.cols.product'), cell: r => <span className="text-foreground">{r.name as string}</span> },
            {
              head: t('demo.cols.onHand'),
              align: 'center',
              cell: r => <span className="text-foreground tabular-nums">{r.onHand as number}</span>,
            },
            {
              head: t('demo.cols.reorder'),
              align: 'center',
              cell: r => <span className="text-foreground-muted tabular-nums">{r.threshold as number}</span>,
            },
            {
              head: t('demo.cols.status'),
              align: 'right',
              // i18n-keys: controller.ecom.demo.stock.*
              cell: r => <Chip label={t(`demo.stock.${STOCK_KEY[r.status as string]}`)} tone={STOCK_TONE[r.status as string]} />,
            },
          ]}
        />
      </div>
      <div className="mt-2 flex justify-between text-sm font-semibold text-foreground border-t border-border-default pt-2 shrink-0">
        <span>{t('demo.inventory.unitsOnHand')}</span>
        <span className="tabular-nums">{formatNumber(value)}</span>
      </div>
    </div>
  )
}

export function PoView() {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const { world, actions } = useDemo()
  const raised = world.poRaised
  const po = PURCHASE_ORDER
  const total = po.lines.reduce((s, l) => s + l.ordered * l.rate, 0)
  return (
    <div className={clsx(PANEL, 'h-full min-h-0 p-3 sm:p-4 flex flex-col')}>
      <Head
        icon={<ClipboardList className="w-4 h-4" />}
        title={t('demo.po.title', { number: po.poNumber })}
        right={<Chip label={raised ? t('demo.state.sent') : t('demo.state.draft')} tone={raised ? STAGE_TONE.sent : STAGE_TONE.draft} />}
      />
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3 mt-3 shrink-0">
        <Kv label={t('demo.po.supplier')} value={SUPPLIER.name} strong />
        <Kv label="GSTIN" value={SUPPLIER.gstin} className="col-span-2 order-last sm:col-span-1 sm:order-none" />
        <Kv label={t('demo.po.terms')} value={t('demo.po.termsDays', { count: SUPPLIER.terms })} />
      </div>
      <div className="mt-3 flex-1 min-h-0 overflow-hidden flex flex-col">
        <DataTable
          keyOf={r => r.name as string}
          phone={{ aside: 3 }}
          rows={po.lines as unknown as Record<string, unknown>[]}
          cols={[
            { head: t('demo.cols.item'), cell: r => <span className="text-foreground">{r.name as string}</span> },
            {
              head: t('demo.cols.qty'),
              align: 'center',
              cell: r => <span className="text-foreground-secondary tabular-nums">{r.ordered as number}</span>,
            },
            {
              head: t('demo.cols.rate'),
              align: 'right',
              cell: r => <span className="text-foreground-secondary tabular-nums">{rupees(r.rate as number)}</span>,
            },
            {
              head: t('demo.cols.amount'),
              align: 'right',
              cell: r => (
                <span className="text-foreground tabular-nums">
                  {rupees((r.ordered as number) * (r.rate as number))}
                </span>
              ),
            },
          ]}
        />
      </div>
      <div className="mt-2 flex justify-between text-sm font-semibold text-foreground border-t border-border-default pt-2 shrink-0">
        <span>{t('demo.po.expected', { date: demoDate(po.expected, locale) })}</span>
        <span className="tabular-nums">{rupees(total)}</span>
      </div>
      {!raised ? (
        <button className={clsx(BTN, 'self-stretch sm:self-start mt-3 shrink-0')} onClick={actions.raisePo}>
          <ClipboardList className="w-4 h-4" /> {t('demo.po.raise')}
        </button>
      ) : (
        <Note />
      )}
    </div>
  )
}

export function GrnView() {
  const t = useTranslations('controller.ecom')
  const { world, actions } = useDemo()
  const received = world.goodsReceived
  const po = PURCHASE_ORDER
  return (
    <div className={clsx(PANEL, 'h-full min-h-0 p-3 sm:p-4 flex flex-col')}>
      <Head
        icon={<PackageCheck className="w-4 h-4" />}
        title={t('demo.grn.title', { number: po.poNumber })}
        right={<Chip label={received ? t('demo.state.received') : t('demo.state.sent')} tone={received ? STAGE_TONE.completed : STAGE_TONE.sent} />}
      />
      <p className="text-xs text-foreground-muted mt-1 shrink-0">{t('demo.grn.from', { supplier: SUPPLIER.name })}</p>
      <div className="mt-3 flex-1 min-h-0 overflow-hidden flex flex-col">
        <DataTable
          keyOf={r => r.name as string}
          rows={po.lines as unknown as Record<string, unknown>[]}
          cols={[
            { head: t('demo.cols.item'), cell: r => <span className="text-foreground">{r.name as string}</span> },
            {
              head: t('demo.cols.ordered'),
              align: 'center',
              cell: r => <span className="text-foreground-secondary tabular-nums">{r.ordered as number}</span>,
            },
            {
              head: t('demo.cols.received'),
              align: 'center',
              cell: r => (
                <span className="tabular-nums font-semibold text-foreground">
                  {received ? (r.ordered as number) : 0}
                </span>
              ),
            },
          ]}
        />
      </div>
      {received ? (
        <p className="text-sm org-sage-text font-medium mt-2 shrink-0">{t('demo.grn.restored')}</p>
      ) : (
        <button className={clsx(BTN, 'self-stretch sm:self-start mt-3 shrink-0')} onClick={actions.receiveGoods}>
          <PackageCheck className="w-4 h-4" /> {t('demo.grn.receive')}
        </button>
      )}
    </div>
  )
}

export function SettlementView() {
  const t = useTranslations('controller.ecom')
  const { world, actions } = useDemo()
  const s = SETTLEMENT
  const settled = world.settled
  const rows = [
    { label: t('demo.settlement.grossCaptured'), value: s.gross, tone: 'text-foreground' },
    { label: t('demo.settlement.commission'), value: -s.commission, tone: 'text-foreground-secondary' },
    { label: t('demo.settlement.gatewayFee', { gateway: s.gateway }), value: -s.gatewayFee, tone: 'text-foreground-secondary' },
  ]
  return (
    <div className={clsx(PANEL, 'h-full min-h-0 p-3 sm:p-4 flex flex-col')}>
      <Head
        icon={<Wallet className="w-4 h-4" />}
        title={t('demo.tabs.settlement')}
        right={
          <Chip
            label={settled ? t('demo.state.settled') : t('demo.state.captured')}
            tone={settled ? STAGE_TONE.completed : STAGE_TONE.sent}
          />
        }
      />
      <div className="grid grid-cols-2 gap-3 mt-3 shrink-0">
        <Kv label={t('demo.settlement.gateway')} value={s.gateway} strong />
        <Kv label={t('demo.settlement.mode')} value={s.isCod ? 'COD' : t('demo.settlement.prepaid')} />
      </div>
      <div className="mt-3 flex-1 min-h-0 overflow-hidden space-y-1.5 text-sm">
        {rows.map(r => (
          <div key={r.label} className="flex justify-between gap-3">
            <span className="text-foreground-secondary">{r.label}</span>
            <span className={clsx('tabular-nums', r.tone)}>{rupees(r.value)}</span>
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-sm font-bold text-foreground border-t border-border-default pt-2 shrink-0">
        <span>{t('demo.settlement.yourShare')}</span>
        <span className="tabular-nums">{rupees(s.tenantShare)}</span>
      </div>
      {!settled ? (
        <button className={clsx(BTN, 'self-stretch sm:self-start mt-3 shrink-0')} onClick={actions.settle}>
          <Wallet className="w-4 h-4" /> {t('demo.settlement.settle')}
        </button>
      ) : (
        <p className="text-sm org-sage-text font-medium mt-3 shrink-0">{t('demo.settlement.settledToBank')}</p>
      )}
    </div>
  )
}

export function GstInvoiceView() {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const { world, actions } = useDemo()
  const inv = INVOICE
  if (!world.invoiceReady) {
    return (
      <div className={clsx(PANEL, 'h-full p-6 flex flex-col items-center justify-center text-center gap-3')}>
        <ReceiptText className="w-8 h-8 ecom-accent-text" />
        <p className="text-sm text-foreground-secondary max-w-xs">
          {t('demo.gst.prompt', { number: inv.number })}
        </p>
        <button className={BTN} onClick={actions.generateInvoice}>
          <ReceiptText className="w-4 h-4" /> {t('demo.gst.generate')}
        </button>
      </div>
    )
  }
  const rows = [
    { label: t('demo.gst.taxableValue'), value: inv.taxable },
    { label: 'CGST (9%)', value: inv.cgst },
    { label: 'SGST (9%)', value: inv.sgst },
  ]
  return (
    <div className={clsx(PANEL, 'h-full min-h-0 p-3 sm:p-4 flex flex-col')}>
      <div className="flex items-start justify-between gap-3 shrink-0">
        <div>
          <p className="text-xs text-foreground-muted uppercase tracking-wider">{t('demo.gst.taxInvoice')}</p>
          <p className="text-sm font-semibold text-foreground mt-0.5"><Ltr>{inv.number}</Ltr></p>
        </div>
        <ReceiptText className="w-5 h-5 ecom-accent-text" />
      </div>
      <div className="grid grid-cols-2 gap-3 mt-3 text-xs shrink-0">
        <div>
          <p className="text-foreground-muted">{t('demo.gst.buyer')}</p>
          <p className="text-foreground font-medium mt-0.5">{inv.buyer}</p>
          <p className="text-foreground-muted">GSTIN {inv.buyerGstin}</p>
        </div>
        <div>
          <p className="text-foreground-muted">{t('demo.gst.hsnDate')}</p>
          <p className="text-foreground font-medium mt-0.5">{inv.hsn}</p>
          <p className="text-foreground-muted">{demoDate(inv.date, locale)}</p>
        </div>
      </div>
      <div className="mt-3 flex-1 min-h-0 overflow-hidden space-y-1.5 text-sm">
        {rows.map(r => (
          <div key={r.label} className="flex justify-between">
            <span className="text-foreground-secondary">{r.label}</span>
            <span className="tabular-nums text-foreground">{rupees(r.value)}</span>
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-sm font-bold text-foreground border-t border-border-default pt-2 shrink-0">
        <span>{t('demo.gst.total')}</span>
        <span className="tabular-nums">{rupees(inv.total)}</span>
      </div>
    </div>
  )
}

export function ReportsView() {
  const t = useTranslations('controller.ecom')
  const b2b = RECEIVABLES.filter(r => r.customer !== INVOICE.buyer)
  const b2bTotal = b2b.reduce((s, r) => s + r.amount, 0)
  const b2cTotal = RECEIVABLES.filter(r => r.customer === INVOICE.buyer).reduce((s, r) => s + r.amount, 0)
  return (
    <div className={clsx(PANEL, 'h-full min-h-0 p-3 sm:p-4 flex flex-col')}>
      <Head icon={<LineChart className="w-4 h-4" />} title={t('demo.reports.title')} />
      <div className="mt-3 flex-1 min-h-0 overflow-hidden flex flex-col">
        <DataTable
          keyOf={r => r.id as string}
          phone={{ title: 1, aside: 3 }}
          rows={RECEIVABLES as unknown as Record<string, unknown>[]}
          cols={[
            {
              head: t('demo.cols.invoice'),
              cell: r => <span className="font-mono text-xs text-foreground-secondary">{r.invoice as string}</span>,
            },
            { head: t('demo.cols.customer'), cell: r => <span className="text-foreground">{r.customer as string}</span> },
            {
              head: t('demo.cols.amount'),
              align: 'right',
              cell: r => <span className="text-foreground tabular-nums">{rupees(r.amount as number)}</span>,
            },
            {
              head: t('demo.cols.ageing'),
              align: 'right',
              // i18n-keys: controller.ecom.demo.ageing.*
              cell: r => <Chip label={t(`demo.ageing.${r.badge as string}`)} tone={AGE_TONE[r.badge as string] ?? AGE_TONE.partial} />,
            },
          ]}
        />
      </div>
      <div className="grid grid-cols-2 gap-3 mt-2 shrink-0">
        <Kv label="GSTR-1 B2B" value={rupees(b2bTotal)} strong />
        <Kv label="GSTR-1 B2C" value={rupees(b2cTotal)} strong />
      </div>
    </div>
  )
}

export function ReturnView() {
  const t = useTranslations('controller.ecom')
  const { world, actions } = useDemo()
  const rr = RETURN_REQUEST
  const stage = world.returnStage
  const done = stage === 'completed'
  const steps: World['returnStage'][] = ['pending_approval', 'approved', 'received', 'completed']
  const idx = steps.indexOf(stage)
  return (
    <div className={clsx(PANEL, 'h-full min-h-0 p-3 sm:p-4 flex flex-col')}>
      <Head
        icon={<RotateCcw className="w-4 h-4" />}
        title={t('demo.returns.title', { number: rr.order })}
        right={<Chip label={t(`demo.state.${stage}`)} tone={STAGE_TONE[stage]} />}
      />
      <div className="grid grid-cols-2 gap-3 mt-3 shrink-0">
        <Kv label={t('demo.cols.customer')} value={rr.customer} strong />
        {/* i18n-keys: controller.ecom.demo.returnType.* */}
        <Kv label={t('demo.cols.type')} value={t(`demo.returnType.${rr.type}`)} />
        <Kv label={t('demo.cols.item')} value={rr.item} />
        <Kv label={t('demo.returns.refund')} value={rupees(rr.amount)} />
      </div>
      <div className="mt-3 flex-1 min-h-0 overflow-hidden">
        {/* i18n-keys: controller.ecom.demo.returns.reason.* */}
        <p className="text-xs text-foreground-muted mb-2">{t(`demo.returns.reason.${rr.reason}`)}</p>
        <Steps steps={steps} idx={idx} />
      </div>
      {!done ? (
        <button className={clsx(BTN, 'self-stretch sm:self-start mt-3 shrink-0')} onClick={actions.advanceReturn}>
          <RotateCcw className="w-4 h-4" /> {t('demo.returns.advance')}
        </button>
      ) : (
        <p className="text-sm org-sage-text font-medium mt-3 shrink-0">{t('demo.returns.completed')}</p>
      )}
    </div>
  )
}

export function QuoteView() {
  const t = useTranslations('controller.ecom')
  const { world, actions } = useDemo()
  const q = QUOTE
  const final = world.quoteFinalized
  const net = q.lines.reduce((s, l) => s + l.qty * l.rate * (1 - l.discount / 100), 0)
  const gst = net * (q.gstRate / 100)
  return (
    <div className={clsx(PANEL, 'h-full min-h-0 p-3 sm:p-4 flex flex-col')}>
      <Head
        icon={<FileSpreadsheet className="w-4 h-4" />}
        title={t('demo.quote.title', { number: q.number })}
        right={<Chip label={final ? t('demo.state.final') : t('demo.state.draft')} tone={final ? STAGE_TONE.final : STAGE_TONE.draft} />}
      />
      <p className="text-xs text-foreground-muted mt-1 shrink-0 break-words">
        {q.buyer} · GSTIN {q.buyerGstin}
      </p>
      <div className="mt-3 flex-1 min-h-0 overflow-hidden flex flex-col">
        <DataTable
          keyOf={r => r.desc as string}
          rows={q.lines as unknown as Record<string, unknown>[]}
          cols={[
            { head: t('demo.cols.item'), cell: r => <span className="text-foreground">{r.desc as string}</span> },
            {
              head: 'HSN',
              cell: r => <span className="font-mono text-xs text-foreground-secondary">{r.hsn as string}</span>,
            },
            {
              head: t('demo.cols.qty'),
              align: 'center',
              cell: r => <span className="text-foreground-secondary tabular-nums">{r.qty as number}</span>,
            },
            {
              head: t('demo.cols.rate'),
              align: 'right',
              cell: r => <span className="text-foreground-secondary tabular-nums">{rupees(r.rate as number)}</span>,
            },
            {
              head: t('demo.cols.disc'),
              align: 'right',
              cell: r => <span className="text-foreground-secondary tabular-nums">{r.discount as number}%</span>,
            },
          ]}
        />
      </div>
      <div className="mt-2 space-y-1 text-sm shrink-0">
        <div className="flex justify-between text-foreground-secondary">
          <span>{t('demo.quote.net')}</span>
          <span className="tabular-nums">{rupees(net)}</span>
        </div>
        <div className="flex justify-between text-foreground-secondary">
          <span>GST ({q.gstRate}%)</span>
          <span className="tabular-nums">{rupees(gst)}</span>
        </div>
        <div className="flex justify-between font-bold text-foreground border-t border-border-default pt-1.5">
          <span>{t('demo.store.total')}</span>
          <span className="tabular-nums">{rupees(net + gst)}</span>
        </div>
      </div>
      {!final ? (
        <button className={clsx(BTN, 'self-stretch sm:self-start mt-3 shrink-0')} onClick={actions.finalizeQuote}>
          <FileSpreadsheet className="w-4 h-4" /> {t('demo.quote.finalize')}
        </button>
      ) : (
        <Note />
      )}
    </div>
  )
}

export function RfqView() {
  const t = useTranslations('controller.ecom')
  const { world, actions } = useDemo()
  const r = RFQ
  const stage = world.rfqStage
  const done = stage === 'converted'
  const steps: World['rfqStage'][] = ['negotiating', 'offer_accepted', 'converted']
  const idx = steps.indexOf(stage)
  return (
    <div className={clsx(PANEL, 'h-full min-h-0 p-3 sm:p-4 flex flex-col')}>
      <Head
        icon={<Handshake className="w-4 h-4" />}
        title={`RFQ ${r.number}`}
        right={<Chip label={t(`demo.state.${stage}`)} tone={STAGE_TONE[stage]} />}
      />
      <p className="text-xs text-foreground-muted mt-1 shrink-0 break-words">
        {r.company} · GSTIN {r.gstin}
      </p>
      <div className="mt-3 flex-1 min-h-0 overflow-hidden flex flex-col">
        <DataTable
          keyOf={row => row.line as string}
          rows={r.offers as unknown as Record<string, unknown>[]}
          cols={[
            { head: t('demo.cols.item'), cell: o => <span className="text-foreground">{o.line as string}</span> },
            {
              head: t('demo.cols.qty'),
              align: 'center',
              cell: o => <span className="text-foreground-secondary tabular-nums">{o.qty as number}</span>,
            },
            {
              head: t('demo.cols.requested'),
              align: 'right',
              cell: o => (
                <span className="text-foreground-secondary tabular-nums">{rupees(o.requested as number)}</span>
              ),
            },
            {
              head: t('demo.cols.offered'),
              align: 'right',
              cell: o => <span className="text-foreground tabular-nums">{rupees(o.offered as number)}</span>,
            },
          ]}
        />
        <div className="mt-3">
          <Steps steps={steps} idx={idx} />
        </div>
      </div>
      {!done ? (
        <button className={clsx(BTN, 'self-stretch sm:self-start mt-3 shrink-0')} onClick={actions.advanceRfq}>
          <Handshake className="w-4 h-4" /> {t('demo.rfq.advance')}
        </button>
      ) : (
        <p className="text-sm org-sage-text font-medium mt-3 shrink-0">{t('demo.rfq.converted')}</p>
      )}
    </div>
  )
}
