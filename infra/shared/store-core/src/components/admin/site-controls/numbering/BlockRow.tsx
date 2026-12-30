'use client'

import { useId } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { DATE_STYLES, RESTARTS, blockText, factLetters, zonedParts, type Block, type NumberKind, type NumberZone } from '@jeffi/api-contracts'
import AdminSelect from '@/components/admin/AdminSelect'
import { FormField, NumberInput, TextInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { factValues } from './samples'

const iconBtn =
  'inline-flex h-control w-control items-center justify-center rounded-md border border-border-default text-foreground-muted hover:bg-surface-muted disabled:opacity-40'

const upper = (v: string, max: number) => v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, max)

interface Props {
  block: Block
  index: number
  count: number
  kind: NumberKind
  zone: NumberZone
  disabled?: boolean
  onChange: (b: Block) => void
  onMove: (step: -1 | 1) => void
  onRemove: () => void
}

/** One part of a number: its name, its settings, and buttons to move or remove it. */
export default function BlockRow({ block, index, count, kind, zone, disabled, onChange, onMove, onRemove }: Props) {
  const t = useTranslations('admin.core')
  const id = useId()
  const now = new Date()
  const p = zonedParts(now, zone.timeZone)
  const shown = (b: Block) => blockText(b, { at: now, zone, counter: b.type === 'counter' ? b.start : undefined }, p)
  const name = block.type === 'fact' ? t(`siteControls.numbers.facts.${block.fact}`) : t(`siteControls.numbers.block.${block.type}`)

  return (
    <li className="rounded-lg border border-border-default bg-surface p-3" aria-label={name}>
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{name}</span>
        <code dir="ltr" className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-xs text-foreground">{shown(block)}</code>
        <button type="button" className={iconBtn} onClick={() => onMove(-1)} disabled={disabled || index === 0} aria-label={t('siteControls.numbers.moveUp')} title={t('siteControls.numbers.moveUp')}>
          <ChevronUp className="h-4 w-4" />
        </button>
        <button type="button" className={iconBtn} onClick={() => onMove(1)} disabled={disabled || index === count - 1} aria-label={t('siteControls.numbers.moveDown')} title={t('siteControls.numbers.moveDown')}>
          <ChevronDown className="h-4 w-4" />
        </button>
        <button type="button" className={iconBtn} onClick={onRemove} disabled={disabled} aria-label={t('siteControls.numbers.remove')} title={t('siteControls.numbers.remove')}>
          <X className="h-4 w-4" />
        </button>
      </div>
      <Settings block={block} kind={kind} id={id} disabled={disabled} shown={shown} onChange={onChange} />
    </li>
  )
}

function Settings({ block, kind, id, disabled, shown, onChange }: {
  block: Block
  kind: NumberKind
  id: string
  disabled?: boolean
  shown: (b: Block) => string
  onChange: (b: Block) => void
}) {
  const t = useTranslations('admin.core')
  const wrap = (children: React.ReactNode) => <div className="mt-3 grid gap-3 sm:grid-cols-2">{children}</div>
  switch (block.type) {
    case 'text':
      return wrap(
        <FormField label={t('siteControls.numbers.textValue')} htmlFor={`${id}-text`} hint={t('siteControls.numbers.textHint')}>
          <TextInput id={`${id}-text`} dir="ltr" value={block.value} maxLength={10} disabled={disabled} onChange={e => onChange({ ...block, value: upper(e.target.value, 10) })} />
        </FormField>
      )
    case 'year':
      return wrap(
        <SegmentedControl ariaLabel={t('siteControls.numbers.block.year')} disabled={disabled} value={String(block.digits)}
          options={([4, 2] as const).map(d => ({ value: String(d), label: shown({ type: 'year', digits: d }) }))}
          onChange={v => onChange({ ...block, digits: v === '4' ? 4 : 2 })} />
      )
    case 'month':
      return wrap(
        <SegmentedControl ariaLabel={t('siteControls.numbers.block.month')} disabled={disabled} value={block.style}
          options={(['number', 'name'] as const).map(s => ({ value: s, label: shown({ type: 'month', style: s }) }))}
          onChange={v => onChange({ ...block, style: v as 'number' | 'name' })} />
      )
    case 'date':
      return wrap(
        <AdminSelect label={t('siteControls.numbers.block.date')} disabled={disabled} value={block.style}
          options={DATE_STYLES.map(s => ({ value: s, label: shown({ type: 'date', style: s }) }))}
          onChange={v => onChange({ ...block, style: v as typeof block.style })} />
      )
    case 'fy':
      return wrap(
        <SegmentedControl ariaLabel={t('siteControls.numbers.block.fy')} disabled={disabled} value={block.style}
          options={(['dash', 'short'] as const).map(s => ({ value: s, label: shown({ type: 'fy', style: s }) }))}
          onChange={v => onChange({ ...block, style: v as 'dash' | 'short' })} />
      )
    case 'time':
      return wrap(
        <SegmentedControl ariaLabel={t('siteControls.numbers.block.time')} disabled={disabled} value={block.seconds ? 's' : 'm'}
          options={[{ value: 'm', label: shown({ type: 'time', seconds: false }) }, { value: 's', label: shown({ type: 'time', seconds: true }) }]}
          onChange={v => onChange({ ...block, seconds: v === 's' })} />
      )
    case 'counter':
      return wrap(
        <>
          <FormField label={t('siteControls.numbers.counterLength')} htmlFor={`${id}-len`}>
            <NumberInput id={`${id}-len`} min={1} max={9} value={block.length} disabled={disabled}
              onChange={e => onChange({ ...block, length: Math.max(1, Math.min(9, Number(e.target.value) || 1)) })} />
          </FormField>
          <FormField label={t('siteControls.numbers.counterStart')} htmlFor={`${id}-start`}>
            <NumberInput id={`${id}-start`} min={1} value={block.start} disabled={disabled}
              onChange={e => onChange({ ...block, start: Math.max(1, Math.min(999999999, Math.floor(Number(e.target.value) || 1))) })} />
          </FormField>
          <AdminSelect label={t('siteControls.numbers.restart')} disabled={disabled} value={block.restart}
            options={RESTARTS.map(r => ({ value: r, label: t(`siteControls.numbers.restarts.${r}`) }))}
            onChange={v => onChange({ ...block, restart: v as typeof block.restart })} />
        </>
      )
    case 'fact': {
      const values = factValues(kind, block.fact)
      if (!values.length) return <p className="mt-2 text-xs text-foreground-muted">{t(`siteControls.numbers.factHints.${block.fact}`)}</p>
      const letters = factLetters(block.fact, block.letters)
      return wrap(
        values.map(v => (
          <FormField key={v} label={t(`siteControls.numbers.values.${v}`)} htmlFor={`${id}-${v}`}>
            <TextInput id={`${id}-${v}`} dir="ltr" value={letters[v] ?? ''} maxLength={3} disabled={disabled}
              onChange={e => onChange({ ...block, letters: { ...block.letters, [v]: upper(e.target.value, 3) } })} />
          </FormField>
        ))
      )
    }
    default:
      return null
  }
}
