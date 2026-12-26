'use client'

import { createContext, Fragment, useContext, useId, useState, type CSSProperties, type FC, type MouseEvent, type ReactNode } from 'react'
import { createComponentImplementation } from '@a2ui/react'
import { useTranslations } from 'next-intl'
import { Catalog, createFunctionImplementation } from '@a2ui/web_core/catalog'
import {
  AudioPlayerApi, BASIC_FUNCTIONS, ButtonApi, CardApi, CheckBoxApi, ChoicePickerApi, ColumnApi, DateTimeInputApi, DividerApi,
  IconApi, ImageApi, ListApi, ModalApi, OpenUrlApi, RowApi, SliderApi, TabsApi, TextApi, TextFieldApi, VideoApi,
} from '@a2ui/web_core/catalogs/basic/v1'
import {
  ArrowLeft, ArrowRight, Bell, BellOff, Calendar, CalendarDays, Camera, Check, CircleAlert, CircleHelp, CircleUser, CreditCard,
  Download, Ellipsis, EllipsisVertical, Eye, EyeOff, FastForward, Folder, Heart, HeartOff, House, Image as ImageIcon, Info, Lock,
  LockOpen, Mail, MapPin, Menu, Paperclip, Pause, Pencil, Phone, Play, Plus, Printer, RefreshCw, Rewind, Search, Send, Settings,
  Share2, ShoppingCart, SkipBack, SkipForward, Square, Star, StarHalf, StarOff, Trash2, TriangleAlert, Upload, User, Volume1,
  Volume2, VolumeOff, VolumeX, X, type LucideIcon,
} from 'lucide-react'
import DatePicker from '@/components/ui/DatePicker'
import DateTimePicker from '@/components/ui/DateTimePicker'
import TimeSelect from '@/components/admin/TimeSelect'
import { useTrustedMedia } from '@/contexts/TrustedMediaContext'
import { A2UI_CATALOG_ID, safeLinkUrl, type Hints } from '@/lib/admin-agent/a2ui/protocol'
import { ap } from '@/lib/shared/admin-path'
import { Dialog } from '../../kit/dialog'
import { badgeCls } from '../../kit/tones'
import { KIT_TONE, TEXT_TONE, toneOf } from '../format'
import SimpleMarkdown from './markdown'

// The A2UI basic catalog drawn with the admin kit: the official component and function schemas,
// our own React views. Props arrive resolved (bindings, actions, checks) from the library.

interface ViewProps {
  props: any
  buildChild: (id: string, basePath?: string) => ReactNode
  context: any
  metadata?: unknown
  accessibilityRef?: (element: Element | null) => void
}

/** True inside a Button, where text takes the button's colour and size. */
const InButton = createContext(false)
/** True inside a table List, where Rows keep their columns instead of wrapping. */
const InTable = createContext(false)
/** True directly under a compare Row, whose Cards sit side by side and wrap when narrow. */
const InCompare = createContext(false)
/** True once a picker or form on this surface has been answered. */
export const Locked = createContext(false)

export const ANSWER_EVENTS = new Set(['pick_option', 'submit_form'])

const hintsOf = (metadata: unknown): Hints => ((metadata as any)?.extensions?.jeffi ?? {}) as Hints
const flexOf = (weight: unknown): CSSProperties | undefined =>
  typeof weight === 'number' && weight > 0 ? { flex: `${weight} ${weight} 0%`, minWidth: '6rem' } : undefined

const FIELD =
  'w-full rounded-lg border border-border-secondary bg-surface px-2 py-1.5 max-md:h-control text-base sm:text-xs text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500'
const LABEL = 'text-[11px] font-medium text-foreground-secondary [overflow-wrap:anywhere]'
const BUTTON = {
  primary:
    'inline-flex min-h-8 max-md:min-h-control items-center justify-center gap-1 rounded-lg bg-accent-500 px-3 py-1 text-xs font-semibold text-white hover:bg-accent-600 disabled:opacity-50',
  default:
    'inline-flex min-h-8 max-md:min-h-control items-center justify-center gap-1 rounded-lg border border-border-default bg-surface px-3 py-1 text-xs font-semibold text-foreground hover:bg-surface-secondary disabled:opacity-50',
  borderless:
    'inline-flex min-w-0 items-center gap-1 self-start text-start text-xs text-accent-600 dark:text-accent-400 hover:underline disabled:opacity-50',
}
const CARD_TONE: Record<string, string> = {
  info: 'border-blue-500/40 bg-blue-500/[0.04]',
  success: 'border-green-500/40 bg-green-500/[0.04]',
  warn: 'border-amber-500/40 bg-amber-500/[0.04]',
  danger: 'border-red-500/40 bg-red-500/[0.04]',
}
const JUSTIFY: Record<string, string> = {
  start: 'justify-start', center: 'justify-center', end: 'justify-end', stretch: 'justify-stretch',
  spaceBetween: 'justify-between', spaceAround: 'justify-around', spaceEvenly: 'justify-evenly',
}
const ALIGN: Record<string, string> = { start: 'items-start', center: 'items-center', end: 'items-end', stretch: 'items-stretch' }

