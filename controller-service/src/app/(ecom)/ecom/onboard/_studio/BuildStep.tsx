'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { useTranslations } from 'next-intl'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { AlertCircle, ArrowLeft, Check, Circle, Copy, Eye, EyeOff, GripVertical, ImageIcon, ListOrdered, Loader2, MousePointerClick, Paintbrush, RefreshCw, Sparkles, Trash2, WandSparkles, X } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import CodeContentFields from '@/components/admin/site-builder/CodeContentFields'
import type { CodeLiteral, LiteralEdit } from '@/lib/site/code/literals'
import { StepSlide } from '../fx'
import { fieldInput, ghostBtn, noteCls, primaryBtn, secondaryBtn } from '../ui'
import { AI_UNAVAILABLE, isAiDown, isPriceChanged, isWalletLow, StudioError, studioErrorText, studioGet, studioPost, studioStream, studioUrl, WALLET_LOW, type StudioView } from './api'
import PageAssembling from './PageAssembling'
import { PROGRESS_FILL, newestPage, newlyFinished, pagesInProgress } from './LiveBuild'
import StudioPreview, { DeviceToggle, usePreviewDevice, type PickedSection } from './StudioPreview'
import VisualStudio from './VisualStudio'
import ImageField from '../showcase/_builder/ImageField'
import { pageName } from './PlanStep'
import type { StudioEvent } from '@/lib/site/studio/types'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import { SpotDialog, spotIn, type PickedSpot, type PictureDesk } from '../showcase/_builder/usePictureDesk'

// The live build and, once built, the preview with tweaks. Pages stream in one by one (home first) and the preview
// follows the latest finished page until the owner picks one. Picking a section and saying what to change rewrites
// that section; "Design this page again" rebuilds the whole page. Beside the preview, the page's sections: drag to
// reorder (or drag a section's handle in the preview), copy, hide or delete. Selecting one slides its words, links and
// pictures in over the list. Those edits are free and wait while a build runs.

type PageState = 'waiting' | 'building' | 'done' | 'failed'
const CHROME = new Set(['store:header', 'store:footer', 'store:announcement'])
// Free retries per page that failed in the free generation (the server's FREE_RETRIES).
const FREE_RETRIES = 2
/** How often a build running in the background is read again. */
const FOLLOW_MS = 4000
const rupees = (n: number) => formatPlatformMoney(n, { fractionDigits: Number.isInteger(n) ? 0 : 2 })

// The build's fixed messages (lib/site-studio/build.ts), translated at render; anything else is shown as written.
const SERVER_TEXT_KEYS: Record<string, string> = {
  'Choosing sample products for your preview': 'choosingProducts',
  'Designing your product card': 'designingCard',
  'Adding product photos': 'addingPhotos',
  'Product photos could not be made right now': 'photosFailed',
  'The free generation budget ran out before this page.': 'budgetOut',
  'This page could not be designed. You can rebuild it once the rest is done.': 'pageFailed',
  'The AI stopped before your site was finished. Try again: the pages already built are kept.': 'aiStopped',
  'The home page could not be designed. Try again: the pages already built are kept.': 'homeFailed',
  // As the build saves it, for an owner following from elsewhere.
  'Choosing sample products': 'choosingProducts',
}
// i18n-keys: controller.ecom.studio.server.*
function serverText(t: (key: any) => string, message: string, paid = false): string {
  const key = SERVER_TEXT_KEYS[message]
  // A design paid for has no "free" budget.
  return key ? t(`studio.server.${paid && key === "budgetOut" ? "budgetOutPaid" : key}`) : message
}

interface ListPage {
  key: string
  label: string
  themed: boolean
  chrome: boolean
}

type OutlineSection = { id: string; label: string; hidden?: boolean }
type EditView = StudioView & { literals?: CodeLiteral[] }
const PREVIEW_FRAME = 'iframe[src*="/onboard/studio/preview/"]'
// This step's own frame: a Showcase's theme gallery above can hold another preview.
const previewWindow = (root: HTMLElement | null) => root?.querySelector<HTMLIFrameElement>(PREVIEW_FRAME)?.contentWindow ?? null
/** Showcase sections the preview drew nothing for (no reviews, no work yet…): they show once filled. */
function unfilledIn(w: Window): Set<string> {
  try {
    return new Set([...w.document.querySelectorAll<HTMLElement>('[data-studio-block]')].filter(el => !el.childElementCount).map(el => el.dataset.studioBlock ?? ''))
  } catch {
    return new Set()
  }
}

function SectionRow({
  section,
  selected,
  disabled,
  only,
  unfilled,
  onSelect,
  onHide,
  onDuplicate,
  onDelete,
}: {
  section: OutlineSection
  selected: boolean
  disabled: boolean
  /** The page's last shown section: it can't be hidden or deleted. */
  only: boolean
  /** Drawn only once its content exists (unlike `hidden`, which the owner chose). */
  unfilled: boolean
  onSelect: () => void
  onHide: () => void
  onDuplicate: () => void
  onDelete: () => void
}) {
  const t = useTranslations('controller.ecom')
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: section.id, disabled })
  const icon = 'ecom-focus shrink-0 rounded-full p-1 max-md:grid max-md:size-control max-md:place-items-center text-foreground-muted ecom-hover hover:text-foreground disabled:opacity-30'
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`flex items-center gap-1 rounded-xl border px-1.5 py-1 text-sm ${
        isDragging ? 'border-dashed ecom-current' : selected ? 'ecom-current border-border-default font-semibold' : 'border-border-default bg-surface-elevated'
      } ${section.hidden && !isDragging ? 'opacity-60' : ''}`}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        disabled={disabled}
        aria-label={t('studio.build.dragMove', { section: section.label })}
        title={t('studio.build.dragHint')}
        className="ecom-focus shrink-0 cursor-grab touch-none rounded-full p-1 text-foreground-muted disabled:cursor-default disabled:opacity-30 max-md:relative max-md:hit-44"
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>
      <button type="button" data-section={section.id} onClick={onSelect} className="ecom-focus min-w-0 flex-1 rounded-lg px-1 py-1 max-md:min-h-control text-start text-foreground [overflow-wrap:anywhere]">
        {section.label}
        {unfilled && (
          <span className="mt-0.5 block w-fit rounded-full bg-surface-secondary px-1.5 py-0.5 text-[10px] font-medium text-foreground-muted" title={t('studio.build.unfilledHint')}>
            {t('studio.build.hiddenUntilFilled')}
          </span>
        )}
      </button>
      <button type="button" onClick={onHide} disabled={disabled || (only && !section.hidden)} className={icon} aria-label={section.hidden ? t('studio.build.showSection', { section: section.label }) : t('studio.build.hideSection', { section: section.label })} title={section.hidden ? t('studio.build.show') : t('studio.build.hide')}>
        {section.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
      </button>
      <button type="button" onClick={onDuplicate} disabled={disabled} className={icon} aria-label={t('studio.build.copySection', { section: section.label })} title={t('studio.build.copy')}>
        <Copy className="h-3.5 w-3.5" />
      </button>
      <button type="button" onClick={onDelete} disabled={disabled || only} className={`${icon} hover:text-red-700`} aria-label={t('studio.build.deleteSection', { section: section.label })} title={t('studio.build.delete')}>
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </li>
  )
}

