'use client'

import { useTranslations } from 'next-intl'
import type { DraftStatus } from './workflow-logic'

// From x to checkboxes. A row set to Any has no transitions saved, so that status may move anywhere.

const box = 'h-4 w-4 cursor-pointer accent-accent-500 disabled:cursor-not-allowed disabled:opacity-60'
const keepControlled = () => {}

export interface TransitionMatrixProps {
  statuses: DraftStatus[]
  transitions: Record<string, string[]>
  nameOf: (s: DraftStatus) => string
  onAny: (from: string, any: boolean) => void
  onToggle: (from: string, to: string) => void
}

export default function TransitionMatrix({ statuses, transitions, nameOf, onAny, onToggle }: TransitionMatrixProps) {
  const t = useTranslations('admin.tasks')
  const open = statuses.filter(s => transitions[s.id]?.length === 0)
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-lg border border-border-default">
        <table className="w-full min-w-max text-xs">
          <caption className="sr-only">{t('settings.workflow.transitions.caption')}</caption>
          <thead>
            <tr className="border-b border-border-default bg-surface-secondary text-foreground-secondary">
              <th scope="col" className="sticky start-0 bg-surface-secondary px-3 py-2 text-start font-medium">
                {t('settings.workflow.transitions.from')}
              </th>
              <th scope="col" className="px-3 py-2 text-center font-medium">
                {t('settings.workflow.transitions.any')}
              </th>
              {statuses.map(to => (
                <th key={to.id} scope="col" className="max-w-[8rem] truncate px-3 py-2 text-center font-medium" title={nameOf(to)}>
                  {nameOf(to)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border-default">
            {statuses.map(from => {
              const list = transitions[from.id]
              const any = !list
              return (
                <tr key={from.id}>
                  <th scope="row" className="sticky start-0 max-w-[10rem] truncate bg-surface-elevated px-3 py-2 text-start font-medium text-foreground" title={nameOf(from)}>
                    {nameOf(from)}
                  </th>
                  <td className="px-3 py-2 text-center">
                    <input type="checkbox" checked={any} onChange={() => onAny(from.id, !any)} aria-label={t('settings.workflow.transitions.anyAria', { name: nameOf(from) })} className={box} />
                  </td>
                  {statuses.map(to => (
                    <td key={to.id} className="px-3 py-2 text-center">
                      {to.id === from.id ? (
                        <span className="text-foreground-muted" aria-hidden>
                          –
                        </span>
                      ) : (
                        <input
                          type="checkbox"
                          disabled={any}
                          checked={any || list.includes(to.id)}
                          onChange={any ? keepControlled : () => onToggle(from.id, to.id)}
                          aria-label={t('settings.workflow.transitions.allow', { from: nameOf(from), to: nameOf(to) })}
                          className={box}
                        />
                      )}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {open.map(s => (
        <p key={s.id} role="status" className="text-xs text-amber-700 dark:text-amber-400">
          {t('settings.workflow.transitions.emptyRow', { name: nameOf(s) })}
        </p>
      ))}
    </div>
  )
}