// ── Navigation ───────────────────────────────────────────────────────────────

let appNavigator: ((path: string) => void) | null = null

/** How in-panel links open; set by the view that has the router. */
export function setAppNavigator(navigate: (path: string) => void) {
  appNavigator = navigate
}

/** openUrl, narrowed to the admin panel and https. */
export function openSafe(raw: unknown) {
  const url = safeLinkUrl(raw)
  if (!url) return
  if (url.startsWith('/')) appNavigator?.(url)
  else window.open(url, '_blank', 'noopener,noreferrer')
}

// ── Content ──────────────────────────────────────────────────────────────────

function TextView({ props, metadata }: ViewProps) {
  const inButton = useContext(InButton)
  const { tone, badge, progress } = hintsOf(metadata)
  const value = String(props.text ?? '')
  const caption = props.variant === 'caption'
  if (badge) {
    return (
      <span className={`${badgeCls(KIT_TONE[toneOf(tone)])} shrink-0 self-start`}>
        <SimpleMarkdown text={value} copy={false} />
      </span>
    )
  }
  const color = inButton ? '' : tone ? TEXT_TONE[toneOf(tone)] : caption ? 'text-foreground-muted' : 'text-foreground'
  const size = inButton ? '' : caption ? 'text-[11px]' : 'text-xs'
  const percent = typeof progress === 'number' ? Math.round(Math.min(1, Math.max(0, progress)) * 100) : null
  return (
    <span className={`block min-w-0 [overflow-wrap:anywhere] ${size} ${color}`} style={flexOf(props.weight)}>
      <SimpleMarkdown text={value} copy={!inButton} />
      {percent !== null && (
        <span role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={value} className="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-surface-secondary">
          <span className="block h-full bg-accent-500" style={{ width: `${percent}%` }} />
        </span>
      )}
    </span>
  )
}

const ICONS: Record<string, LucideIcon> = {
  accountCircle: CircleUser, add: Plus, arrowBack: ArrowLeft, arrowForward: ArrowRight, attachFile: Paperclip,
  calendarToday: Calendar, call: Phone, camera: Camera, check: Check, close: X, delete: Trash2, download: Download, edit: Pencil,
  event: CalendarDays, error: CircleAlert, fastForward: FastForward, favorite: Heart, favoriteOff: HeartOff, folder: Folder,
  help: CircleHelp, home: House, info: Info, locationOn: MapPin, lock: Lock, lockOpen: LockOpen, mail: Mail, menu: Menu,
  moreVert: EllipsisVertical, moreHoriz: Ellipsis, notificationsOff: BellOff, notifications: Bell, pause: Pause,
  payment: CreditCard, person: User, phone: Phone, photo: ImageIcon, play: Play, print: Printer, refresh: RefreshCw,
  rewind: Rewind, search: Search, send: Send, settings: Settings, share: Share2, shoppingCart: ShoppingCart,
  skipNext: SkipForward, skipPrevious: SkipBack, star: Star, starHalf: StarHalf, starOff: StarOff, stop: Square, upload: Upload,
  visibility: Eye, visibilityOff: EyeOff, volumeDown: Volume1, volumeMute: VolumeX, volumeOff: VolumeOff, volumeUp: Volume2,
  warning: TriangleAlert,
}

function IconView({ props, metadata }: ViewProps) {
  const { tone } = hintsOf(metadata)
  const cls = `h-4 w-4 shrink-0 ${tone ? TEXT_TONE[toneOf(tone)] : ''}`
  if (props.name && typeof props.name === 'object') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={cls}>
        <path d={String(props.name.svgPath ?? '')} />
      </svg>
    )
  }
  const Glyph = ICONS[String(props.name)] ?? CircleHelp
  return <Glyph className={cls} aria-hidden="true" />
}

