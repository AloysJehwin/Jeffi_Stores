'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'
import { useLocale, useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import {
  Activity,
  BadgePercent,
  Boxes,
  ClipboardList,
  CreditCard,
  FileText,
  FileSpreadsheet,
  Handshake,
  LayoutDashboard,
  LineChart,
  Megaphone,
  Package,
  PackageCheck,
  Printer,
  ReceiptText,
  RotateCcw,
  ShoppingBag,
  Tag,
  Truck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react'
import { useDemo, type World, type Order, type ActivityRow } from './store'
import { CAMPAIGN, COUPON, CUSTOMERS, DASHBOARD_BARS, STOCK_ROWS, INVOICE, demoDate } from './data'
import { STATUS_CLASSES, ACCENT } from './theme'
import ShipmentMap from './ShipmentMap'
import {
  InventoryView,
  PoView,
  GrnView,
  SettlementView,
  GstInvoiceView,
  ReportsView,
  ReturnView,
  QuoteView,
  RfqView,
  DataTable,
  Kv,
  rupees,
} from './AdminViews'

const PANEL = 'bg-surface-elevated rounded-xl border border-border-default'
const BTN =
  'inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-11 sm:min-h-0 rounded-xl text-sm font-semibold text-white ecom-accent-bg disabled:opacity-40 disabled:cursor-not-allowed'
const statusPill = (s: string) => STATUS_CLASSES[s] ?? 'org-rose org-burgundy-text'
const resolveOrder = (world: World): Order | null => world.order ?? world.orders[0] ?? null

const HEALTH: Record<string, { tier: string; tone: string }> = {
  VIP: { tier: 'healthy', tone: 'org-sage org-sage-text' },
  Loyal: { tier: 'healthy', tone: 'org-sage org-sage-text' },
  Repeat: { tier: 'at_risk', tone: 'org-rose org-burgundy-text' },
  New: { tier: 'at_risk', tone: 'org-rose org-burgundy-text' },
}
const SHIP_STAGE: Record<string, string> = {
  pending: 'created',
  processing: 'picked_up',
  shipped: 'in_transit',
  delivered: 'delivered',
}

function Pill({ status }: { status: string }) {
  const t = useTranslations('controller.ecom')
  return (
    <span className={clsx('px-2 py-0.5 text-xs font-semibold rounded-full shrink-0', statusPill(status))}>
      {/* i18n-keys: controller.ecom.demo.orderStatus.* */}
      {t(`demo.orderStatus.${status}`)}
    </span>
  )
}
function Stat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div>
      <p className="text-lg font-bold text-foreground tabular-nums">{value}</p>
      <p className="text-xs text-foreground-muted">{label}</p>
    </div>
  )
}
function Empty({ message }: { message: string }) {
  return (
    <div className={clsx(PANEL, 'h-full p-4 flex items-center justify-center')}>
      <p className="text-sm text-foreground-muted text-center max-w-xs">{message}</p>
    </div>
  )
}
function View({ id, reducedMotion, children }: { id: string; reducedMotion: boolean; children: ReactNode }) {
  if (reducedMotion) return <div className="h-full min-h-0">{children}</div>
  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={id}
        className="h-full min-h-0"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -8 }}
        transition={{ duration: 0.3 }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  )
}
function CountUp({ value, prefix = '', animate }: { value: number; prefix?: string; animate: boolean }) {
  const [shown, setShown] = useState(animate ? 0 : value)
  const raf = useRef<number | null>(null)
  useEffect(() => {
    if (!animate) return setShown(value)
    const start = performance.now()
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / 900)
      setShown(Math.round(value * (1 - Math.pow(1 - p, 3))))
      if (p < 1) raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current)
    }
  }, [value, animate])
  return <span>{prefix + formatNumber(shown)}</span>
}
function activityIcon(kind: ActivityRow['kind']) {
  const cls = 'w-4 h-4'
  if (kind === 'payment') return <CreditCard className={cls} />
  if (kind === 'shipment') return <Truck className={cls} />
  if (kind === 'customer') return <UserPlus className={cls} />
  return <ShoppingBag className={cls} />
}

