'use client'

import { useRef, type ComponentType, type KeyboardEvent, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { arrowStep } from '@/lib/shared/reading-direction'

// One selection vocabulary for the ecom portal (tokens in ecom.css): selected = ink, hover = mist, focus-visible = orchid ring.

export const focusRing = 'ecom-focus'
export const fieldCls = 'ecom-field border-border-default'
export const currentRowCls = 'ecom-current'
export const choiceCardCls = (on: boolean, radius = 'rounded-2xl') =>
  `org-square relative ${radius} border text-start transition-colors ${focusRing} ${on ? 'border-[var(--sel-bg)] bg-[var(--org-frame)] shadow-[0_0_0_1px_var(--sel-bg)]' : 'ecom-choice border-transparent'}`

export function SelectedMark({ className = '' }: { className?: string }) {
  return (
    <span aria-hidden className={`pointer-events-none flex h-6 w-6 items-center justify-center rounded-full org-accent-bg ${className}`}>
      <Check className="h-3.5 w-3.5" strokeWidth={3} />
    </span>
  )
}

export interface Choice<T extends string> {
  value: T
  label: ReactNode
  description?: ReactNode
  icon?: ComponentType<{ className?: string }>
  count?: ReactNode
  disabled?: boolean
  title?: string
}

type Selection<T extends string> =
  | { multiple?: false; value: T | null; onChange: (v: T) => void }
  | { multiple: true; value: T[]; onChange: (v: T[]) => void }

const isOn = <T extends string>(p: Selection<T>, v: T) => (p.multiple ? p.value.includes(v) : p.value === v)
const choose = <T extends string>(p: Selection<T>, v: T) => {
  if (p.multiple) p.onChange(p.value.includes(v) ? p.value.filter(x => x !== v) : [...p.value, v])
  else p.onChange(v)
}

function useRoving<T extends string>(options: Choice<T>[], onPick: (v: T) => void) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const onKeyDown = (e: KeyboardEvent, i: number) => {
    const enabled = options.map((o, j) => (o.disabled ? -1 : j)).filter(j => j >= 0)
    const at = enabled.indexOf(i)
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : arrowStep(e.key, e.currentTarget as HTMLElement)
    const next =
      step === 1 ? enabled[(at + 1) % enabled.length]
      : step === -1 ? enabled[(at - 1 + enabled.length) % enabled.length]
      : e.key === 'Home' ? enabled[0]
      : e.key === 'End' ? enabled[enabled.length - 1]
      : undefined
    if (next === undefined) return
    e.preventDefault()
    refs.current[next]?.focus()
    onPick(options[next].value)
  }
  return { refs, onKeyDown }
}

/** Page-level tabs: mist track, ink active pill; scrolls sideways on narrow screens instead of wrapping. For options that
 *  don't fit a phone, `wrap`: 'fill' shares the width and wraps long labels (two or three options), 'rows' flows onto
 *  more rows (many options). */
export function Segmented<T extends string>({ options, value, onChange, ariaLabel, size = 'md', wrap, className = '' }: {
  options: Choice<T>[]
  value: T
  onChange: (v: T) => void
  ariaLabel?: string
  size?: 'sm' | 'md'
  wrap?: 'fill' | 'rows'
  className?: string
}) {
  const { refs, onKeyDown } = useRoving(options, onChange)
  // Phones: options inside a 3 px track, so the bar has the height of every other control (infra/docs/MOBILE_UI.md).
  const pad = size === 'sm' ? 'px-3 py-1.5 text-xs max-md:min-h-segment max-md:py-0.5' : 'px-4 py-1.5 text-sm max-md:min-h-segment max-md:py-0.5 max-sm:px-3'
  const fit = wrap === 'fill' ? 'max-sm:min-w-0 max-sm:flex-1 max-sm:basis-0 max-sm:shrink max-sm:justify-center max-sm:whitespace-normal max-sm:text-center max-sm:leading-tight' : ''
  const track = wrap === 'fill' ? 'max-sm:flex max-sm:w-full' : wrap === 'rows' ? 'max-sm:flex-wrap max-sm:rounded-2xl' : ''
  return (
    <div role="tablist" aria-label={ariaLabel}
      className={`ecom-scroll-x inline-flex max-w-full snap-x gap-0.5 overflow-x-auto rounded-full org-mist p-1 max-md:p-[3px] ${track} ${className}`}>
      {options.map((o, i) => {
        const on = o.value === value
        const Icon = o.icon
        return (
          <button key={o.value} ref={el => { refs.current[i] = el }} type="button" role="tab" aria-selected={on}
            tabIndex={on ? 0 : -1} disabled={o.disabled} title={o.title}
            onClick={() => onChange(o.value)} onKeyDown={e => onKeyDown(e, i)}
            className={`inline-flex shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-full font-semibold transition-colors disabled:opacity-40 ${pad} ${fit} ${focusRing} ${on ? 'ecom-sel' : 'text-foreground-secondary hover:bg-[var(--org-mist-deep)] hover:text-foreground'}`}>
            {Icon && <Icon className="h-4 w-4" />}
            {o.label}
            {o.count != null && <span className={`text-xs font-medium tabular-nums ${on ? 'opacity-70' : 'text-foreground-muted'}`}>{o.count}</span>}
          </button>
        )
      })}
    </div>
  )
}