const IMAGE_SIZE: Record<string, string> = {
  icon: 'h-6 w-6 shrink-0 rounded',
  avatar: 'h-10 w-10 shrink-0 rounded-full',
  smallFeature: 'h-14 w-14 shrink-0 rounded-lg',
  mediumFeature: 'h-32 w-full max-w-xs rounded-lg',
  largeFeature: 'h-56 w-full rounded-lg',
  header: 'h-24 w-full rounded-lg',
}
const FIT: Record<string, CSSProperties['objectFit']> = {
  contain: 'contain', cover: 'cover', fill: 'fill', none: 'none', scaleDown: 'scale-down',
}

// Media loads by itself, so only our own hosts are fetched (useTrustedMedia).
const notShown = (text: string) => <span className="text-xs text-foreground-muted">{text}</span>

// Inside a Button (a gallery tile) the image takes a fixed width: a percentage would grow with the picture.
const IMAGE_IN_BUTTON = 'h-32 w-40 max-w-full rounded-lg'

function ImageView({ props, accessibilityRef }: ViewProps) {
  const t = useTranslations('admin.core')
  const inButton = useContext(InButton)
  const url = useTrustedMedia()(props.url)
  const wide = ['mediumFeature', 'largeFeature', 'header'].includes(props.variant)
  const size = inButton && wide ? IMAGE_IN_BUTTON : (IMAGE_SIZE[props.variant] ?? IMAGE_SIZE.mediumFeature)
  if (!props.url) return null
  if (!url) {
    return (
      <span
        ref={accessibilityRef}
        role="img"
        aria-label={String(props.description || t('agent.imageNotShown'))}
        className={`flex items-center justify-center bg-surface-secondary text-foreground-muted ${size}`}
        style={flexOf(props.weight)}
      >
        <ImageIcon className="h-4 w-4" />
      </span>
    )
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={accessibilityRef}
      src={url}
      alt={String(props.description ?? '')}
      loading="lazy"
      referrerPolicy="no-referrer"
      className={`bg-surface-secondary ${size}`}
      style={{ objectFit: FIT[props.fit] ?? 'cover', ...flexOf(props.weight) }}
    />
  )
}

function VideoView({ props }: ViewProps) {
  const t = useTranslations('admin.core')
  const trusted = useTrustedMedia()
  const url = trusted(props.url)
  if (!url) return props.url ? notShown(t('agent.a2ui.mediaNotShown')) : null
  return (
    <video controls preload="metadata" src={url} poster={trusted(props.posterUrl) ?? undefined} className="w-full max-w-md rounded-lg" style={flexOf(props.weight)} />
  )
}

function AudioView({ props }: ViewProps) {
  const t = useTranslations('admin.core')
  const url = useTrustedMedia()(props.url)
  if (!url) return props.url ? notShown(t('agent.a2ui.mediaNotShown')) : null
  return (
    <div className="flex min-w-0 max-w-md flex-col gap-1" style={flexOf(props.weight)}>
      {props.description && <span className={LABEL}>{String(props.description)}</span>}
      <audio controls preload="none" src={url} aria-label={String(props.description || t('agent.a2ui.audio'))} className="w-full" />
    </div>
  )
}

// ── Layout ───────────────────────────────────────────────────────────────────

const childrenOf = (refs: unknown, buildChild: ViewProps['buildChild']) =>
  Array.isArray(refs)
    ? refs.map((ref: any, i) => (
        <Fragment key={typeof ref === 'string' ? ref : `${ref.id}:${ref.basePath}:${i}`}>
          {typeof ref === 'string' ? buildChild(ref) : buildChild(ref.id, ref.basePath)}
        </Fragment>
      ))
    : null

function RowView({ props, buildChild, metadata }: ViewProps) {
  const table = useContext(InTable)
  const Tag = useContext(InButton) ? 'span' : 'div'
  const compare = hintsOf(metadata).layout === 'compare'
  return (
    <Tag
      className={`flex min-w-0 flex-row gap-2 ${table ? 'flex-nowrap' : 'flex-wrap'} ${JUSTIFY[props.justify] ?? ''} ${ALIGN[props.align] ?? ''}`}
      style={flexOf(props.weight)}
    >
      <InCompare.Provider value={compare}>{childrenOf(props.children, buildChild)}</InCompare.Provider>
    </Tag>
  )
}