function DashboardView({ reducedMotion }: { reducedMotion: boolean }) {
  const t = useTranslations('controller.ecom')
  const { world } = useDemo()
  const ago = (minutes: number) =>
    minutes === 0
      ? t('demo.time.justNow')
      : minutes < 60
        ? t('demo.time.minutesAgo', { count: minutes })
        : t('demo.time.hoursAgo', { count: Math.floor(minutes / 60) })
  const m = world.metrics
  const aov = Math.round(m.revenue / Math.max(1, m.orderCount))
  const lowStock = STOCK_ROWS.filter(r => r.status !== 'In Stock').length
  const cards = [
    { label: t('demo.dashboard.revenue'), node: <CountUp value={m.revenue} prefix="₹" animate={!reducedMotion} /> },
    { label: t('demo.dashboard.orders'), node: <CountUp value={m.orderCount} animate={!reducedMotion} /> },
    { label: t('demo.dashboard.aov'), node: <CountUp value={aov} prefix="₹" animate={!reducedMotion} /> },
    { label: t('demo.dashboard.customers'), node: <CountUp value={CUSTOMERS.length * 261} animate={!reducedMotion} /> },
    { label: t('demo.dashboard.grossMargin'), node: '38%' },
  ]
  const attention = [
    { label: t('demo.dashboard.pendingOver24h', { count: 1 }), tone: 'org-rose org-burgundy-text' },
    { label: t('demo.dashboard.lowStock', { count: lowStock }), tone: 'bg-[var(--org-rose-deep)] text-[var(--org-burgundy-deep)]' },
    { label: t('demo.dashboard.openReturn', { count: 1 }), tone: 'org-sand org-burgundy-text' },
  ]
  return (
    <div className="h-full min-h-0 flex flex-col gap-2 sm:gap-3">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 shrink-0">
        {cards.map(c => (
          <div
            key={c.label}
            className="bg-surface-secondary rounded-xl border border-border-default p-2 sm:p-2.5 min-w-0 last:col-span-2 sm:last:col-span-1"
          >
            <p className="text-[11px] text-foreground-secondary">{c.label}</p>
            <p className="text-sm sm:text-base font-bold text-foreground mt-0.5 sm:mt-1 tabular-nums">{c.node}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 shrink-0">
        {attention.map(a => (
          <span key={a.label} className={clsx('px-2 py-1 text-[11px] sm:px-2.5 sm:text-xs font-semibold rounded-full', a.tone)}>
            {a.label}
          </span>
        ))}
      </div>
      <div className={clsx(PANEL, 'p-3 sm:p-4 shrink-0')}>
        <p className="text-sm font-semibold text-foreground mb-2 sm:mb-3">{t('demo.dashboard.revenueTrend')}</p>
        <div className="flex items-end gap-1 h-10 sm:h-16">
          {DASHBOARD_BARS.map((h, i) => (
            <motion.div
              key={i}
              className="flex-1 rounded-t ecom-accent-bg"
              style={{ opacity: 0.65, height: reducedMotion ? `${h}%` : undefined }}
              initial={reducedMotion ? false : { height: 0 }}
              animate={reducedMotion ? undefined : { height: `${h}%` }}
              transition={{ duration: 0.5, delay: i * 0.02 }}
            />
          ))}
        </div>
      </div>
      <div className={clsx(PANEL, 'p-3 sm:p-4 flex-1 min-h-0 overflow-hidden')}>
        <div className="flex items-center gap-2 mb-2 sm:mb-3">
          <Activity className="w-4 h-4 ecom-accent-text" />
          <p className="text-sm font-semibold text-foreground">{t('demo.dashboard.liveActivity')}</p>
        </div>
        <ul className="space-y-1.5 sm:space-y-2">
          {world.activity.slice(0, 4).map(row => (
            <li key={row.id} className="flex items-start gap-2.5">
              <span className="mt-0.5 ecom-accent-text shrink-0">{activityIcon(row.kind)}</span>
              <span className="min-w-0 break-words text-xs sm:text-sm text-foreground leading-snug sm:leading-snug">
                {/* i18n-keys: controller.ecom.demo.activity.* */}
                {t(`demo.activity.${row.message}`, row.values)}
                <span className="text-foreground-muted text-xs ml-1">· {ago(row.minutesAgo)}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function OrderView() {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const { world, actions } = useDemo()
  const order = resolveOrder(world)
  if (!order) return <Empty message={t('demo.order.noLive')} />
  const canConfirm = order.status === 'pending'
  return (
    <div className={clsx(PANEL, 'h-full min-h-0 p-3 sm:p-4 flex flex-col')}>
      <div className="flex items-start justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{t('demo.order.title', { number: order.number })}</p>
          <p className="text-xs text-foreground-muted mt-0.5 break-words">
            {order.customer} · {demoDate(order.placedAt, locale)} · Razorpay
          </p>
        </div>
        <Pill status={order.status} />
      </div>
      <div className="mt-3 flex-1 min-h-0 overflow-hidden divide-y divide-border-default border-y border-border-default">
        {order.items.map(it => (
          <div key={it.productId} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="text-foreground min-w-0">
              {it.name} <span className="text-foreground-muted">x{it.qty}</span>
            </span>
            <span className="text-foreground tabular-nums shrink-0">{rupees(it.price * it.qty)}</span>
          </div>
        ))}
      </div>
      <div className="flex justify-between py-2 text-sm font-semibold text-foreground shrink-0">
        <span>{t('demo.store.orderTotal')}</span>
        <span className="tabular-nums">{rupees(order.total)}</span>
      </div>
      <button
        className={clsx(BTN, 'self-stretch sm:self-start shrink-0')}
        disabled={!canConfirm}
        onClick={actions.markProcessing}
      >
        <Package className="w-4 h-4" /> {t('demo.order.markProcessing')}
      </button>
      <p className="text-[11px] text-foreground-muted mt-3 shrink-0">{t('demo.order.demoNote')}</p>
    </div>
  )
}

function ShipmentView({ reducedMotion }: { reducedMotion: boolean }) {
  const t = useTranslations('controller.ecom')
  const { world, actions } = useDemo()
  const order = resolveOrder(world)
  if (!order) return <Empty message={t('demo.shipment.none')} />
  const stage = SHIP_STAGE[order.status] ?? 'created'
  const notShipped = order.status === 'pending' || order.status === 'processing'
  return (
    <div className={clsx(PANEL, 'h-full min-h-0 p-3 sm:p-4 flex flex-col')}>
      <div className="flex items-start justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{t('demo.shipment.title', { number: order.number })}</p>
          <p className="text-xs text-foreground-muted mt-0.5">{order.customer}</p>
        </div>
        <Pill status={order.status} />
      </div>
      {notShipped ? (
        <button
          className={clsx(BTN, 'self-stretch sm:self-start mt-3 shrink-0')}
          disabled={order.status !== 'processing'}
          onClick={actions.ship}
        >
          <Truck className="w-4 h-4" /> {t('demo.shipment.create')}
        </button>
      ) : null}
      <div className="mt-3 flex-1 min-h-0 overflow-hidden">
        <ShipmentMap stage={stage} timeline={order.timeline} awb={order.awb} reduced={reducedMotion} />
      </div>
    </div>
  )
}

function DocsView() {
  const t = useTranslations('controller.ecom')
  const { world, actions } = useDemo()
  const order = resolveOrder(world)
  if (!order) return <Empty message={t('demo.docs.none')} />
  return (
    <div className="h-full min-h-0 grid grid-rows-[1fr_auto] gap-3">
      <div className={clsx(PANEL, 'min-h-0 p-3 sm:p-4 flex flex-col overflow-hidden')}>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 shrink-0">
          <p className="text-sm font-semibold text-foreground">{t('demo.docs.packingSlip')}</p>
          <span className="text-xs text-foreground-muted">
            GSTIN {INVOICE.buyerGstin === '-' ? '29ABCDE1234F1Z5' : INVOICE.buyerGstin}
          </span>
        </div>
        <div className="mt-3 flex-1 min-h-0 overflow-hidden">
          <ul className="sm:hidden border-t border-border-default divide-y divide-border-default">
            {order.items.map(it => (
              <li key={it.productId} className="py-2">
                <div className="flex items-start justify-between gap-3 text-sm">
                  <span className="min-w-0 break-words text-foreground">{it.name}</span>
                  <span className="shrink-0 text-foreground tabular-nums">{rupees(it.price * it.qty)}</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-foreground-muted">
                  <span>
                    HSN/SAC <span className="font-mono text-foreground-secondary">{INVOICE.hsn}</span>
                  </span>
                  <span>
                    GST <span className="text-foreground-secondary tabular-nums">18%</span>
                  </span>
                  <span>
                    {t('demo.cols.qty')} <span className="text-foreground-secondary tabular-nums">{it.qty}</span>
                  </span>
                  <span>
                    {t('demo.cols.rate')} <span className="text-foreground-secondary tabular-nums">{rupees(it.price)}</span>
                  </span>
                </div>
              </li>
            ))}
          </ul>
          <table className="hidden sm:table w-full text-sm">
            <thead>
              <tr className="text-[11px] text-foreground-secondary uppercase tracking-wider border-b border-border-default">
                <th className="text-left font-semibold py-1.5">{t('demo.cols.product')}</th>
                {/* i18n-ignore: tax code */}
                <th className="text-left font-semibold py-1.5">HSN/SAC</th>
                {/* i18n-ignore: tax */}
                <th className="text-center font-semibold py-1.5">GST%</th>
                <th className="text-center font-semibold py-1.5">{t('demo.cols.qty')}</th>
                <th className="text-right font-semibold py-1.5">{t('demo.cols.rate')}</th>
                <th className="text-right font-semibold py-1.5">{t('demo.cols.amount')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {order.items.map(it => (
                <tr key={it.productId}>
                  <td className="py-2 text-foreground">{it.name}</td>
                  <td className="py-2 font-mono text-xs text-foreground-secondary">{INVOICE.hsn}</td>
                  <td className="py-2 text-center text-foreground-secondary tabular-nums">18%</td>
                  <td className="py-2 text-center text-foreground-secondary tabular-nums">{it.qty}</td>
                  <td className="py-2 text-right text-foreground-secondary tabular-nums">{rupees(it.price)}</td>
                  <td className="py-2 text-right text-foreground tabular-nums">{rupees(it.price * it.qty)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {order.awb ? (
        <div className={clsx(PANEL, 'p-3 flex flex-wrap items-center justify-between gap-2 shrink-0')}>
          <div className="flex items-center gap-2 min-w-0">
            <Printer className="w-4 h-4 ecom-accent-text shrink-0" />
            <div className="min-w-0">
              <p className="text-xs text-foreground-muted uppercase tracking-wider">{t('demo.docs.shippingLabel')}</p>
              <p className="text-sm font-semibold text-foreground">{t('demo.docs.to', { customer: order.customer })}</p>
            </div>
          </div>
          <span className="rounded-md border border-border-default px-2 py-1 font-mono text-[11px] font-semibold text-foreground">
            AWB {order.awb}
          </span>
        </div>
      ) : (
        <button className={clsx(BTN, 'self-stretch sm:self-start shrink-0')} onClick={actions.generateInvoice}>
          <FileText className="w-4 h-4" /> {t('demo.docs.generate')}
        </button>
      )}
    </div>
  )
}

function CampaignView() {
  const t = useTranslations('controller.ecom')
  const { world, actions } = useDemo()
  const sent = world.campaignSent
  return (
    <div className={clsx(PANEL, 'h-full min-h-0 p-3 sm:p-4 flex flex-col')}>
      <div className="flex items-center gap-2 shrink-0">
        <Megaphone className="w-4 h-4 ecom-accent-text" />
        <p className="text-sm font-semibold text-foreground">{t('demo.campaign.email')}</p>
      </div>
      <div className="mt-3 flex-1 min-h-0 overflow-hidden space-y-3">
        <Kv label={t('demo.campaign.name')} value={CAMPAIGN.name} strong />
        <div className="grid grid-cols-2 gap-3">
          <Kv label={t('demo.campaign.audience')} value={t('demo.campaign.audienceValue', { days: CAMPAIGN.audienceDays })} />
          <Kv label={t('demo.cols.status')} value={sent ? t('demo.campaign.active') : t('demo.campaign.paused')} />
        </div>
        {sent ? (
          <div className="rounded-xl border border-border-default p-3">
            <p className="text-sm font-semibold text-foreground">{t('demo.campaign.sent')}</p>
            <div className="grid grid-cols-3 gap-3 mt-2 text-center">
              <Stat value={formatNumber(CAMPAIGN.reach)} label={t('demo.campaign.reach')} />
              <Stat value={`${CAMPAIGN.openRate}%`} label={t('demo.campaign.openRate')} />
              <Stat value={CAMPAIGN.orders} label={t('demo.cols.orders')} />
            </div>
          </div>
        ) : null}
      </div>
      {!sent ? (
        <button className={clsx(BTN, 'self-stretch sm:self-start mt-3 shrink-0')} onClick={actions.sendCampaign}>
          <Megaphone className="w-4 h-4" /> {t('demo.campaign.send')}
        </button>
      ) : null}
      <p className="text-[11px] text-foreground-muted mt-3 shrink-0">{t('demo.campaign.demoNote')}</p>
    </div>
  )
}

function CouponView() {
  const t = useTranslations('controller.ecom')
  const { world, actions } = useDemo()
  const created = world.couponCreated
  const pct = Math.min(100, Math.round((COUPON.used / COUPON.cap) * 100))
  return (
    <div className={clsx(PANEL, 'h-full min-h-0 p-3 sm:p-4 flex flex-col')}>
      <div className="flex items-center gap-2 shrink-0">
        <BadgePercent className="w-4 h-4 ecom-accent-text" />
        <p className="text-sm font-semibold text-foreground">{t('demo.coupon.title')}</p>
      </div>
      <div className="mt-3 flex-1 min-h-0 overflow-hidden space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Kv label={t('demo.coupon.code')} value={COUPON.code} strong />
          <Kv label={t('demo.cols.type')} value={t('demo.coupon.typeValue', { pct: COUPON.pctOff })} />
        </div>
        <Kv label={t('demo.coupon.minCart')} value={rupees(COUPON.minCart)} />
        {created ? (
          <div className="rounded-xl border border-border-default p-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-foreground">{t('demo.coupon.live', { code: COUPON.code })}</p>
              <p className="text-xs text-foreground-muted tabular-nums">
                {t('demo.coupon.used', { used: COUPON.used, cap: COUPON.cap })}
              </p>
            </div>
            <div className="mt-2 h-2 rounded-full bg-surface-secondary overflow-hidden">
              <motion.div
                className="h-full ecom-accent-bg"
                initial={{ width: 0 }}
                animate={{ width: `${pct}%` }}
                transition={{ duration: 0.6 }}
              />
            </div>
          </div>
        ) : null}
      </div>
      {!created ? (
        <button className={clsx(BTN, 'self-stretch sm:self-start mt-3 shrink-0')} onClick={actions.createCoupon}>
          <Tag className="w-4 h-4" /> {t('demo.coupon.create')}
        </button>
      ) : null}
    </div>
  )
}

function CrmView() {
  const t = useTranslations('controller.ecom')
  const rows = CUSTOMERS.slice(0, 5)
  return (
    <div className={clsx(PANEL, 'h-full min-h-0 p-3 sm:p-4 flex flex-col')}>
      <div className="flex items-center gap-2 shrink-0">
        <Users className="w-4 h-4 ecom-accent-text" />
        <p className="text-sm font-semibold text-foreground">{t('demo.crm.title')}</p>
      </div>
      <div className="mt-3 flex-1 min-h-0 overflow-hidden flex flex-col">
        <DataTable
          keyOf={r => r.id as string}
          phone={{ aside: 4 }}
          rows={rows as unknown as Record<string, unknown>[]}
          cols={[
            { head: t('demo.cols.customer'), cell: c => <span className="text-foreground">{c.name as string}</span> },
            {
              head: t('demo.cols.orders'),
              align: 'center',
              cell: c => <span className="text-foreground-secondary tabular-nums">{c.orders as number}</span>,
            },
            {
              head: t('demo.cols.lifetime'),
              align: 'right',
              cell: c => <span className="text-foreground tabular-nums">{rupees(c.spent as number)}</span>,
            },
            {
              head: t('demo.cols.health'),
              align: 'center',
              cell: c => {
                const h = HEALTH[c.tag as string] ?? HEALTH.New
                // i18n-keys: controller.ecom.demo.health.*
                return <span className={clsx('px-2 py-0.5 text-xs font-semibold rounded-full', h.tone)}>{t(`demo.health.${h.tier}`)}</span>
              },
            },
            {
              head: t('demo.cols.segment'),
              align: 'right',
              cell: c => (
                <span className="px-2 py-0.5 text-xs font-semibold rounded-full org-sand org-burgundy-text">
                  {/* i18n-keys: controller.ecom.demo.segment.* */}
                  {t(`demo.segment.${(c.tag as string).toLowerCase()}`)}
                </span>
              ),
            },
          ]}
        />
      </div>
    </div>
  )
}

type Render = (rm: boolean) => ReactNode
// Tab names are controller.ecom.demo.tabs.<focus>.
const TABS: { focus: string; icon: typeof LayoutDashboard; render: Render }[] = [
  { focus: 'dashboard', icon: LayoutDashboard, render: rm => <DashboardView reducedMotion={rm} /> },
  { focus: 'order', icon: Package, render: () => <OrderView /> },
  { focus: 'shipment', icon: Truck, render: rm => <ShipmentView reducedMotion={rm} /> },
  { focus: 'docs', icon: Printer, render: () => <DocsView /> },
  { focus: 'inventory', icon: Boxes, render: () => <InventoryView /> },
  { focus: 'po', icon: ClipboardList, render: () => <PoView /> },
  { focus: 'grn', icon: PackageCheck, render: () => <GrnView /> },
  { focus: 'settlement', icon: Wallet, render: () => <SettlementView /> },
  { focus: 'gstinvoice', icon: ReceiptText, render: () => <GstInvoiceView /> },
  { focus: 'reports', icon: LineChart, render: () => <ReportsView /> },
  { focus: 'return', icon: RotateCcw, render: () => <ReturnView /> },
  { focus: 'quote', icon: FileSpreadsheet, render: () => <QuoteView /> },
  { focus: 'rfq', icon: Handshake, render: () => <RfqView /> },
  { focus: 'campaign', icon: Megaphone, render: () => <CampaignView /> },
  { focus: 'coupon', icon: BadgePercent, render: () => <CouponView /> },
  { focus: 'crm', icon: Users, render: () => <CrmView /> },
]

export default function AdminSurface() {
  const t = useTranslations('controller.ecom')
  const { chapter, reducedMotion } = useDemo()
  const focus = chapter.focus ?? 'dashboard'
  const active = TABS.find(tab => tab.focus === focus) ?? TABS[0]
  const ActiveIcon = active.icon
  return (
    <div
      className=" bg-surface text-foreground h-full w-full flex flex-col overflow-hidden rounded-xl p-3 sm:p-4"
      style={{ ['--accent' as string]: ACCENT }}
    >
      <div className="flex items-center justify-between gap-3 shrink-0 h-12">
        <div className="min-w-0">
          <p className="text-xs text-foreground-muted uppercase tracking-widest">{t('demo.admin.storeAdmin')}</p>
          {/* i18n-keys: controller.ecom.demo.tabs.* */}
          <h3 className="text-base font-bold text-foreground mt-0.5 truncate">{t(`demo.tabs.${active.focus}`)}</h3>
        </div>
        <span className="sm:hidden inline-flex items-center justify-center w-9 h-9 rounded-xl ecom-accent-bg text-white shrink-0">
          <ActiveIcon className="w-4 h-4" />
        </span>
        <nav className="hidden sm:flex items-center gap-1 flex-nowrap overflow-x-auto max-w-[70%] shrink-0">
          {TABS.map(tab => {
            const Icon = tab.icon
            const on = tab.focus === focus
            return (
              <span
                key={tab.focus}
                title={t(`demo.tabs.${tab.focus}`)}
                className={clsx(
                  'inline-flex items-center justify-center w-7 h-7 rounded-xl',
                  on ? 'ecom-accent-bg text-white' : 'text-foreground-muted bg-surface-secondary'
                )}
              >
                <Icon className="w-4 h-4" />
              </span>
            )
          })}
        </nav>
      </div>
      <div className="mt-3 sm:mt-4 flex-1 min-h-0">
        <View id={focus} reducedMotion={reducedMotion}>
          {active.render(reducedMotion)}
        </View>
      </div>
    </div>
  )
}
