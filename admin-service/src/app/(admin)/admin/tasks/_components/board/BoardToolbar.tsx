'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { SlidersHorizontal, X } from 'lucide-react'
import { Dialog, FormButton, FormField, SegmentedControl } from '@/components/admin/kit'
import { ISSUE_TYPES, PRIORITIES, SWIMLANES, type IssueCard, type Person, type Swimlane } from '@/lib/tasks/types'
import { PriorityIcon, TypeIcon } from '../ui'
import { parseQuick, toggleChip } from './board-logic'
import { FilterChip, PeopleFilter } from './FilterBits'
import IssueSearch from './IssueSearch'

export interface BoardToolbarProps {
  /** board: mine/recent chips, priorities and swimlanes too; backlog: search, people and types. */
  mode?: 'board' | 'backlog'
  q: string
  onQ: (q: string) => void
  /** Every loaded card: the search matches and the chips offered come from these. */
  cards: IssueCard[]
  people?: Person[]
  chips: string[]
  onChips: (chips: string[]) => void
  swimlane?: Swimlane
  onSwimlane?: (s: Swimlane) => void
  onOpen: (key: string) => void
}

/** Search, quick chips and people inline; type, priority and swimlane choices behind the options button. */
export default function BoardToolbar({ mode = 'board', q, onQ, cards, people, chips, onChips, swimlane = 'none', onSwimlane, onOpen }: BoardToolbarProps) {
  const t = useTranslations('admin.tasks')
  const [open, setOpen] = useState(false)
  const quick = parseQuick(chips)
  const board = mode === 'board'
  const toggle = (chip: string) => onChips(toggleChip(chips, chip))
  const types = ISSUE_TYPES.filter(ty => quick.types.includes(ty) || cards.some(c => c.type === ty))
  const tucked = quick.types.length + (board ? quick.priorities.length : 0)
  const anyFilter = chips.length > 0 || !!q

  return (
    <div className="flex flex-wrap items-center gap-2">
      <IssueSearch value={q} onChange={onQ} cards={cards} onPick={onOpen} placeholder={t(board ? 'board.search.placeholder' : 'backlog.searchPlaceholder')} />
      {board && (
        <>
          <FilterChip on={quick.mine} onClick={() => toggle('mine')}>
            {t('board.filter.mine')}
          </FilterChip>
          <FilterChip on={quick.recent} onClick={() => toggle('recent')}>
            {t('board.filter.recent')}
          </FilterChip>
        </>
      )}
      <PeopleFilter cards={cards} people={people} chips={chips} onToggle={toggle} />
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={tucked ? t('board.options.titleCount', { count: tucked }) : t('board.options.title')}
        title={t('board.options.title')}
        className={`control-md border ${tucked ? 'gap-1 px-2 border-accent-500/50 bg-accent-500/5 text-accent-600' : 'control-icon border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
      >
        <SlidersHorizontal className="h-4 w-4" aria-hidden />
        {tucked > 0 && <span className="text-xs font-semibold tabular-nums">{tucked}</span>}
      </button>
      {anyFilter && (
        <button
          type="button"
          onClick={() => {
            onChips([])
            onQ('')
          }}
          className="control-sm gap-1 text-xs text-foreground-muted hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
          {t('board.filter.clear')}
        </button>
      )}

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('board.options.title')}
        footer={
          <>
            <FormButton type="button" variant="secondary" onClick={() => onChips(chips.filter(c => !c.startsWith('type:') && !c.startsWith('priority:')))}>
              {t('board.filter.clear')}
            </FormButton>
            <FormButton type="button" onClick={() => setOpen(false)}>
              {t('board.options.done')}
            </FormButton>
          </>
        }
      >
        <div className="space-y-5 max-md:space-y-4">
          {board && onSwimlane && (
            <FormField label={t('board.options.swimlanes')}>
              <SegmentedControl
                ariaLabel={t('board.options.swimlanes')}
                value={swimlane}
                onChange={onSwimlane}
                options={SWIMLANES.map(s => ({ value: s, label: t(`board.swimlane.${s}`) }))}
              />
            </FormField>
          )}
          <FormField label={t('board.filter.type')}>
            <div role="group" aria-label={t('board.filter.type')} className="flex flex-wrap gap-1.5">
              {types.map(ty => (
                <FilterChip key={ty} on={quick.types.includes(ty)} onClick={() => toggle(`type:${ty}`)}>
                  <span aria-hidden>
                    <TypeIcon type={ty} className="h-3.5 w-3.5" />
                  </span>
                  {t(`type.${ty}`)}
                </FilterChip>
              ))}
              {!types.length && <p className="text-xs text-foreground-muted">{t('board.filter.noTypes')}</p>}
            </div>
          </FormField>
          {board && (
            <FormField label={t('board.filter.priority')}>
              <div role="group" aria-label={t('board.filter.priority')} className="flex flex-wrap gap-1.5">
                {PRIORITIES.map(p => (
                  <FilterChip key={p} on={quick.priorities.includes(p)} onClick={() => toggle(`priority:${p}`)}>
                    <span aria-hidden>
                      <PriorityIcon priority={p} className="h-3.5 w-3.5" />
                    </span>
                    {t(`priority.${p}`)}
                  </FilterChip>
                ))}
              </div>
            </FormField>
          )}
        </div>
      </Dialog>
    </div>
  )
}