function ColumnView({ props, buildChild }: ViewProps) {
  const Tag = useContext(InButton) ? 'span' : 'div'
  return (
    <Tag className={`flex min-w-0 flex-col gap-1.5 ${JUSTIFY[props.justify] ?? ''} ${ALIGN[props.align] ?? ''}`} style={flexOf(props.weight)}>
      {childrenOf(props.children, buildChild)}
    </Tag>
  )
}

function ListView({ props, buildChild, metadata }: ViewProps) {
  const { layout } = hintsOf(metadata)
  const sideways = layout !== 'grid' && layout !== 'table' && props.direction === 'horizontal'
  const cls =
    layout === 'grid'
      ? 'grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(min(14rem,100%),1fr))]'
      : layout === 'table'
        ? 'flex flex-col gap-1 overflow-x-auto'
        : sideways
          ? `flex flex-row gap-2 overflow-x-auto snap-x snap-mandatory pb-1 ${ALIGN[props.align] ?? ''}`
          : `flex flex-col gap-1.5 ${ALIGN[props.align] ?? ''}`
  // Sideways items keep a fixed width and the list scrolls inside its box, never widening the page.
  const items = !sideways
    ? childrenOf(props.children, buildChild)
    : Array.isArray(props.children) &&
      props.children.map((ref: any, i: number) => (
        <div key={typeof ref === 'string' ? ref : `${ref.id}:${ref.basePath}:${i}`} className="w-40 shrink-0 snap-start">
          {typeof ref === 'string' ? buildChild(ref) : buildChild(ref.id, ref.basePath)}
        </div>
      ))
  return (
    <InTable.Provider value={layout === 'table'}>
      <div className={`min-w-0 max-w-full ${cls}`} style={flexOf(props.weight)}>
        {items}
      </div>
    </InTable.Provider>
  )
}

function CardView({ props, buildChild, metadata }: ViewProps) {
  const { tone } = hintsOf(metadata)
  const compare = useContext(InCompare)
  // Side by side while each column keeps 13rem; below that the next Card wraps under.
  const style = compare ? ({ flex: '1 1 13rem', minWidth: 'min(13rem, 100%)' } as CSSProperties) : flexOf(props.weight)
  return (
    <div className={`min-w-0 rounded-xl border p-2.5 ${CARD_TONE[tone ?? ''] ?? 'border-border-default bg-surface'}`} style={style}>
      <InCompare.Provider value={false}>{props.child ? buildChild(props.child) : null}</InCompare.Provider>
    </div>
  )
}

function DividerView({ props }: ViewProps) {
  return props.axis === 'vertical' ? (
    <span role="separator" aria-orientation="vertical" className="w-px self-stretch border-s border-border-default" />
  ) : (
    <hr className="w-full border-t border-border-default" />
  )
}

function TabsView({ props, buildChild }: ViewProps) {
  const [chosen, setChosen] = useState(0)
  const items: Array<{ title: string; child: string }> = Array.isArray(props.tabs) ? props.tabs : []
  const open = Math.min(chosen, items.length - 1)
  return (
    <div className="min-w-0" style={flexOf(props.weight)}>
      <div role="tablist" className="mb-2 flex gap-1 overflow-x-auto border-b border-border-default">
        {items.map((tab, i) => (
          <button
            key={i}
            type="button"
            role="tab"
            aria-selected={i === open}
            onClick={() => setChosen(i)}
            className={`min-h-8 max-md:min-h-control shrink-0 border-b-2 px-2 text-xs font-semibold ${
              i === open ? 'border-accent-500 text-foreground' : 'border-transparent text-foreground-muted hover:text-foreground'
            }`}
          >
            {String(tab.title ?? '')}
          </button>
        ))}
      </div>
      {items[open] && (
        <div role="tabpanel" key={open}>
          {buildChild(items[open].child)}
        </div>
      )}
    </div>
  )
}

function ModalView({ props, buildChild }: ViewProps) {
  const t = useTranslations('admin.core')
  const [open, setOpen] = useState(false)
  return (
    <>
      <span className="contents" onClickCapture={() => setOpen(true)}>
        {props.trigger ? buildChild(props.trigger) : null}
      </span>
      <Dialog open={open} onClose={() => setOpen(false)} title={t('agent.a2ui.details')} size="lg">
        <div className="min-w-0 text-xs">{open && props.content ? buildChild(props.content) : null}</div>
      </Dialog>
    </>
  )
}

// ── Actions and inputs ───────────────────────────────────────────────────────

const plainClick = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey

