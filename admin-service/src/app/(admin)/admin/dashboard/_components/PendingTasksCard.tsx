'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import { Pager, usePagedRows } from '@/components/admin/kit/pager'

interface Task {
  id: string
  title: string
  customer_name?: string | null
  due_date?: string | null
  overdue?: boolean
  priority?: string
  key?: string | null
}

export default function PendingTasksCard({ tasks, viewAllHref }: { tasks: Task[]; viewAllHref: string }) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const locale = useLocale()
  const [open, setOpen] = useState(false)
  const { shown: paginated, pager } = usePagedRows(tasks)
  const overdueCount = tasks.filter(task => task.overdue).length

  return (
    <div className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden">
      {/* Header — always visible, click to collapse. The toggle lies under the content so the link is not nested in it. */}
      <div className="relative flex items-center justify-between px-4 sm:px-5 py-3 hover:bg-surface-secondary transition-colors">
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          aria-label={t('dashboard.tasks.title')}
          className="absolute inset-0 w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500"
        />
        <div className="flex items-center gap-2">
          <p className="text-xs uppercase tracking-wide text-foreground-muted font-medium">{t('dashboard.tasks.title')}</p>
          <span className="rounded-full border border-border-default px-1.5 py-px text-[10px] font-normal text-foreground-muted">{t('dashboard.now')}</span>
          {tasks.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <span className="text-xs font-semibold bg-surface-secondary text-foreground-secondary px-1.5 py-0.5 rounded-full">
                {tasks.length}
              </span>
              {overdueCount > 0 && (
                <span className="text-xs font-semibold bg-red-500/10 text-red-600 dark:text-red-400 px-1.5 py-0.5 rounded-full">
                  {t('dashboard.tasks.overdueCount', { count: overdueCount })}
                </span>
              )}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <Link
            href={viewAllHref}
            className="relative text-xs font-medium text-accent-600 hover:text-accent-500 transition-colors"
          >
            {tc('actions.viewAll')}
          </Link>
          <svg
            className={`w-4 h-4 text-foreground-muted transition-transform ${open ? 'rotate-180' : ''}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </div>

      {/* Collapsed summary — shows when closed and has tasks */}
      {!open && tasks.length > 0 && (
        <div className="px-4 sm:px-5 py-2 border-t border-border-default/50 flex items-center gap-3 text-xs text-foreground-muted">
          <span className="flex shrink-0 items-center gap-1">
            <span className={`w-1.5 h-1.5 rounded-full ${overdueCount > 0 ? 'bg-red-500' : 'bg-amber-500'}`} />
            {overdueCount > 0 ? t('dashboard.tasks.overdueCount', { count: overdueCount }) : t('dashboard.tasks.pendingCount', { count: tasks.length })}
          </span>
          {tasks[0] && <span title={tasks[0].title} className="min-w-0 truncate text-foreground-secondary">{tasks[0].title}</span>}
        </div>
      )}

      {/* Expanded content */}
      {open && (
        <div className="border-t border-border-default/50">
          {tasks.length > 0 ? (
            <>
              <ul className="divide-y divide-border-default/70">
                {paginated.map(task => (
                  <li key={task.id}>
                    <Link
                      href={task.key ? `${viewAllHref}/${task.key}` : viewAllHref}
                      className="flex items-center gap-3 px-4 sm:px-5 py-2.5 group hover:bg-surface-secondary transition-colors"
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${task.priority === 'urgent' ? 'bg-red-500' : task.priority === 'high' ? 'bg-amber-500' : 'bg-foreground-muted/50'}`}
                      />
                      <span className="flex-1 min-w-0">
                        <span title={task.title} className="block text-sm text-foreground group-hover:text-accent-600 transition-colors truncate">
                          {task.title}
                        </span>
                        {task.customer_name && (
                          <span title={task.customer_name} className="block text-xs text-foreground-muted truncate">{task.customer_name}</span>
                        )}
                      </span>
                      {task.due_date && (
                        <span
                          className={`text-xs font-medium shrink-0 ${task.overdue ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`}
                        >
                          {task.overdue
                            ? t('dashboard.tasks.overdue')
                            : formatDate(task.due_date, locale, { day: 'numeric', month: 'short' })}
                        </span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
              {pager.hasNext || pager.page > 1 ? (
                <div className="px-4 sm:px-5 pb-2.5 border-t border-border-default/50">
                  <Pager control={pager} noun={t('dashboard.tasks.noun')} />
                </div>
              ) : null}
            </>
          ) : (
            <div className="flex items-center gap-2.5 px-4 sm:px-5 py-3 text-foreground-muted">
              <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-green-500/10 text-green-600 dark:text-green-400 shrink-0">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </span>
              <span className="text-sm">{t('dashboard.tasks.none')}</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