/** Toggle chips (single or multi): ink + ✓ when on, pale + mist hover when off. */
export function ChoiceChips<T extends string>(props: { options: Choice<T>[]; ariaLabel?: string; size?: 'sm' | 'md'; className?: string } & Selection<T>) {
  const { options, ariaLabel, size = 'sm', className = '' } = props
  const pad = size === 'sm' ? 'px-3 py-1.5 text-xs max-md:min-h-control' : 'px-4 py-2 max-md:py-1.5 text-sm max-md:min-h-control'
  return (
    <div role="group" aria-label={ariaLabel} className={`flex flex-wrap gap-2 ${className}`}>
      {options.map(o => {
        const on = isOn(props, o.value)
        return (
          <button key={o.value} type="button" aria-pressed={on} disabled={o.disabled} title={o.title} onClick={() => choose(props, o.value)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap max-md:max-w-full max-md:whitespace-normal max-md:text-start rounded-full border font-semibold transition-colors disabled:opacity-40 ${pad} ${focusRing} ${on ? 'ecom-sel border-transparent' : 'border-border-secondary text-foreground-secondary ecom-hover hover:text-foreground'}`}>
            {on && <Check className="h-3.5 w-3.5 max-md:shrink-0" strokeWidth={3} />}
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

/** Radio cards (or toggle cards with `multiple`) in a responsive grid; ink border + ✓ corner when selected. */
export function ChoiceCards<T extends string>(props: {
  options: Array<Choice<T> & { content?: ReactNode }>
  ariaLabel?: string
  columns?: string
  cardClassName?: string
  /** Narrow cards keep the tick in the lower corner, so a long name has the whole line. */
  mark?: 'top' | 'bottom'
  className?: string
} & Selection<T>) {
  const { options, ariaLabel, columns = 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3', cardClassName = 'p-4', mark = 'top', className = '' } = props
  const single = !props.multiple
  const { refs, onKeyDown } = useRoving(options, v => choose(props, v))
  const selectedIdx = options.findIndex(o => isOn(props, o.value))
  return (
    <div role={single ? 'radiogroup' : 'group'} aria-label={ariaLabel} className={`grid gap-3 ${columns} ${className}`}>
      {options.map((o, i) => {
        const on = isOn(props, o.value)
        const Icon = o.icon
        const a11y = single
          ? { role: 'radio', 'aria-checked': on, tabIndex: on || (selectedIdx < 0 && i === 0) ? 0 : -1, onKeyDown: (e: KeyboardEvent) => onKeyDown(e, i) }
          : { 'aria-pressed': on }
        return (
          <button key={o.value} ref={el => { refs.current[i] = el }} type="button" disabled={o.disabled} title={o.title}
            onClick={() => choose(props, o.value)} {...a11y}
            className={`${choiceCardCls(on, /\brounded-/.test(cardClassName) ? '' : undefined)} flex flex-col justify-start disabled:cursor-not-allowed disabled:opacity-50 ${cardClassName}`}>
            {o.content ?? (
              <>
                {Icon && <Icon className="mb-2 h-5 w-5 text-foreground-secondary" />}
                <div className={`${mark === 'top' ? 'pe-6 ' : ''}text-sm font-semibold text-foreground`}>{o.label}</div>
                {o.description && <div className={`mt-1 text-xs text-foreground-secondary${mark === 'bottom' ? ' pe-6' : ''}`}>{o.description}</div>}
              </>
            )}
            {on && <SelectedMark className={`absolute end-3 ${mark === 'top' ? 'top-3' : 'bottom-3'}`} />}
          </button>
        )
      })}
    </div>
  )
}