function ButtonView({ props, buildChild, context, accessibilityRef }: ViewProps) {
  const locked = useContext(Locked)
  const action = context.componentModel.properties.action as any
  const literal = action?.functionCall?.['@call'] === 'openUrl' ? action.functionCall.args?.url : null
  const link = safeLinkUrl(literal)
  const cls = BUTTON[props.variant as keyof typeof BUTTON] ?? BUTTON.default
  const child = <InButton.Provider value={true}>{props.child ? buildChild(props.child) : null}</InButton.Provider>

  // A fixed link stays a real link, so Cmd/Ctrl click still opens a new tab.
  if (link) {
    const external = link.startsWith('https:')
    return (
      <a
        ref={accessibilityRef}
        href={external ? link : ap(link)}
        target={external ? '_blank' : undefined}
        rel={external ? 'noopener noreferrer' : undefined}
        className={cls}
        style={flexOf(props.weight)}
        onClick={e => {
          e.stopPropagation()
          if (external || !plainClick(e)) return
          e.preventDefault()
          openSafe(link)
        }}
      >
        {child}
      </a>
    )
  }

  return (
    <button
      ref={accessibilityRef}
      type="button"
      disabled={props.isValid === false || (locked && ANSWER_EVENTS.has(action?.event?.name))}
      title={props.validationErrors?.[0]}
      onClick={() => props.action?.()}
      className={cls}
      style={flexOf(props.weight)}
    >
      {child}
    </button>
  )
}

const Errors = ({ list }: { list?: string[] }) =>
  list?.length ? <span className="text-[11px] text-red-600 dark:text-red-400">{list[0]}</span> : null

function TextFieldView({ props, accessibilityRef }: ViewProps) {
  const id = useId()
  const [touched, setTouched] = useState(false)
  const field = {
    id,
    ref: accessibilityRef,
    value: String(props.value ?? ''),
    placeholder: props.placeholder ? String(props.placeholder) : undefined,
    maxLength: 1500,
    onChange: (e: { target: { value: string } }) => props.setValue(e.target.value),
    onBlur: () => setTouched(true),
    className: FIELD,
  }
  return (
    <div className="flex min-w-0 flex-col gap-1" style={flexOf(props.weight)}>
      {props.label ? (
        <label htmlFor={id} className={LABEL}>
          {String(props.label)}
        </label>
      ) : null}
      {props.variant === 'longText' ? (
        <textarea rows={3} {...field} />
      ) : (
        <input type="text" inputMode={props.variant === 'number' ? 'decimal' : undefined} {...field} />
      )}
      <Errors list={touched ? props.validationErrors : undefined} />
    </div>
  )
}

function CheckBoxView({ props, accessibilityRef }: ViewProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1" style={flexOf(props.weight)}>
      <label className="flex min-h-8 max-md:min-h-11 items-center gap-2 text-xs text-foreground">
        <input ref={accessibilityRef} type="checkbox" checked={!!props.value} onChange={e => props.setValue(e.target.checked)} className="h-4 w-4 shrink-0 rounded border-border-secondary text-accent-500 focus:ring-accent-500" />
        <span className="min-w-0 [overflow-wrap:anywhere]">{String(props.label ?? '')}</span>
      </label>
      <Errors list={props.validationErrors} />
    </div>
  )
}

