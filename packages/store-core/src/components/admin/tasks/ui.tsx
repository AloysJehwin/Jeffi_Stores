'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Bookmark, Bug, CheckSquare, ChevronDown, ChevronsUp, ChevronUp, Equal, GitBranch, Zap } from 'lucide-react'
import type { IssueType, Person, Priority, StatusCategory, TaskProject, TaskStatus } from '@/lib/tasks/types'

// Small pieces every task screen uses: type and priority icons, status pill, avatar, issue key.

const TYPE_ICON: Record<IssueType, { Icon: typeof Bug; cls: string }> = {
  task: { Icon: CheckSquare, cls: 'text-blue-600 dark:text-blue-400' },
  bug: { Icon: Bug, cls: 'text-red-600 dark:text-red-400' },
  story: { Icon: Bookmark, cls: 'text-green-600 dark:text-green-400' },
  epic: { Icon: Zap, cls: 'text-violet-600 dark:text-violet-400' },
  subtask: { Icon: GitBranch, cls: 'text-sky-600 dark:text-sky-400' },
}

export function TypeIcon({ type, className = 'h-4 w-4' }: { type: IssueType; className?: string }) {
  const t = useTranslations('admin.tasks')
  const { Icon, cls } = TYPE_ICON[type] ?? TYPE_ICON.task
  return <Icon className={`${className} shrink-0 ${cls}`} aria-label={t(`type.${type}`)} role="img" />
}

const PRIORITY_ICON: Record<Priority, { Icon: typeof Bug; cls: string }> = {
  urgent: { Icon: ChevronsUp, cls: 'text-red-600 dark:text-red-400' },
  high: { Icon: ChevronUp, cls: 'text-orange-600 dark:text-orange-400' },
  medium: { Icon: Equal, cls: 'text-amber-600 dark:text-amber-400' },
  low: { Icon: ChevronDown, cls: 'text-blue-600 dark:text-blue-400' },
}

export function PriorityIcon({ priority, className = 'h-4 w-4' }: { priority: Priority; className?: string }) {
  const t = useTranslations('admin.tasks')
  const { Icon, cls } = PRIORITY_ICON[priority] ?? PRIORITY_ICON.medium
  return <Icon className={`${className} shrink-0 ${cls}`} aria-label={t(`priority.${priority}`)} role="img" />
}

const CATEGORY_CLS: Record<StatusCategory, string> = {
  todo: 'bg-surface-secondary text-foreground-muted',
  in_progress: 'bg-blue-500/10 text-blue-700 dark:text-blue-400',
  done: 'bg-green-500/10 text-green-700 dark:text-green-400',
}

/** A status's display name: its own name, else the built-in key's translation. */
export function useStatusName() {
  const t = useTranslations('admin.tasks')
  return (s: Pick<TaskStatus, 'key' | 'name'> | null | undefined) =>
    s?.name || (s?.key ? t(`status.${s.key}`) : t('status.none'))
}

/** A project's display name: the default project has none of its own. */
export function useProjectName() {
  const t = useTranslations('admin.tasks')
  return (p: Pick<TaskProject, 'key' | 'name'> | null | undefined) => p?.name || (p ? t('project.defaultName') : '')
}

export function StatusPill({ status, category }: { status: Pick<TaskStatus, 'key' | 'name'> | null; category: StatusCategory }) {
  const name = useStatusName()
  return (
    <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap ${CATEGORY_CLS[category]}`}>
      {name(status)}
    </span>
  )
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0]!.toUpperCase())
    .join('') || '?'

const AVATAR_TONES = ['bg-blue-500', 'bg-emerald-500', 'bg-violet-500', 'bg-amber-500', 'bg-rose-500', 'bg-cyan-600', 'bg-fuchsia-500']
const toneFor = (id: string) => AVATAR_TONES[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_TONES.length]

export function Avatar({ person, size = 'h-6 w-6 text-[10px]' }: { person: Person | null | undefined; size?: string }) {
  const t = useTranslations('admin.tasks')
  if (!person) {
    return (
      <span className={`${size} inline-flex shrink-0 items-center justify-center rounded-full border border-dashed border-border text-foreground-muted`} title={t('people.unassigned')}>
        ?
      </span>
    )
  }
  return (
    <span className={`${size} inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white ${toneFor(person.id)}`} title={person.name}>
      {initials(person.name)}
    </span>
  )
}

/** OPS-42 as a link to the issue page; onOpen (side panel) wins over navigation on a plain click. */
export function IssueKey({ issueKey, done, onOpen, className = '' }: { issueKey: string; done?: boolean; onOpen?: () => void; className?: string }) {
  return (
    <Link
      href={`/admin/tasks/${issueKey}`}
      onClick={e => {
        if (!onOpen || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
        e.preventDefault()
        onOpen()
      }}
      className={`font-mono text-xs text-foreground-muted hover:text-accent-600 hover:underline max-md:relative max-md:hit-44 ${done ? 'line-through' : ''} ${className}`}
    >
      {issueKey}
    </Link>
  )
}

export const minutesLabel = (m: number | null | undefined) => {
  if (!m) return '0m'
  const d = Math.floor(m / 480)
  const h = Math.floor((m % 480) / 60)
  const min = m % 60
  return [d && `${d}d`, h && `${h}h`, min && `${min}m`].filter(Boolean).join(' ')
}

/** "1d 2h 30m" / "90m" / "1.5h" -> minutes (8h days); null when unreadable. */
export function parseDuration(s: string): number | null {
  const v = s.trim().toLowerCase()
  if (!v) return null
  if (/^\d+$/.test(v)) return Number(v)
  let total = 0
  let matched = false
  for (const [, n, u] of v.matchAll(/(\d+(?:\.\d+)?)\s*([dhm])/g)) {
    matched = true
    total += Number(n) * (u === 'd' ? 480 : u === 'h' ? 60 : 1)
  }
  return matched ? Math.round(total) : null
}
