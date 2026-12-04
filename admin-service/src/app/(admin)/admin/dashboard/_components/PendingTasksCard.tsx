'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Pager, usePagedRows } from '@/components/admin/kit/pager'

interface Task {
  id: string
  title: string
  customer_name?: string | null
  due_date?: string | null
  overdue?: boolean
  priority?: string
}

export default function PendingTasksCard({ tasks, viewAllHref }: { tasks: Task[]; viewAllHref: string }) {
  const [open, setOpen] = useState(false)
  const { shown: paginated, pager } = usePagedRows(tasks)
  const overdueCount = tasks.filter(t => t.overdue).length

  return (
    <div className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden">
      {/* Header — always visible, click to collapse. The toggle lies under the content so the link is not nested in it. */}
      <div className="relative flex items-center justify-between px-4 sm:px-5 py-3 hover:bg-surface-secondary transition-colors">
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          aria-label="My Pending Tasks"
          className="absolute inset-0 w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500"
        />
        <div className="flex items-center gap-2">
          <p className="text-xs uppercase tracking-wide text-foreground-muted font-medium">My Pending Tasks</p>
          {tasks.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <span className="text-xs font-semibold bg-surface-secondary text-foreground-secondary px-1.5 py-0.5 rounded-full">
                {tasks.length}
              </span>
              {overdueCount > 0 && (
                <span className="text-xs font-semibold bg-red-500/10 text-red-600 dark:text-red-400 px-1.5 py-0.5 rounded-full">
                  {overdueCount} overdue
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
            View all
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
            {overdueCount > 0 ? `${overdueCount} overdue` : `${tasks.length} pending`}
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
                {paginated.map(t => (
                  <li key={t.id}>
                    <Link
                      href={viewAllHref}
                      className="flex items-center gap-3 px-4 sm:px-5 py-2.5 group hover:bg-surface-secondary transition-colors"
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${t.priority === 'urgent' ? 'bg-red-500' : t.priority === 'high' ? 'bg-amber-500' : 'bg-foreground-muted/50'}`}
                      />
                      <span className="flex-1 min-w-0">
                        <span title={t.title} className="block text-sm text-foreground group-hover:text-accent-600 transition-colors truncate">
                          {t.title}
                        </span>
                        {t.customer_name && (
                          <span title={t.customer_name} className="block text-xs text-foreground-muted truncate">{t.customer_name}</span>
                        )}
                      </span>
                      {t.due_date && (
                        <span
                          className={`text-xs font-medium shrink-0 ${t.overdue ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`}
                        >
                          {t.overdue
                            ? 'Overdue'
                            : new Date(t.due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                        </span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
              {pager.hasNext || pager.page > 1 ? (
                <div className="px-4 sm:px-5 pb-2.5 border-t border-border-default/50">
                  <Pager control={pager} noun="tasks" />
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
              <span className="text-sm">No pending tasks assigned to you.</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