/** The page's sections, sortable with the pointer or the keyboard. */
function SectionList({
  sections,
  disabled,
  picked,
  unfilled,
  returnTo,
  onSelect,
  onMove,
  onHide,
  onDuplicate,
  onDelete,
}: {
  sections: OutlineSection[]
  disabled: boolean
  picked: string | null
  unfilled: Set<string>
  /** The section just left with Back: its row takes the focus. */
  returnTo: MutableRefObject<string | null>
  onSelect: (s: OutlineSection) => void
  onMove: (id: string, before: string | null, order: string[]) => void
  onHide: (s: OutlineSection) => void
  onDuplicate: (s: OutlineSection) => void
  onDelete: (s: OutlineSection) => void
}) {
  const t = useTranslations('controller.ecom')
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))
  const [active, setActive] = useState<string | null>(null)
  const ids = sections.map(x => x.id)
  const shown = sections.filter(x => !x.hidden).length
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const id = returnTo.current
    returnTo.current = null
    if (id) [...(list.current?.querySelectorAll<HTMLElement>('[data-section]') ?? [])].find(el => el.dataset.section === id)?.focus()
  }, [returnTo])
  return (
    <DndContext
      id="studio-sections"
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={e => setActive(String(e.active.id))}
      onDragCancel={() => setActive(null)}
      onDragEnd={e => {
        setActive(null)
        const { active: a, over } = e
        if (!over || a.id === over.id) return
        const to = ids.indexOf(String(over.id))
        const next = arrayMove(ids, ids.indexOf(String(a.id)), to)
        onMove(String(a.id), next[to + 1] ?? null, next)
      }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul ref={list} className="space-y-1.5">
          {sections.map(x => (
            <SectionRow
              key={x.id}
              section={x}
              selected={picked === x.id}
              disabled={disabled}
              only={sections.length <= 1 || (!x.hidden && shown <= 1)}
              unfilled={!x.hidden && unfilled.has(x.id)}
              onSelect={() => onSelect(x)}
              onHide={() => onHide(x)}
              onDuplicate={() => onDuplicate(x)}
              onDelete={() => onDelete(x)}
            />
          ))}
        </ul>
      </SortableContext>
      <DragOverlay dropAnimation={null}>
        {active ? <div className="rounded-xl border border-border-default bg-surface-elevated px-3 py-2 text-sm font-semibold text-foreground shadow-lg">{sections.find(x => x.id === active)?.label ?? t('studio.preview.section')}</div> : null}
      </DragOverlay>
    </DndContext>
  )
}

