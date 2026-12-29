'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Bookmark, Link2, PackageOpen } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { benchSealProblems, matchScan } from '@/lib/packing/logic'
import type { PickBin, QueueRow } from '@/lib/packing/queue'
import type { HoldReason, PackEventKind } from '@/lib/packing/types'
import { useActionToast } from '@/components/admin/kit'
import BoxPanel from './BoxPanel'
import ItemCard from './ItemCard'
import LabelsPanel from './LabelsPanel'
import OpenBox from './OpenBox'
import QueueList from './QueueList'
import TallyBar from './TallyBar'
import { validGtin } from '@/lib/channel-standard/gtin'
import { classifyScan, saveScannedBarcode } from './bench-scan'
import { call, moveOrder, packingUrl, printUrl, type BenchPayload, type PackageInput } from './packing-api'
import { TONE_CLS, type Tone as ChipTone } from '@/components/admin/kit/tones'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { TrackingDialog } from '@admin/app/(admin)/admin/orders/[id]/_components/ManualTracking'
import Ltr from '@/components/ui/Ltr'
import ClosableNote from '@/components/ui/ClosableNote'

// i18n-keys: admin.packing.seal.problems.*
// i18n-keys: admin.packing.status.*

const headBtn = 'inline-flex h-control min-w-8 items-center justify-center rounded-lg border border-border-default text-xs font-medium text-foreground-secondary hover:bg-surface-secondary'
// Status chips sit in the same row as the header buttons, so they share their height.
const headChip = (tone: ChipTone) => `inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-medium whitespace-nowrap ${TONE_CLS[tone]}`

export type ScanHandler = (code: string) => Promise<void> | void

interface Props {
  warehouseId: string
  registerScan: (fn: ScanHandler | null) => void
  /** Open this order on the bench (set once by the parent when the scan box finds one on another tab). */
  openOrderId?: string | null
  onOpened?: () => void
  /** The order on the bench changed (null when it closes), so the page URL can follow it. */
  onOrderChange?: (orderId: string | null) => void
  /** Link that reopens an order on the bench. */
  linkFor?: (orderId: string) => string
}

type Tone = 'ok' | 'warn' | 'error'

