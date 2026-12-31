'use client'

import { useId, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { AlertCircle } from 'lucide-react'
import {
  MAX_BLOCKS,
  checkFormat,
  combinations,
  formatLength,
  hasCounter,
  kindRule,
  presetsFor,
  withFullDate,
  type Block,
  type NumberFormat,
  type NumberKind,
  type NumberZone,
  type Problem,
} from '@jeffi/api-contracts'
import AdminSelect from '@/components/admin/AdminSelect'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import Ltr from '@/components/ui/Ltr'
import BlockRow from './BlockRow'
import { SAMPLES, addable, blankBlock, example } from './samples'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

interface Props {
  kind: NumberKind
  start: NumberFormat
  zone: NumberZone
  isIndia: boolean
  custom: boolean
  canWrite: boolean
  saving: boolean
  onClose: () => void
  onSave: (f: NumberFormat) => void
  onBackToBefore: () => void
}

/** The window for one kind's number: its parts, a live example, the reasons it can't be saved, and the save buttons in its footer. */
export default function NumberEditor({ kind, start, zone, isIndia, custom, canWrite, saving, onClose, onSave, onBackToBefore }: Props) {
  const t = useTranslations('admin.core')
  const fmt = useStoreFormatters()
  const id = useId()
  const [f, setF] = useState<NumberFormat>(start)
  const rule = kindRule(kind, isIndia)
  const problems = useMemo(() => checkFormat(kind, f, { isIndia, zone }), [kind, f, isIndia, zone])
  const used = formatLength(f, zone.fyStartMonth)
  const off = !canWrite || saving

  const setBlocks = (blocks: Block[]) => setF({ ...f, blocks })
  const move = (i: number, step: -1 | 1) => {
    const b = [...f.blocks]
    const j = i + step
    if (j < 0 || j >= b.length) return
    ;[b[i], b[j]] = [b[j], b[i]]
    setBlocks(b)
  }
  const add = (type: string) => {
    const b = blankBlock(kind, type as Parameters<typeof blankBlock>[1], isIndia)
    if (b && f.blocks.length < MAX_BLOCKS) setBlocks([...f.blocks, b])
  }
  const presets = presetsFor(kind)
  const options = addable(kind, isIndia, f)

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t('siteControls.numbers.editTitle', { kind: t(`siteControls.numbers.kinds.${kind}`) })}
      footer={
        canWrite ? (
          <>
            {custom && (
              <FormButton type="button" variant="secondary" disabled={saving} onClick={onBackToBefore}>{t('siteControls.numbers.backToBefore')}</FormButton>
            )}
            <FormButton type="button" pending={saving} disabled={problems.length > 0} onClick={() => onSave(f)}>{t('siteControls.numbers.save')}</FormButton>
          </>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <FormField label={t('siteControls.numbers.start')} htmlFor={`${id}-start`}>
          <AdminSelect
            id={`${id}-start`}
            disabled={off}
            value=""
            placeholder={t('siteControls.numbers.startPlaceholder')}
            options={presets.map(p => ({ value: p.id, label: t(`siteControls.numbers.presets.${p.id}`), hint: example(p.format, zone) }))}
            onChange={v => {
              const p = presets.find(x => x.id === v)
              if (p) setF(p.format)
            }}
          />
        </FormField>

        <div>
          <h3 className="mb-1.5 text-xs font-medium text-foreground-secondary">{t('siteControls.numbers.parts')}</h3>
          <ol className="space-y-2">
            {f.blocks.map((b, i) => (
              <BlockRow key={i} block={b} index={i} count={f.blocks.length} kind={kind} zone={zone} disabled={off}
                onChange={nb => setBlocks(f.blocks.map((x, k) => (k === i ? nb : x)))}
                onMove={step => move(i, step)}
                onRemove={() => setBlocks(f.blocks.filter((_, k) => k !== i))} />
            ))}
          </ol>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {options.length > 0 && f.blocks.length < MAX_BLOCKS && (
            <FormField label={t('siteControls.numbers.addPart')} htmlFor={`${id}-add`}>
              <AdminSelect
                id={`${id}-add`}
                disabled={off}
                value=""
                placeholder={t('siteControls.numbers.addPlaceholder')}
                options={options.map(o => ({
                  value: o,
                  label: o.startsWith('fact:') ? t(`siteControls.numbers.facts.${o.slice(5)}`) : t(`siteControls.numbers.block.${o}`),
                }))}
                onChange={add}
              />
            </FormField>
          )}
          <FormField label={t('siteControls.numbers.separator')}>
            <SegmentedControl ariaLabel={t('siteControls.numbers.separator')} disabled={off} value={f.separator || 'none'}
              options={rule.separators.map(s => ({ value: s || 'none', label: s || t('siteControls.numbers.separatorNone') }))}
              onChange={v => setF({ ...f, separator: (v === 'none' ? '' : v) as NumberFormat['separator'] })} />
          </FormField>
          {!rule.consecutive && (
            <FormField
              label={t('siteControls.numbers.random')}
              span={2}
              hint={f.random.length > 0 ? `${t('siteControls.numbers.combinations', { count: fmt.number(combinations(f.random)) })} ${t('siteControls.numbers.randomLast')}` : undefined}
            >
              <div className="flex flex-wrap items-center gap-2">
                <SegmentedControl ariaLabel={t('siteControls.numbers.random')} disabled={off} value={String(f.random.length)}
                  options={(['0', '4', '5', '6'] as const).map(v => ({ value: v, label: v === '0' ? t('siteControls.numbers.randomOff') : v }))}
                  onChange={v => setF({ ...f, random: { ...f.random, length: Number(v) as NumberFormat['random']['length'] } })} />
                {f.random.length > 0 && (
                  <SegmentedControl ariaLabel={t('siteControls.numbers.randomChars')} disabled={off} value={f.random.chars}
                    options={[{ value: 'mixed', label: t('siteControls.numbers.charsMixed') }, { value: 'digits', label: t('siteControls.numbers.charsDigits') }]}
                    onChange={v => setF({ ...f, random: { ...f.random, chars: v as 'mixed' | 'digits' } })} />
                )}
              </div>
            </FormField>
          )}
        </div>

        <section aria-live="polite" className="rounded-lg border border-border-default bg-surface-secondary p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="text-xs font-medium uppercase tracking-wide text-foreground-muted">{t('siteControls.numbers.example')}</span>
            <span className={`text-xs tabular-nums ${used > rule.max ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`}>
              {t('siteControls.numbers.length', { used, max: rule.max })}
            </span>
          </div>
          <p className="mt-1 break-all font-mono text-base font-semibold text-foreground"><Ltr>{example(f, zone)}</Ltr></p>
          {kind === 'order' && (
            <dl className="mt-3 grid gap-x-4 gap-y-1.5 border-t border-border-default pt-3 text-xs sm:grid-cols-3">
              {SAMPLES.map(s => (
                <div key={s.id} className="flex min-w-0 items-baseline justify-between gap-3 sm:block">
                  <dt className="shrink-0 text-foreground-muted">{t(`siteControls.numbers.samples.${s.id}`)}</dt>
                  <dd className="min-w-0 break-all text-end sm:mt-0.5 sm:text-start"><Ltr className="font-mono text-foreground">{example(f, zone, s.facts)}</Ltr></dd>
                </div>
              ))}
            </dl>
          )}
        </section>

        {problems.length > 0 && (
          <ul className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-sm text-foreground">
            {problems.map((p, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex min-w-0 flex-1 basis-60 items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden />
                  <span className="min-w-0 break-words">{problemText(t, p, f)}</span>
                </span>
                {p.code === 'randomNeedsDate' && canWrite && (
                  <FormButton type="button" variant="secondary" onClick={() => setF(withFullDate(f))}>{t('siteControls.numbers.addDate')}</FormButton>
                )}
              </li>
            ))}
          </ul>
        )}

        <ul className="space-y-1 text-xs text-foreground-muted">
          {hasCounter(f) && kind === 'order' && <li>{t('siteControls.numbers.counterHint')}</li>}
          <li>{t('siteControls.numbers.personalHint')}</li>
          <li>{t('siteControls.numbers.onlyNew')}</li>
        </ul>
      </div>
    </Dialog>
  )
}

type T = ReturnType<typeof useTranslations>

export function problemText(t: T, p: Problem, f: NumberFormat): string {
  const k = 'siteControls.numbers.problems'
  switch (p.code) {
    case 'tooLong': return t(`${k}.tooLong`, { length: p.length, max: p.max })
    case 'tooManyBlocks': return t(`${k}.tooManyBlocks`, { max: p.max })
    case 'counterRepeats': return t(`${k}.counterRepeats`, { restart: t(`siteControls.numbers.restarts.${p.restart}`) })
    case 'text': case 'blockNotAllowed': case 'counter': case 'letters': {
      const b = f.blocks[p.index]
      const part = b?.type === 'fact' ? t(`siteControls.numbers.facts.${b.fact}`) : b ? t(`siteControls.numbers.block.${b.type}`) : ''
      return t(`${k}.${p.code}`, { part })
    }
    default: return t(`${k}.${p.code}`)
  }
}