export default function BuildStep({
  view,
  onView,
  autoStart,
  onBack,
  onContinue,
  onAiDown,
  onWalletLow,
  aiDown = false,
  pictures,
}: {
  view: StudioView
  onView: (v: StudioView) => void
  autoStart: boolean
  onBack: () => void
  /** The wizard's next step: offered while the build runs (it carries on on the server). */
  onContinue?: () => void
  /** Claude became unreachable: the studio shows its notice instead of an error toast. */
  onAiDown?: () => void
  /** A paid generation (a Showcase's after its free one) the wallet can't cover: the studio shows where to top up. */
  onWalletLow?: (e: StudioError) => void
  /** While Claude is unreachable the preview stays, without the AI actions. */
  aiDown?: boolean
  /** A Showcase: its pictures are filled and changed on the preview. */
  pictures?: PictureDesk
}) {
  const t = useTranslations('controller.ecom')
  const { showToast } = useToast()
  const confirm = useConfirm()
  const refresh = useCallback(async () => {
    const v = await studioGet().catch(() => null)
    if (v) onView(v)
    return v
  }, [onView])
  const report = useCallback(
    (e: unknown) => {
      if (isWalletLow(e) && onWalletLow) return onWalletLow(e)
      if (isAiDown(e) && onAiDown) return onAiDown()
      showToast(studioErrorText(t, (e as Error).message), 'error')
      // The price shown was out of date: load the current one, so the next try asks with it.
      if (isPriceChanged(e)) void refresh()
    },
    [onAiDown, onWalletLow, showToast, refresh, t]
  )
  const s = view.session!
  const plan = s.plan!
  // A Showcase has one page; each design after the free one is a redesign for `paid.priceInr` from the wallet.
  const showcase = s.product === 'showcase'
  const paidDesign = !!view.allowance.designPaid
  const text = (message: string) => serverText(t, message, paidDesign)
  const home = showcase ? SHOWCASE_PAGE_KEY : 'store:home'
  const paid = view.allowance.paid
  // Corrections: a few free a day, then each charged to the AI wallet (the price is sent back so a charge is never a surprise).
  const { correctionsLeft, correctionPriceInr: fixInr, correctionUnits } = view.allowance
  const chargeFor = (units: number) => Math.max(0, units - correctionsLeft) * fixInr
  const freeNote = correctionsLeft
    ? t('studio.build.freeLeft', { count: correctionsLeft })
    : t('studio.build.noFreeLeft', { price: rupees(fixInr) })
  const charged = useCallback((inr: unknown) => {
    if (Number(inr) > 0) showToast(t('studio.build.charged', { price: rupees(Number(inr)) }), 'success')
  }, [showToast, t])
  const [live, setLive] = useState<Record<string, PageState>>({})
  const [section, setSection] = useState<Record<string, { index: number; total: number; label: string }>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [streaming, setStreaming] = useState(false)
  const [current, setCurrent] = useState<string>(home)
  const follow = useRef(true)
  const [device, setDevice] = usePreviewDevice()
  const [version, setVersion] = useState(0)
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<PickedSection | null>(null)
  /** Where the picked section's words were opened from; null keeps the list (a fresh copy is only picked). */
  const [openedFrom, setOpenedFrom] = useState<'list' | 'preview' | null>(null)
  const returnTo = useRef<string | null>(null)
  const pickedId = useRef<string | null>(null)
  pickedId.current = picked?.blockId ?? null
  const [instruction, setInstruction] = useState('')
  const [working, setWorking] = useState<'tweak' | 'rebuild' | 'retry' | 'pictures' | null>(null)
  const started = useRef(false)
  // A hand edit saving (move, copy, hide, delete, words); the order shown while a move saves.
  const [editing, setEditing] = useState(false)
  const [order, setOrder] = useState<{ page: string; ids: string[] } | null>(null)
  const [literals, setLiterals] = useState<CodeLiteral[] | null>(null)
  const [unfilled, setUnfilled] = useState<Set<string>>(() => new Set())
  const root = useRef<HTMLDivElement>(null)
  // The visual editor (a Showcase's page, while site_editor_enabled is on): whether it may open, and whether it is.
  const [visualOk, setVisualOk] = useState(false)
  const [visual, setVisual] = useState(false)
  /** With the visual editor on it is the main way to edit; arranging and the words form are the "Classic editor". */
  const [classic, setClassic] = useState(false)

  useEffect(() => {
    if (!showcase) return
    fetch(studioUrl('design', { check: '1' }), { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => setVisualOk(d?.enabled === true))
      .catch(() => {})
  }, [showcase])

  const pages: ListPage[] = useMemo(() => {
    const business = (label: string) => t('studio.build.businessPage', { page: pageName(t, label).toLowerCase() })
    return [
      ...plan.pages.filter(p => p.enabled).map(p => ({ key: p.key, label: p.audience === 'business' && !p.label.toLowerCase().includes('business') ? business(p.label) : pageName(t, p.label), themed: false, chrome: CHROME.has(p.key) })),
      ...plan.themed.filter(p => !p.sharedWith).map(p => ({ key: `${p.audience}:${p.key}`, label: p.audience === 'business' ? business(p.label) : pageName(t, p.label), themed: true, chrome: false })),
    ]
  }, [plan, t])
  const failedSaved = new Set(s.progress?.failed ?? [])
  // A build running in the background (left for another step, in another tab, or the store's setup), followed from the
  // progress it saves every few seconds.
  const following = !streaming && s.status === 'building'
  const elsewhere = new Set(following ? pagesInProgress(s) : [])
  const stateOf = (key: string): PageState => live[key] ?? (s.pages[key] ? 'done' : failedSaved.has(key) ? 'failed' : elsewhere.has(key) ? 'building' : 'waiting')
  const sectionOf = (key: string) => section[key] ?? (following ? s.progress?.sections?.[key] : undefined)
  const building = streaming || s.status === 'building'
  const built = pages.filter(p => !p.themed && stateOf(p.key) === 'done').length
  const total = pages.filter(p => !p.themed).length
  const homeReady = stateOf(home) === 'done'
  const currentPage = pages.find(p => p.key === current)
  const canTweak = !building && !!currentPage && !currentPage.themed && stateOf(current) === 'done'
  const retriesOf = (key: string) => s.progress?.retries?.[key] ?? 0
  const failedPages = pages.filter(p => !p.themed && stateOf(p.key) === 'failed')
  const retryable = failedPages.filter(p => retriesOf(p.key) < FREE_RETRIES)
  const resumable = s.status === 'failed' && view.allowance.free === 'resume'

  const show = (key: string) => {
    setCurrent(key)
    setPicked(null)
  }

  const onEvent = useCallback(
    (event: string, data: any) => {
      if (event === 'start') setLive(Object.fromEntries((data.done as string[]).map(k => [k, 'done' as PageState])))
      else if (event === 'status') setMessage(text(data.message))
      else if (event === 'page') {
        setLive(l => ({ ...l, [data.key]: 'building' }))
        setMessage(t('studio.build.designingPage', { page: pageName(t, data.label) }))
      } else if (event === 'progress') {
        const e = data as StudioEvent
        if (e.type === 'section') setSection(x => ({ ...x, [e.page]: { index: e.index, total: e.total, label: e.label } }))
      } else if (event === 'page-done') {
        setLive(l => ({ ...l, [data.key]: 'done' }))
        setVersion(n => n + 1)
        if (!CHROME.has(data.key) && follow.current) setCurrent(data.key)
        charged(data.chargedInr)
      } else if (event === 'page-failed') {
        setLive(l => ({ ...l, [data.key]: 'failed' }))
        if (data.error) setMessage(text(data.error))
      } else if (event === 'catalog') setVersion(n => n + 1)
      else if (event === 'done') onView(data as StudioView)
      else if (event === 'error') {
        if (data.code === AI_UNAVAILABLE && onAiDown) onAiDown()
        else if (data.code === WALLET_LOW && onWalletLow) onWalletLow(new StudioError(data.error, 402, data.code, data))
        else showToast(data.error ? text(data.error) : t('studio.build.stopped'), 'error')
      }
    },
    [onView, showToast, onAiDown, onWalletLow, charged, t]
  )

  const priceInr = paid?.priceInr ?? null
  const startBuild = useCallback(async () => {
    setStreaming(true)
    setMessage(t('studio.build.gettingStarted'))
    try {
      await studioStream('generate', priceInr !== null ? { expect: 'paid', priceInr } : {}, onEvent)
    } catch (e) {
      report(e)
    } finally {
      setStreaming(false)
      setMessage(null)
      setVersion(n => n + 1)
      await refresh()
    }
  }, [onEvent, refresh, report, priceInr, t])

  useEffect(() => {
    if (autoStart && !started.current) {
      started.current = true
      void startBuild()
    }
  }, [autoStart, startBuild])

  // Following: the preview is drawn again when a page is finished, and moves to it unless the owner picked a page.
  const refreshNow = useRef(refresh)
  refreshNow.current = refresh
  const pagesNow = useRef(s.pages)
  pagesNow.current = s.pages
  useEffect(() => {
    if (!following) return
    setLive({})
    const seen = new Set(Object.keys(pagesNow.current ?? {}))
    let stop = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      const vs = (await refreshNow.current())?.session
      if (stop) return
      const fresh = newlyFinished(seen, vs)
      if (fresh.length) {
        setVersion(n => n + 1)
        const latest = newestPage(vs, fresh)
        if (latest && follow.current) setCurrent(latest)
      }
      if (!vs || vs.status === 'building') timer = setTimeout(tick, FOLLOW_MS)
    }
    timer = setTimeout(tick, FOLLOW_MS)
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [following])
  // Once it ends, drawn once more (the product photos come last).
  const wasFollowing = useRef(following)
  useEffect(() => {
    if (wasFollowing.current && !following) setVersion(n => n + 1)
    wasFollowing.current = following
  }, [following])

  async function tweak() {
    if (!picked || instruction.trim().length < 3) return
    setWorking('tweak')
    try {
      const charge = chargeFor(correctionUnits.tweak)
      const v = await studioPost<StudioView & { chargedInr?: number }>('tweak', { page: picked.page, blockId: picked.blockId, instruction: instruction.trim(), ...(charge ? { priceInr: fixInr } : {}) })
      onView(v)
      setInstruction('')
      setVersion(n => n + 1)
      // The section's code changed: read its words and pictures again.
      setPicked(p => (p ? { ...p } : p))
      showToast(Number(v.chargedInr) > 0 ? t('studio.build.changedCharged', { section: picked.label, price: rupees(Number(v.chargedInr)) }) : t('studio.build.changed', { section: picked.label }), 'success')
    } catch (e) {
      report(e)
    } finally {
      setWorking(null)
    }
  }

  async function rebuild() {
    if (!currentPage || currentPage.themed) return
    const units = correctionUnits.page
    const charge = showcase ? 0 : chargeFor(units)
    const free = Math.min(units, correctionsLeft)
    const ask = paid
      ? { title: t('studio.build.redesignTitle'), message: t('studio.build.redesignPaid', { price: rupees(paid.priceInr) }), confirmLabel: t('studio.build.designAgainPrice', { price: rupees(paid.priceInr) }) }
      : showcase
        ? { title: t('studio.build.firstDesignTitle'), message: t('studio.build.firstDesignMessage'), confirmLabel: t('studio.build.firstDesignConfirm') }
        : charge
          ? {
              title: t('studio.build.againTitle', { page: currentPage.label }),
              message: free
                ? t('studio.build.chargeSomeFree', { units, free, price: rupees(fixInr), total: rupees(charge) })
                : t('studio.build.chargeAll', { units, price: rupees(fixInr), total: rupees(charge) }),
              confirmLabel: t('studio.build.designAgainPrice', { price: rupees(charge) }),
            }
          : { title: t('studio.build.againTitle', { page: currentPage.label }), message: t('studio.build.countsFree', { units }), confirmLabel: t('studio.build.designAgain') }
    // Changed by hand in the visual editor: say so, then offer to keep the owner's words in the new design.
    const edited = visualOk && !!s.pages[current]?.edited
    if (!(await confirm(edited ? { ...ask, message: t('studio.build.handEdits', { message: ask.message }) } : ask))) return
    if (edited) {
      const keep = await confirm({
        title: t('studio.build.keepTitle'),
        message: t('studio.build.keepMessage'),
        confirmLabel: t('studio.build.keepConfirm'),
        cancelLabel: t('studio.build.keepCancel'),
      })
      const ok = await fetch(studioUrl('design/keep-words'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page: current, keep }) }).then(r => r.ok, () => false)
      if (!ok) return showToast(t('studio.build.choiceFailed'), 'error')
    }
    setWorking('rebuild')
    setPicked(null)
    try {
      await studioStream('regenerate-page', { page: current, ...(paid ? { expect: 'paid', priceInr: paid.priceInr } : charge ? { priceInr: fixInr } : {}) }, (event, data) => {
        if (event === 'progress' && data.type === 'section') setMessage(t('studio.build.writing', { section: data.label, index: data.index + 1, total: data.total }))
        else if (event === 'page-done') charged(data.chargedInr)
        else if (event === 'page-failed') showToast(data.error ? text(data.error) : t('studio.build.againFailed'), 'error')
        else if (event === 'error') onEvent(event, data)
        else if (event === 'done') onView(data as StudioView)
      })
    } catch (e) {
      report(e)
    } finally {
      setWorking(null)
      setMessage(null)
      setVersion(n => n + 1)
    }
  }

  // Failed pages tried again one by one, free (they don't count against the day's changes).
  async function retry(keys: string[]) {
    if (!keys.length) return
    setWorking('retry')
    setPicked(null)
    for (const key of keys) {
      setLive(l => ({ ...l, [key]: 'building' }))
      const label = pages.find(p => p.key === key)?.label
      setMessage(label ? t('studio.build.tryingPage', { page: label }) : t('studio.build.tryingThePage'))
      let stop = false
      try {
        await studioStream('regenerate-page', { page: key, retry: true }, (event, data) => {
          if (event === 'progress' && data.type === 'section') setSection(x => ({ ...x, [key]: { index: data.index, total: data.total, label: data.label } }))
          else if (event === 'page-done') {
            setLive(l => ({ ...l, [key]: 'done' }))
            setVersion(n => n + 1)
            if (!CHROME.has(key)) setCurrent(key)
          } else if (event === 'page-failed') {
            setLive(l => ({ ...l, [key]: 'failed' }))
            showToast(data.error ? text(data.error) : t('studio.build.thisTimeFailed'), 'error')
          } else if (event === 'done') onView(data as StudioView)
        })
      } catch (e) {
        setLive(l => ({ ...l, [key]: 'failed' }))
        report(e)
        stop = isAiDown(e) || /budget|retried twice/i.test((e as Error).message)
      }
      if (stop) break
    }
    setWorking(null)
    setMessage(null)
    setVersion(n => n + 1)
    await refresh()
  }

  // The product photos again, when the image service was down during the build.
  async function addPhotos() {
    setWorking('pictures')
    setMessage(t('studio.build.makingPhotos'))
    try {
      onView(await studioPost<StudioView>('pictures', {}))
      showToast(t('studio.build.photosAdded'), 'success')
    } catch (e) {
      showToast(studioErrorText(t, (e as Error).message), 'error')
    } finally {
      setWorking(null)
      setMessage(null)
      setVersion(n => n + 1)
    }
  }

  // ── Arranging by hand: free, no AI, not while a build runs ──────────────────────────────────────
  const outlineOf = (key: string) => (s.pages[key]?.sections ?? []) as OutlineSection[]
  const sections = useMemo(() => {
    const list = outlineOf(current)
    if (order?.page !== current) return list
    const byId = new Map(list.map(x => [x.id, x]))
    return order.ids.map(id => byId.get(id)).filter((x): x is OutlineSection => !!x)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.pages, current, order])
  const canArrange = !building && !working && !editing && !!currentPage && !currentPage.themed && stateOf(current) === 'done'

  const edit = useCallback(
    async (body: Record<string, unknown>, done?: string): Promise<EditView | null> => {
      setEditing(true)
      try {
        const v = await studioPost<EditView>('edit', { page: current, ...body })
        onView(v)
        setVersion(n => n + 1)
        if (v.literals && pickedId.current === body.blockId) setLiterals(v.literals)
        if (done) showToast(done, 'success')
        return v
      } catch (e) {
        showToast(studioErrorText(t, (e as Error).message), 'error')
        return null
      } finally {
        setEditing(false)
        setOrder(null)
      }
    },
    [current, onView, showToast, t]
  )

  const moveSection = (page: string, id: string, before: string | null, ids?: string[]) => {
    if (!canArrange) return showToast(building ? t('studio.build.waitBuild') : t('studio.build.waitChange'), 'error')
    if (ids) setOrder({ page, ids })
    void edit({ page, op: 'move', blockId: id, before })
  }
  const hideSection = (x: OutlineSection) => void edit({ op: 'hide', blockId: x.id, hidden: !x.hidden }, x.hidden ? t('studio.build.showsAgain', { section: x.label }) : t('studio.build.isHidden', { section: x.label }))
  const duplicateSection = async (x: OutlineSection) => {
    const v = await edit({ op: 'duplicate', blockId: x.id }, t('studio.build.copied', { section: x.label }))
    const list = (v?.session?.pages[current]?.sections ?? []) as OutlineSection[]
    const copy = list[list.findIndex(y => y.id === x.id) + 1]
    if (copy) {
      setOpenedFrom(null)
      setPicked({ page: current, blockId: copy.id, label: copy.label })
    }
  }
  const deleteSection = async (x: OutlineSection) => {
    const ok = await confirm({ title: t('studio.build.deleteTitle', { section: x.label }), message: t('studio.build.deleteMessage'), confirmLabel: t('studio.build.delete'), variant: 'danger' })
    if (!ok) return
    if (await edit({ op: 'delete', blockId: x.id }, t('studio.build.deleted', { section: x.label }))) setPicked(p => (p?.blockId === x.id ? null : p))
  }

  // The picked section's words, links and pictures.
  useEffect(() => {
    setLiterals(null)
    if (!picked) return
    let stop = false
    fetch(studioUrl('edit', { page: picked.page, blockId: picked.blockId }), { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { literals: [] }))
      .then((d: { literals?: CodeLiteral[] }) => !stop && setLiterals(d.literals ?? []))
      .catch(() => !stop && setLiterals([]))
    return () => {
      stop = true
    }
  }, [picked])
  const commitContent = (e: LiteralEdit, credit?: unknown) => {
    if (!picked) return
    if (building || working || editing) return showToast(building ? t('studio.build.waitBuild') : t('studio.build.waitChange'), 'error')
    void edit({ page: picked.page, op: 'content', blockId: picked.blockId, edits: [e], ...(credit ? { credit } : {}) }, t('studio.build.saved'))
  }
  const showOutline = homeReady && !!currentPage && !currentPage.themed && stateOf(current) === 'done'

  // The preview shows move handles while arranging is possible, and its drops arrive here.
  const visualFirst = showcase && visualOk
  const arrange = canArrange && !picking && (!visualFirst || classic)
  const takesPictures = showcase && !!pictures && !building && !working
  const [spot, setSpot] = useState<PickedSpot | null>(null)
  // Where the page stood before it was drawn again with a new picture.
  const scrollBack = useRef<number | null>(null)
  const latest = useRef({ arrange, move: moveSection, outlineOf, showcase, takesPictures })
  latest.current = { arrange, move: moveSection, outlineOf, showcase, takesPictures }
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const w = previewWindow(root.current)
      if (!w || e.source !== w || e.origin !== window.location.origin || e.data?.type !== 'studio-preview') return
      const d = e.data
      if (d.event === 'ready') {
        w.postMessage({ type: 'studio-preview', arrange: latest.current.arrange, pictures: latest.current.takesPictures }, window.location.origin)
        if (latest.current.showcase) setUnfilled(unfilledIn(w))
        if (scrollBack.current !== null) w.scrollTo({ top: scrollBack.current, behavior: 'instant' })
        scrollBack.current = null
      } else if (d.event === 'picture') {
        if (latest.current.takesPictures) setSpot(spotIn(d))
      } else if (d.event === 'move' && typeof d.page === 'string' && typeof d.blockId === 'string' && typeof d.target === 'string') {
        const now = latest.current.outlineOf(d.page).map(x => x.id)
        const rest = now.filter(id => id !== d.blockId)
        const at = rest.indexOf(d.target)
        if (at < 0) return
        const cut = d.place === 'before' ? at : at + 1
        const ids = [...rest.slice(0, cut), d.blockId, ...rest.slice(cut)]
        if (ids.join() !== now.join()) latest.current.move(d.page, d.blockId, rest[cut] ?? null, ids)
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])
  useEffect(() => {
    previewWindow(root.current)?.postMessage({ type: 'studio-preview', arrange, pictures: takesPictures }, window.location.origin)
  }, [arrange, takesPictures, version])

  // Details or pictures saved since the preview was drawn: it draws them once it is on screen.
  const savedShown = useRef(pictures?.saved ?? 0)
  const savedNow = pictures?.saved ?? 0
  const previewShown = !!pictures?.shown
  useEffect(() => {
    if (!previewShown || savedShown.current === savedNow) return
    savedShown.current = savedNow
    scrollBack.current = previewWindow(root.current)?.scrollY ?? null
    setVersion(n => n + 1)
  }, [previewShown, savedNow])

  // A Showcase has no page list (one page): its section progress shows in the status line, the bar and the preview.
  const homeSec = stateOf(home) === 'building' ? sectionOf(home) : undefined
  const pageSec = showcase ? homeSec : undefined
  const followPage = following ? pages.find(p => p.key === (s.progress?.page && elsewhere.has(s.progress.page) ? s.progress.page : [...elsewhere][0])) : undefined
  const followNote = followPage
    ? t('studio.build.designingPage', { page: followPage.label })
    : following && s.progress?.message && SERVER_TEXT_KEYS[s.progress.message]
      ? text(s.progress.message)
      : null
  const overlay = working ? (
    <span className="inline-flex max-w-full items-center gap-2 rounded-full bg-surface-elevated px-4 py-2 text-sm font-medium text-foreground shadow">
      <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> {working === 'tweak' ? t('studio.build.makingChange') : message ?? (working === 'retry' ? t('studio.build.tryingAgain') : t('studio.build.designingAgain'))}
    </span>
  ) : !homeReady ? (
    building ? (
      <PageAssembling progress={homeSec ? homeSec.index / Math.max(1, homeSec.total) : 0}>
        <Loader2 className="h-5 w-5 animate-spin org-burgundy-text" />
        {showcase ? t('studio.build.pageAppears') : t('studio.build.homeAppears')}
      </PageAssembling>
    ) : (
      <span className="inline-flex flex-col items-center gap-2 text-center text-sm text-foreground-secondary">
        <Circle className="h-5 w-5" />
        {t('studio.build.nothingYet')}
      </span>
    )
  ) : undefined

  const icon = (p: ListPage) => {
    if (p.themed) return <Paintbrush className="h-3.5 w-3.5 text-foreground-muted" />
    const st = stateOf(p.key)
    if (st === 'done') return <Check className="h-3.5 w-3.5 org-sage-text" strokeWidth={3} />
    if (st === 'building') return <Loader2 className="h-3.5 w-3.5 animate-spin org-brown" />
    if (st === 'failed') return <AlertCircle className="h-3.5 w-3.5 text-red-700" />
    return <Circle className="h-3 w-3 text-foreground-muted" />
  }

  const viewable = (p: ListPage) => p.themed ? homeReady : stateOf(p.key) === 'done'

  if (visual && showcase && homeReady && !building)
    return (
      <VisualStudio
        session={s}
        allowance={view.allowance}
        pictures={pictures}
        onClose={() => {
          setVisual(false)
          setPicked(null)
          void refresh()
          setVersion(v => v + 1)
        }}
      />
    )

  return (
    <div ref={root}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-foreground">
            {building ? t('studio.build.buildingTitle', { built, total }) : s.status === 'ready' ? t('studio.build.ready') : built ? t('studio.build.builtCount', { built, total }) : t('studio.yourSite')}
          </div>
          <div className="mt-0.5 text-xs text-foreground-secondary" aria-live="polite">
            {building
              ? pageSec
                ? t('studio.build.progressLine', { message: message ?? followNote ?? t('studio.build.working'), section: pageSec.label, index: pageSec.index + 1, total: pageSec.total })
                : message ?? followNote ?? t('studio.build.working')
              : s.status === 'ready' ? freeNote : text(s.error ?? '')}
          </div>
        </div>
        <DeviceToggle value={device} onChange={setDevice} />
      </div>
      {building && (
        <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
          <div className="h-full rounded-full transition-[width] duration-700" style={{ backgroundImage: PROGRESS_FILL, width: `${Math.max(4, (pageSec ? pageSec.index / Math.max(1, pageSec.total) : built / Math.max(1, total)) * 100)}%` }} />
        </div>
      )}

      {building && onContinue && (
        <div className={`${noteCls} mb-4 flex flex-wrap items-center justify-between gap-3 org-sand`} role="status">
          <span className="min-w-0 text-foreground-secondary">
            {t('studio.live.carryOn')}
          </span>
          <button type="button" onClick={onContinue} className={primaryBtn}>
            {t('studio.build.continueRegistration')}
          </button>
        </div>
      )}

      {!aiDown && !building && !working && (resumable || failedPages.length > 0) && (
        <div className={`${noteCls} mb-4 flex flex-wrap items-center justify-between gap-3 org-peach`} role="status">
          <span className="min-w-0 break-words org-brown">
            {resumable
              ? text(s.error ?? t('studio.build.resumeNote'))
              : retryable.length
                ? failedPages.length === 1
                  ? t('studio.build.oneFailed', { page: failedPages[0].label })
                  : t('studio.build.manyFailed', { count: failedPages.length })
                : t('studio.build.twoTries')}
          </span>
          {resumable ? (
            <button type="button" onClick={() => void startBuild()} className={primaryBtn}>
              <Sparkles className="h-4 w-4" /> {t('studio.build.continueBuilding')}
            </button>
          ) : retryable.length ? (
            <button type="button" onClick={() => void retry(retryable.map(p => p.key))} className={primaryBtn}>
              <RefreshCw className="h-4 w-4" /> {retryable.length === 1 ? t('studio.build.tryAgain') : t('studio.build.tryPages', { count: retryable.length })}
            </button>
          ) : null}
        </div>
      )}

      {!building && !working && s.status === 'ready' && s.hasCatalog && !view.allowance.afterPayment && !view.allowance.payFirst && (!s.hasPictures || !!s.missingPictures) && (
        <div className={`${noteCls} mb-4 flex flex-wrap items-center justify-between gap-3 org-sand`} role="status">
          <span className="min-w-0 text-foreground-secondary">
            {s.hasPictures && s.missingPictures
              ? s.progress?.pictures?.error
                ? t('studio.build.missingPhotosService', { count: s.missingPictures })
                : t('studio.build.missingPhotos', { count: s.missingPictures })
              : s.progress?.pictures?.error
                ? t('studio.build.noPhotosService')
                : t('studio.build.noPhotos')}
          </span>
          <button type="button" onClick={() => void addPhotos()} className={secondaryBtn}>
            <ImageIcon className="h-4 w-4" /> {t('studio.build.addPhotos')}
          </button>
        </div>
      )}

      {/* On desktop the page list and the preview scroll on their own, so the preview stays in view. A Showcase's one
          page needs no list: the preview takes its width. */}
      <div className={`grid grid-cols-1 gap-4 lg:h-[clamp(32rem,calc(100dvh-14rem),52rem)] ${showcase ? '' : 'lg:grid-cols-[15rem_minmax(0,1fr)]'}`}>
        <nav hidden={showcase} aria-label={t('studio.phase.plan')} className="max-lg:-mx-1 max-lg:overflow-x-auto ecom-scroll-x lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pe-1 ecom-scroll-y">
          <ul className="flex gap-1.5 px-1 lg:flex-col lg:gap-0.5 lg:px-0">
            {pages.map(p => {
              const on = p.key === current
              const st = stateOf(p.key)
              const sec = st === 'building' ? sectionOf(p.key) : undefined
              return (
                <li key={p.key} className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      follow.current = false
                      show(p.key)
                    }}
                    disabled={!viewable(p)}
                    aria-current={on ? 'page' : undefined}
                    className={`ecom-focus flex w-full items-center gap-2 rounded-xl px-3 py-2 max-md:min-h-control text-start text-sm transition-colors disabled:cursor-default ${on ? 'ecom-current font-semibold text-foreground' : viewable(p) ? 'text-foreground-secondary ecom-hover hover:text-foreground' : 'text-foreground-muted'} max-lg:whitespace-nowrap max-lg:border max-lg:border-border-default`}
                  >
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center">{icon(p)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{p.label}</span>
                      {sec && <span className="block truncate text-[11px] font-normal text-foreground-muted">{t('studio.build.sectionProgress', { section: sec.label, index: sec.index + 1, total: sec.total })}</span>}
                    </span>
                    {p.themed && <span className="shrink-0 rounded-full bg-surface-secondary px-1.5 py-0.5 text-[10px] font-medium text-foreground-muted max-lg:hidden">{t('studio.build.themedBadge')}</span>}
                  </button>
                  {!aiDown && st === 'failed' && !building && !working && retriesOf(p.key) < FREE_RETRIES && (
                    <button
                      type="button"
                      onClick={() => void retry([p.key])}
                      aria-label={t('studio.build.tryPage', { page: p.label })}
                      title={t('studio.build.tryFree')}
                      className="ecom-focus shrink-0 rounded-full p-1.5 text-foreground-muted ecom-hover hover:text-foreground max-md:grid max-md:size-control max-md:place-items-center"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </nav>

        <div className="min-w-0 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pe-1 ecom-scroll-y">
          {homeReady && !building && !aiDown && (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              {visualFirst && (
                <button type="button" onClick={() => setVisual(true)} disabled={!!working || editing} className={`${primaryBtn} px-4 py-2 max-md:min-h-control`} title={t('studio.build.editOnPageHint')}>
                  <WandSparkles className="h-4 w-4" /> {t('studio.build.editOnPage')}
                </button>
              )}
              <button type="button" onClick={() => { setPicking(p => !p); setPicked(null) }} disabled={!canTweak || !!working} aria-pressed={picking} className={picking ? `${primaryBtn} px-4 py-2 max-md:min-h-control` : `${secondaryBtn} px-4 py-2 max-md:min-h-control`}>
                <MousePointerClick className="h-4 w-4" /> {picking ? t('studio.build.clickSection') : t('studio.build.changeSection')}
              </button>
              {/* A Showcase's design is free once, then a redesign from the wallet: neither spends the day's changes. */}
              <button type="button" onClick={rebuild} disabled={!canTweak || !!working} className={`${ghostBtn} px-3 py-2 max-md:min-h-control`}>
                <RefreshCw className="h-4 w-4" />{' '}
                {paid
                  ? t('studio.build.pageAgainPrice', { price: rupees(paid.priceInr) })
                  : showcase
                    ? t('studio.build.pageAgainFree')
                    : chargeFor(correctionUnits.page)
                      ? t('studio.build.pageAgainPrice', { price: rupees(chargeFor(correctionUnits.page)) })
                      : t('studio.build.pageAgain')}
              </button>
              {visualFirst && showOutline && (
                <button type="button" onClick={() => setClassic(c => !c)} aria-pressed={classic} className={`${ghostBtn} px-3 py-2 max-md:min-h-control`} title={t('studio.build.classicHint')}>
                  <ListOrdered className="h-4 w-4" /> {t('studio.build.classic')}
                </button>
              )}
              {currentPage?.themed && <span className="text-xs text-foreground-muted">{t('studio.build.themedNote')}</span>}
            </div>
          )}
          <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_16rem] xl:items-start xl:gap-4">
          <div className="min-w-0">
          <StudioPreview
            sessionId={s.id}
            page={current}
            device={device}
            version={version}
            picking={picking && canTweak}
            picked={picked}
            onPick={p => {
              setOpenedFrom('preview')
              setPicked(p)
              setPicking(false)
            }}
            onOpenPage={key => {
              const p = pages.find(x => x.key === key)
              if (p && viewable(p)) {
                follow.current = false
                show(key)
              }
            }}
            overlay={overlay}
          />
          {picked && !aiDown && (
            <form
              noValidate
              className="mt-3 rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated p-4"
              onSubmit={e => {
                e.preventDefault()
                void tweak()
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="studio-tweak" className="min-w-0 text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
                  {t('studio.build.changeTitle', { section: picked.label })}
                </label>
                <button type="button" onClick={() => setPicked(null)} aria-label={t('studio.build.cancel')} className="ecom-focus shrink-0 rounded-full p-1 text-foreground-muted ecom-hover hover:text-foreground max-md:grid max-md:size-control max-md:place-items-center">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <textarea
                id="studio-tweak"
                className={`${fieldInput} mt-2 min-h-20`}
                maxLength={600}
                autoFocus={openedFrom !== 'list'}
                value={instruction}
                onChange={e => setInstruction(e.target.value)}
                placeholder={t('studio.build.tweakPlaceholder')}
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-foreground-muted">{freeNote}</span>
                <button type="submit" disabled={!!working || instruction.trim().length < 3} className={primaryBtn}>
                  {working === 'tweak' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} {chargeFor(correctionUnits.tweak) ? t('studio.build.applyPrice', { price: rupees(chargeFor(correctionUnits.tweak)) }) : t('studio.build.apply')}
                </button>
              </div>
            </form>
          )}
          </div>
          {showOutline && (!visualFirst || classic) && (
            // On wide screens it stays beside the preview and scrolls on its own, so Back is always in reach.
            <aside
              aria-label={t('studio.build.sectionsTitle')}
              className="mt-4 xl:sticky xl:top-0 xl:-ms-1 xl:mt-0 xl:max-h-[calc(clamp(32rem,calc(100dvh-14rem),52rem)-3.5rem)] xl:overflow-y-auto xl:overflow-x-hidden xl:overscroll-contain xl:px-1 ecom-scroll-y"
            >
              <StepSlide index={picked && openedFrom ? 1 : 0} room="-mx-1 px-1">
                {picked && openedFrom ? (
                  <div className="rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated">
                    <div className="flex items-center justify-between gap-2 rounded-t-2xl border-b border-border-default bg-surface-elevated px-2 py-1.5 lg:sticky lg:top-0 lg:z-10">
                      <button
                        type="button"
                        autoFocus={openedFrom === 'list'}
                        onClick={() => {
                          returnTo.current = picked.blockId
                          setPicked(null)
                        }}
                        className="ecom-focus inline-flex min-w-0 items-center gap-1.5 rounded-full px-2 py-1 max-md:min-h-control text-sm font-medium text-foreground ecom-hover"
                      >
                        <ArrowLeft className="h-4 w-4 shrink-0" /> {t('studio.build.allSections')}
                      </button>
                      {editing && <Loader2 className="me-1 h-3.5 w-3.5 shrink-0 animate-spin text-foreground-muted" aria-label={t('studio.build.saving')} />}
                    </div>
                    <div className="p-3">
                      <h3 className="mb-3 text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{t('studio.build.wordsTitle', { section: picked.label })}</h3>
                      <CodeContentFields
                        literals={literals}
                        disabled={building || !!working || editing}
                        onCommit={e => commitContent(e)}
                        inputClass={fieldInput}
                        renderImage={
                          pictures &&
                          (p => (
                            <>
                              <span className="mb-1 block text-xs font-medium text-foreground-secondary">{p.literal.label}</span>
                              <ImageField value={p.literal.value || null} onChange={u => u && p.onCommit(u)} onPicture={x => commitContent({ id: p.literal.id, from: p.literal.value, to: x.image }, x.credit)} subject={pictures.spot('page:0')?.subject} kind="work" label={t('studio.visual.upload')} siteId={pictures.siteId} />
                            </>
                          ))
                        }
                      />
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-foreground">{t('studio.build.sectionsTitle')}</h3>
                      {editing && <Loader2 className="h-3.5 w-3.5 animate-spin text-foreground-muted" aria-label={t('studio.build.saving')} />}
                    </div>
                    <SectionList
                      sections={sections}
                      disabled={!canArrange}
                      picked={picked?.page === current ? picked.blockId : null}
                      unfilled={unfilled}
                      returnTo={returnTo}
                      onSelect={x => {
                        setOpenedFrom('list')
                        setPicked({ page: current, blockId: x.id, label: x.label })
                        setPicking(false)
                      }}
                      onMove={(id, before, ids) => moveSection(current, id, before, ids)}
                      onHide={hideSection}
                      onDuplicate={x => void duplicateSection(x)}
                      onDelete={x => void deleteSection(x)}
                    />
                    {sections.some(x => !x.hidden && unfilled.has(x.id)) && (
                      <p className="mt-2 text-xs text-foreground-muted">{t('studio.build.unfilledNote')}</p>
                    )}
                    <p className="mt-2 text-xs text-foreground-muted">{t('studio.build.dragNote')}</p>
                  </div>
                )}
              </StepSlide>
            </aside>
          )}
          </div>
        </div>
      </div>

      {!showcase && !building && !streaming && s.status !== 'ready' && s.status !== 'failed' && !built && view.allowance.free === 'used' && (
        <p className={`${noteCls} mt-4 org-chrome text-foreground-secondary`}>
          {paidDesign ? t('studio.paidUsed') : t('studio.freeUsed')}
        </p>
      )}
      {s.status === 'ready' && !showcase && (
        <div className={`${noteCls} mt-4 org-sage org-sage-text`}>
          {t('studio.build.savedWithApplication')}
        </div>
      )}
      {!building && !homeReady && (
        <div className="mt-4">
          <button type="button" onClick={onBack} className={ghostBtn}>
            <ArrowLeft className="h-4 w-4" /> {t('studio.phase.direction')}
          </button>
        </div>
      )}
      {spot && pictures && <SpotDialog desk={pictures} at={spot} onClose={() => setSpot(null)} onPlaced={() => showToast(t('showcase.picture.placed'), 'success')} />}
    </div>
  )
}