export default function BenchView({ warehouseId, registerScan, openOrderId, onOpened, onOrderChange, linkFor }: Props) {
  const t = useTranslations('admin.packing')
  const kt = useTranslations('admin.kit')
  const canWrite = useCanWrite('packing:write')
  const india = useStoreIsIndia()
  // Abroad nothing is booked: the order page's tracking dialog, which needs order access.
  const canTrack = useCanWrite('orders:write')
  const [tracking, setTracking] = useState(false)
  const [moreFor, setMoreFor] = useState<string | null>(null)
  const moreId = useId()
  const [queue, setQueue] = useState<QueueRow[]>([])
  const [bins, setBins] = useState<PickBin[]>([])
  const [loaded, setLoaded] = useState(false)
  const [pick, setPick] = useState(false)
  const [bench, setBench] = useState<BenchPayload | null>(null)
  const [busy, setBusy] = useState(false)
  const toast = useActionToast()
  const [bin, setBin] = useState<string | null>(null)
  // A valid barcode no product has: offered to the open lines whose unit has none.
  const [offer, setOffer] = useState<string | null>(null)
  const benchRef = useRef<BenchPayload | null>(null)
  benchRef.current = bench

  const say = useCallback(
    (title: string, extra: { tone?: Tone; sub?: string; undo?: () => void } = {}) => {
      const show = extra.tone === 'error' ? toast.error : extra.tone === 'warn' ? toast.warning : toast.success
      show(title, extra.sub || extra.undo ? { sub: extra.sub, action: extra.undo ? { label: t('toast.undo'), onClick: extra.undo } : undefined } : undefined)
    },
    [toast, t]
  )

  const loadQueue = useCallback(async () => {
    try {
      const [q, p] = await Promise.all([call(packingUrl.queue(warehouseId)), call(packingUrl.pickList(warehouseId))])
      if (q.ok) setQueue(q.data.queue ?? [])
      if (p.ok) setBins(p.data.bins ?? [])
      return (q.data.queue ?? []) as QueueRow[]
    } finally {
      setLoaded(true)
    }
  }, [warehouseId])

  const loadBench = useCallback(
    async (id: string) => {
      const r = await call<BenchPayload>(packingUrl.session(id))
      if (r.ok) setBench(r.data)
      else {
        setBench(null)
        say(r.error ?? t('errors.generic'), { tone: 'error' })
      }
      return r.ok
    },
    [say, t]
  )
  const reload = useCallback(async () => {
    if (benchRef.current) await loadBench(benchRef.current.session.id)
  }, [loadBench])

  useEffect(() => {
    setBench(null)
    setLoaded(false)
    loadQueue()
  }, [loadQueue])

  /** False when the order didn't open; the reason is said already. */
  const openOrder = useCallback(
    async (orderId: string): Promise<boolean> => {
      const r = canWrite ? await call(packingUrl.sessions, { method: 'POST', json: { orderId, warehouseId } }) : null
      if (!r?.ok) {
        say(r ? (r.error ?? t('errors.generic')) : t('bench.readOnly'), { tone: 'error' })
        return false
      }
      const opened = await loadBench(r.data.session.id)
      loadQueue()
      return opened
    },
    [warehouseId, canWrite, loadBench, loadQueue, say, t]
  )

  const shownOrder = useRef<string | null>(null)
  const workRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const id = bench?.order.id ?? null
    if (id === shownOrder.current) return
    shownOrder.current = id
    onOrderChange?.(id)
    // On a phone the order opens under the queue: bring its top into view.
    if (id && window.matchMedia?.('(max-width: 767.98px)').matches) workRef.current?.scrollIntoView?.({ block: 'start' })
  }, [bench?.order.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Every scan and box is saved as it happens, so a draft is just the order left on its session.
  function saveDraft() {
    const b = benchRef.current
    if (!b) return
    setBench(null)
    loadQueue()
    say(t('bench.draftSaved', { order: b.order.orderNumber }), { sub: t('bench.draftSub') })
  }

  async function copyLink() {
    const b = benchRef.current
    if (!b || !linkFor) return
    try {
      await navigator.clipboard.writeText(new URL(linkFor(b.order.id), window.location.origin).toString())
      say(t('bench.linkCopied'))
    } catch {
      say(t('errors.generic'), { tone: 'error' })
    }
  }

  useEffect(() => {
    if (!openOrderId) return
    openOrder(openOrderId).finally(() => onOpened?.())
  }, [openOrderId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function record(kind: PackEventKind, itemId: string | null, opts: { quantity?: number; code?: string; payload?: Record<string, unknown>; label: string }) {
    const b = benchRef.current
    if (!b) return false
    const r = await call(packingUrl.events(b.session.id), { method: 'POST', json: { kind, orderItemId: itemId, quantity: opts.quantity, code: opts.code, payload: opts.payload } })
    if (!r.ok) {
      say(r.error ?? t('errors.generic'), { tone: 'warn' })
      return false
    }
    const evId = r.data.event.id as string
    say(opts.label, { undo: () => undo(evId) })
    await reload()
    return true
  }

  async function undo(eventId: string) {
    const b = benchRef.current
    if (!b) return
    const r = await call(packingUrl.undo(b.session.id, eventId), { method: 'POST' })
    if (!r.ok) say(r.error ?? t('errors.generic'), { tone: 'error' })
    await reload()
  }

  // Box and weight changes on their way to the server; seal() waits for them.
  const saving = useRef<Promise<unknown>>(Promise.resolve())
  function savePackages(pkgs: PackageInput[]): Promise<void> {
    const run = putPackages(pkgs)
    saving.current = Promise.all([saving.current, run])
    return run
  }
  async function putPackages(pkgs: PackageInput[]) {
    const b = benchRef.current
    if (!b) return
    const r = await call(packingUrl.packages(b.session.id), { method: 'PUT', json: { packages: pkgs } })
    if (!r.ok) say(r.error ?? t('errors.generic'), { tone: 'error' })
    await reload()
  }

  async function uploadPhoto(file: File, packageId: string | null) {
    const b = benchRef.current
    if (!b) return
    const form = new FormData()
    form.set('file', file)
    form.set('kind', b.session.status === 'packing' ? 'proof' : 'sealed')
    if (packageId) form.set('packageId', packageId)
    const r = await call(packingUrl.photos(b.session.id), { method: 'POST', body: form })
    say(r.ok ? t('photos.saved') : r.error ?? t('errors.generic'), r.ok ? {} : { tone: 'error' })
    await reload()
  }

  async function goNext() {
    const q = await loadQueue()
    const cur = benchRef.current?.order.id
    const next = q.find(x => x.id !== cur)
    if (next) await openOrder(next.id)
    else setBench(null)
  }

  function sealRefused(problems: string[], error?: string | null) {
    say(t('seal.blocked'), { tone: 'warn', sub: problems.length ? problems.map(p => t(`seal.problems.${p}`)).join(' · ') : error ?? undefined })
  }

  async function seal() {
    const open = benchRef.current
    if (!open) return
    setBusy(true)
    try {
      // A weight still in its field counts: leaving the field saves it.
      document.getElementById('pack-weight')?.blur()
      await saving.current
      // Asked before the order moves, on the server's state: a refused seal changes nothing.
      const now = await call<BenchPayload>(packingUrl.session(open.session.id))
      if (!now.ok) return say(now.error ?? t('errors.generic'), { tone: 'error' })
      const b = now.data
      setBench(b)
      const missing = benchSealProblems(b).filter(p => p.severity === 'block')
      if (missing.length) return sealRefused(missing.map(p => p.code))
      // The existing status PATCH deducts stock and numbers the invoice; the scanned lots and serials ride along.
      // No longer open here (sealed or put on hold elsewhere): the seal below says so.
      if (b.order.status === 'confirmed' && b.session.status === 'packing') {
        const m = await moveOrder(b.order.id, 'processing', b.assignments)
        if (!m.ok) return say(m.error ?? t('errors.generic'), { tone: 'error' })
      }
      const s = await call(packingUrl.seal(b.session.id), { method: 'POST' })
      if (!s.ok) {
        sealRefused(s.data.problems ?? [], s.error)
        return await reload()
      }
      let awb: string | null = null
      if (b.settings.autoBookOnSeal && india) {
        const bk = await call(packingUrl.book(b.session.id), { method: 'POST' })
        if (bk.ok) awb = bk.data.awb
        else say(bk.error ?? t('errors.generic'), { tone: 'warn' })
      }
      const label = !!awb && b.settings.autoPrintLabel && !b.order.ownCarrier
      if (label) window.open(printUrl.label(b.order.id), '_blank')
      else say(t('seal.done', { order: b.order.orderNumber }), { sub: awb ? t('seal.booked', { awb }) : undefined })
      await goNext()
    } finally {
      setBusy(false)
    }
  }

  async function hold(reason: HoldReason, note: string) {
    const b = benchRef.current
    if (!b) return
    setBusy(true)
    const r = await call(packingUrl.hold(b.session.id), { method: 'POST', json: { reason, note } })
    setBusy(false)
    if (!r.ok) return say(r.error ?? t('errors.generic'), { tone: 'error' })
    say(t('hold.done', { order: b.order.orderNumber }))
    await goNext()
  }

  async function release() {
    const b = benchRef.current
    if (!b) return
    const r = await call(packingUrl.hold(b.session.id), { method: 'DELETE' })
    if (!r.ok) say(r.error ?? t('errors.generic'), { tone: 'error' })
    await reload()
  }

  async function book() {
    const b = benchRef.current
    if (!b) return
    setBusy(true)
    const r = await call(packingUrl.book(b.session.id), { method: 'POST' })
    setBusy(false)
    say(r.ok ? t('dispatch.booked', { awb: r.data.awb ?? '' }) : r.error ?? t('errors.generic'), r.ok ? {} : { tone: 'error' })
    await reload()
  }

  const handleScan = useCallback(
    async (raw: string) => {
      const code = raw.trim()
      if (!code) return
      const b = benchRef.current
      const out = await classifyScan(code)
      if (out.kind === 'order') {
        if (await openOrder(out.orderId)) say(t('scan.opened', { order: out.orderNumber }))
        return
      }
      if (out.kind === 'location') {
        setBin(out.bin)
        const n = b?.items.filter(i => i.bins.includes(out.bin)).length ?? 0
        return say(t('scan.bin', { bin: out.bin, count: n }))
      }
      if (out.kind === 'none') {
        if (canWrite && validGtin(code) && b?.session.status === 'packing' && b.items.some(i => i.gtinFree)) setOffer(code)
        return say(t('scan.unknown', { code }), { tone: 'warn' })
      }
      if (!b || b.session.status !== 'packing') return say(t('scan.openFirst'), { tone: 'warn' })
      const m = matchScan(out.resolve, b.items, b.tally)
      if (m.type === 'match') {
        const it = b.items.find(i => i.id === m.itemId)!
        const line = b.tally.lines.find(l => l.itemId === m.itemId)!
        await record('pack', m.itemId, { quantity: 1, code, payload: { serial: m.serial, batchId: m.batchId, lot: m.lot }, label: t('scan.packed', { name: it.name, packed: line.packed + 1, qty: line.qty }) })
      } else if (m.type === 'full') {
        say(t('scan.full'), { tone: 'warn' })
      } else {
        // Recorded for the trail, counted for nothing.
        await record('wrong_item', null, { code, payload: { kind: out.resolve.kind }, label: t('scan.wrong', { code }) })
      }
    },
    [openOrder, say, t, canWrite] // eslint-disable-line react-hooks/exhaustive-deps
  )
  useEffect(() => {
    registerScan(handleScan)
    return () => registerScan(null)
  }, [registerScan, handleScan])

  async function saveBarcode(itemId: string) {
    const b = benchRef.current
    if (!b || !offer) return
    const r = await saveScannedBarcode(b.session.id, itemId, offer)
    if (!r.ok) return say(r.error ?? t('errors.generic'), { tone: 'error' })
    say(t('scan.barcodeSaved', { code: offer }))
    setOffer(null)
    await reload()
  }

  const locked = !bench || bench.session.status !== 'packing'
  const nextNumber = queue.find(q => q.id !== bench?.order.id)?.orderNumber ?? null
  // On phones the top keeps the packing status; the place and the order's flags wait behind "+n".
  const place = bench ? [bench.order.city, bench.warehouse?.name].filter(Boolean).join(' · ') : ''
  const flags = bench
    ? [
        bench.order.isCod && <span key="cod" className={headChip('amber')}>{t('badge.codAmount', { amount: bench.order.codAmount })}</span>,
        bench.order.unpaid && <span key="unpaid" className={headChip('amber')}>{kt('status.payment.unpaid')}</span>,
        bench.order.hasGift && <span key="gift" className={headChip('green')}>{t('badge.gift')}</span>,
      ].filter(Boolean)
    : []
  const more = !!bench && moreFor === bench.order.id
  const moreLabel = flags.length ? kt('actions.moreChipsLabel', { count: flags.length }) : kt('actions.details')

  // With no order open a phone, where the queue stands above, keeps only what the queue doesn't say itself.
  const idle = canWrite || !queue.length ? 'max-md:hidden' : 'max-md:min-h-0'

  // Same split as the message templates page: the queue scrolls on its own, the open order fills the rest.
  return (
    <div className="grid grid-cols-1 gap-5 max-md:gap-4 lg:h-full lg:min-h-[28rem] lg:grid-cols-[320px_minmax(0,1fr)]">
      <QueueList queue={queue} activeOrderId={bench?.order.id ?? null} onOpen={openOrder} pick={pick} onTogglePick={() => setPick(p => !p)} bins={bins} highlightBin={bin} onBin={setBin} loading={!loaded} />
      <section ref={workRef} className={`flex min-h-[28rem] min-w-0 scroll-mt-4 flex-col overflow-hidden rounded-xl border border-border-default bg-surface-elevated lg:min-h-0 ${bench ? '' : idle}`}>
        {!bench ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 py-16 max-md:py-4 text-center">
            <PackageOpen className="h-10 w-10 max-md:hidden text-foreground-muted" />
            <p className="text-sm font-medium text-foreground">{queue.length || !loaded ? (canWrite ? t('bench.pickOne') : t('bench.readOnly')) : t('bench.nothing')}</p>
          </div>
        ) : (
          <>
            <div className="admin-pane flex-1 space-y-5 max-md:space-y-4 p-4 sm:p-5">
              <header className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted max-md:hidden">{place}</p>
                  <p className="flex flex-wrap items-baseline gap-x-2 text-lg font-semibold text-foreground">
                    <span className="font-mono"><Ltr>{bench.order.orderNumber}</Ltr></span>
                    <span className="truncate font-normal text-foreground-secondary">{bench.order.customerName}</span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {linkFor && (
                    <button type="button" onClick={copyLink} className={headBtn} aria-label={t('bench.copyLink')} title={t('bench.copyLink')}>
                      <Link2 className="h-4 w-4" />
                    </button>
                  )}
                  {bench.session.status === 'packing' && canWrite && (
                    <button type="button" onClick={saveDraft} aria-label={t('bench.saveDraft')} title={t('bench.saveDraft')} className={`${headBtn} gap-1.5 px-2.5 max-md:w-control max-md:px-0`}>
                      <Bookmark className="h-4 w-4" />
                      <span className="max-md:hidden">{t('bench.saveDraft')}</span>
                    </button>
                  )}
                  <span className="contents max-md:hidden">{flags}</span>
                  <span className={headChip(bench.session.status === 'on_hold' ? 'amber' : bench.session.status === 'packing' ? 'blue' : 'green')}>{t(`status.${bench.session.status}`)}</span>
                  {(flags.length > 0 || !!place) && (
                    <button type="button" onClick={() => setMoreFor(more ? null : bench.order.id)} aria-expanded={more} aria-controls={moreId} aria-label={moreLabel} title={moreLabel} className={`${headBtn} relative hit-44 px-2.5 md:hidden`}>
                      {flags.length ? kt('actions.moreChips', { count: flags.length }) : kt('actions.details')}
                    </button>
                  )}
                </div>
                {more && (
                  <div id={moreId} className="flex basis-full flex-wrap items-center gap-1.5 md:hidden">
                    {place && <span className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{place}</span>}
                    {flags}
                  </div>
                )}
              </header>
              {bench.order.notes && (
                <ClosableNote id={`bench-note:${bench.order.id}`} tone="blue">
                  {bench.order.notes}
                </ClosableNote>
              )}
              <div className="grid grid-cols-1 gap-5 max-md:gap-4 2xl:grid-cols-[minmax(0,1fr)_20rem] 2xl:items-start">
                {/* The box counter heads the items column, so the box panel starts right under the header. */}
                <div className="min-w-0 space-y-5 max-md:space-y-4">
                  {offer && bench.items.some(i => i.gtinFree) && (
                    <div className="space-y-2 rounded-lg border border-border-default bg-surface-secondary/40 p-3">
                      <p className="text-sm font-medium text-foreground">{t('scan.saveTo', { code: offer })}</p>
                      <div className="flex flex-wrap gap-2">
                        {bench.items.filter(i => i.gtinFree).map(i => (
                          <button key={i.id} type="button" onClick={() => saveBarcode(i.id)} className={`${headBtn} px-2.5`}>
                            {[i.name, i.variantName].filter(Boolean).join(' · ')}
                          </button>
                        ))}
                        <button type="button" onClick={() => setOffer(null)} className={`${headBtn} px-2.5`}>
                          {t('scan.saveToDismiss')}
                        </button>
                      </div>
                    </div>
                  )}
                  <OpenBox packed={bench.tally.packed} total={bench.tally.total} openedAt={bench.session.startedAt} />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {bench.items.map(it => {
                      const line = bench.tally.lines.find(l => l.itemId === it.id)!
                      return (
                        <ItemCard
                          key={it.id}
                          item={it}
                          line={line}
                          events={bench.events}
                          locked={locked}
                          highlight={!!bin && it.bins.includes(bin)}
                          scanEachUnit={bench.settings.scanEachUnit}
                          onPack={(qty, payload) => record('pack', it.id, { quantity: qty, payload, label: t('item.packedToast', { name: it.name }) })}
                          onUnpack={() => record('unpack', it.id, { quantity: 1, label: t('item.unpackedToast', { name: it.name }) })}
                          onShort={() => record('short', it.id, { label: t('item.shortToast', { name: it.name }) })}
                          onDamaged={() => record('damaged', it.id, { quantity: 1, label: t('item.damagedToast', { name: it.name }) })}
                        />
                      )
                    })}
                  </div>
                </div>
                <div className="space-y-4">
                  <BoxPanel bench={bench} locked={locked} onSave={savePackages} onPhoto={uploadPhoto} />
                  <LabelsPanel bench={bench} />
                </div>
              </div>
            </div>
            <div className="shrink-0">
              <TallyBar bench={bench} busy={busy} nextNumber={nextNumber} onHold={hold} onRelease={release} onSeal={seal} onNext={goNext} onBook={india ? book : canTrack ? () => setTracking(true) : undefined} />
              {tracking && <TrackingDialog orderId={bench.order.id} shipment={null} onClose={() => setTracking(false)} onSaved={reload} />}
            </div>
          </>
        )}
      </section>
    </div>
  )
}