function ChoicePickerView({ props }: ViewProps) {
  const t = useTranslations('admin.core')
  const name = useId()
  const [filter, setFilter] = useState('')
  const [touched, setTouched] = useState(false)
  const selected: string[] = Array.isArray(props.value) ? props.value : []
  const many = props.variant === 'multipleSelection'
  const options: Array<{ label: string; value: string }> = Array.isArray(props.options) ? props.options : []
  const shown = filter ? options.filter(o => String(o.label).toLowerCase().includes(filter.toLowerCase())) : options
  const choose = (value: string) => {
    setTouched(true)
    props.setValue(!many ? [value] : selected.includes(value) ? selected.filter(v => v !== value) : [...selected, value])
  }
  return (
    <fieldset className="flex min-w-0 flex-col gap-1" style={flexOf(props.weight)}>
      {props.label && <legend className={`${LABEL} mb-1`}>{String(props.label)}</legend>}
      {props.filterable && (
        <input type="search" value={filter} onChange={e => setFilter(e.target.value)} placeholder={t('agent.a2ui.filter')} aria-label={t('agent.a2ui.filterOptions')} className={FIELD} />
      )}
      {props.displayStyle === 'chips' ? (
        <div className="flex flex-wrap gap-1">
          {shown.map(o => (
            <button
              key={o.value}
              type="button"
              aria-pressed={selected.includes(o.value)}
              onClick={() => choose(o.value)}
              className={`min-h-8 max-md:min-h-control max-w-full rounded-full border px-3 text-xs font-medium [overflow-wrap:anywhere] ${
                selected.includes(o.value) ? 'border-accent-500 bg-accent-500 text-white' : 'border-border-default bg-surface text-foreground'
              }`}
            >
              {String(o.label)}
            </button>
          ))}
        </div>
      ) : (
        <div className="flex max-h-60 flex-col overflow-y-auto">
          {shown.map(o => (
            <label key={o.value} className="flex min-h-8 max-md:min-h-11 cursor-pointer items-center gap-2 rounded-md px-1 text-xs text-foreground hover:bg-surface-secondary">
              <input
                type={many ? 'checkbox' : 'radio'}
                name={name}
                checked={selected.includes(o.value)}
                onChange={() => choose(o.value)}
                className="h-4 w-4 shrink-0 border-border-secondary text-accent-500 focus:ring-accent-500"
              />
              <span className="min-w-0 [overflow-wrap:anywhere]">{String(o.label)}</span>
            </label>
          ))}
        </div>
      )}
      <Errors list={touched ? props.validationErrors : undefined} />
    </fieldset>
  )
}

function SliderView({ props, accessibilityRef }: ViewProps) {
  const id = useId()
  const min = Number(props.min ?? 0)
  const max = Number(props.max ?? 100)
  const value = Number(props.value ?? min)
  return (
    <div className="flex min-w-0 flex-col gap-1" style={flexOf(props.weight)}>
      <div className="flex justify-between gap-2">
        {props.label ? (
          <label htmlFor={id} className={`min-w-0 ${LABEL}`}>
            {String(props.label)}
          </label>
        ) : (
          <span />
        )}
        <span className="shrink-0 text-[11px] tabular-nums text-foreground">{value}</span>
      </div>
      <input
        id={id}
        ref={accessibilityRef}
        type="range"
        min={min}
        max={max}
        step={props.steps ? (max - min) / props.steps : 1}
        value={value}
        onChange={e => props.setValue(Number(e.target.value))}
        className="w-full accent-accent-500"
      />
      <Errors list={props.validationErrors} />
    </div>
  )
}

function DateTimeInputView({ props }: ViewProps) {
  const t = useTranslations('admin.core')
  const label = String(props.label ?? '')
  const value = String(props.value ?? '')
  const set = (next: string) => props.setValue(next)
  return (
    <div className="flex min-w-0 flex-col gap-1" style={flexOf(props.weight)}>
      {label && <span className={LABEL}>{label}</span>}
      {props.enableTime && !props.enableDate ? (
        <TimeSelect step={15} value={value} onChange={set} ariaLabel={label || t('agent.a2ui.time')} sm />
      ) : props.enableTime ? (
        <DateTimePicker value={value} onChange={set} />
      ) : (
        <DatePicker value={value} onChange={set} size="sm" min={props.min} max={props.max} aria-label={label || t('agent.a2ui.date')} />
      )}
      <Errors list={props.validationErrors} />
    </div>
  )
}

// ── Catalog ──────────────────────────────────────────────────────────────────

const views: Array<[any, FC<ViewProps>]> = [
  [TextApi, TextView], [ImageApi, ImageView], [IconApi, IconView], [VideoApi, VideoView], [AudioPlayerApi, AudioView],
  [RowApi, RowView], [ColumnApi, ColumnView], [ListApi, ListView], [CardApi, CardView], [TabsApi, TabsView],
  [ModalApi, ModalView], [DividerApi, DividerView], [ButtonApi, ButtonView], [TextFieldApi, TextFieldView],
  [CheckBoxApi, CheckBoxView], [ChoicePickerApi, ChoicePickerView], [SliderApi, SliderView], [DateTimeInputApi, DateTimeInputView],
]

const openUrl = createFunctionImplementation(OpenUrlApi, args => openSafe((args as { url?: unknown }).url))

export const chatCatalog = new Catalog(
  A2UI_CATALOG_ID,
  '1.0',
  views.map(([api, view]) => createComponentImplementation(api, view as any)),
  [...BASIC_FUNCTIONS.filter(f => f.name !== openUrl.name), openUrl]
)
