'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { DndContext, DragOverlay, type Announcements, type DragEndEvent, type UniqueIdentifier } from '@dnd-kit/core'
import { Target } from 'lucide-react'
import { ConfirmDialog, EmptyState, ErrorState, FormButton, Sk, api, useActionToast } from '@/components/admin/kit'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { SWIMLANES, type BoardColumn, type BoardConfig, type BoardPayload, type IssueCard, type MoveInput, type Sprint, type Swimlane, type TaskPreferences } from '@/lib/tasks/types'
import { useStatusName } from '../ui'
import ProjectPicker from '../common/ProjectPicker'
import QuickCreate from '../common/QuickCreate'
import { CONTAINER_SEP, appendCard, applyMove, buildLanes, cardMatches, columnFull, daysUntil, dropPlacement, isContainerId, laneKeyOf, parseQuick, replaceCard, transitionAllowed } from './board-logic'
import { collide, droppedBelow, useDragSensors } from './dnd'
import { BoardCardView } from './BoardCard'
import BoardLanes from './BoardLanes'
import BoardToolbar from './BoardToolbar'
import type { MoveGroup } from './MoveMenu'
import { useDebounced } from './use-debounced'

// The Kanban board: workflow columns, optional swimlanes, drag (or "Move to...") to change status and rank.

const cellIdOf = (lane: string, status: string) => `${lane}${CONTAINER_SEP}${status}`

function SprintLine({ sprint }: { sprint: Sprint | null }) {
  const t = useTranslations('admin.tasks')
  if (!sprint) return <p className="text-xs text-foreground-muted">{t('board.sprint.none')}</p>
  const left = sprint.endDate ? daysUntil(sprint.endDate) : null
  return (
    <div className="min-w-0 space-y-0.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h2 className="text-sm font-semibold text-foreground">{sprint.name}</h2>
        {left != null && (
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${left < 0 ? 'bg-red-500/10 text-red-700 dark:text-red-400' : 'bg-surface-secondary text-foreground-secondary'}`}>
            {left < 0 ? t('board.sprint.overdue', { count: -left }) : t('board.sprint.daysLeft', { count: left })}
          </span>
        )}
      </div>
      {sprint.goal && (
        <p className="flex items-start gap-1 text-xs text-foreground-muted">
          <Target className="mt-0.5 h-3 w-3 shrink-0" role="img" aria-label={t('board.sprint.goal')} />
          <span className="break-words">{sprint.goal}</span>
        </p>
      )}
    </div>
  )
}

function BoardSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true">
      <Sk className="h-5 w-48" />
      <Sk className="h-8 w-full max-w-md" />
      <div className="flex gap-3 overflow-hidden rounded-xl border border-border-default bg-surface-elevated p-3">
        {[3, 2, 2, 1].map((n, i) => (
          <div key={i} className="w-[min(18rem,82vw)] shrink-0 space-y-2">
            <Sk className="h-9 w-full rounded-lg" />
            <div className="space-y-2 rounded-xl bg-surface-secondary p-1.5">
              {Array.from({ length: n }).map((_, j) => (
                <div key={j} className="space-y-2 rounded-lg border border-border-default bg-surface-elevated p-2.5">
                  <Sk className="h-3 w-5/6" />
                  <Sk className="h-3 w-1/2" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function BoardClient({ projectId: fixedProject = null }: { projectId?: string | null }) {
  // Readers see the board: no drag, no Move to, no quick create.
  const canWrite = useCanWrite('tasks')
  const t = useTranslations('admin.tasks')
  const statusName = useStatusName()
  const toast = useActionToast()
  const router = useRouter()
  const pathname = usePathname()
  const sp = useSearchParams()
  const sensors = useDragSensors()

  const [prefsReady, setPrefsReady] = useState(false)
  const [projectId, setProjectId] = useState<string | null>(fixedProject)
  const [swimlane, setSwimlane] = useState<Swimlane>('none')
  const [chips, setChips] = useState<string[]>([])
  const [q, setQ] = useState('')
  const qServer = useDebounced(q.trim(), 350)
  const [data, setData] = useState<BoardPayload | null>(null)
  const [columns, setColumns] = useState<BoardColumn[]>([])
  const [failed, setFailed] = useState(false)
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const [dragId, setDragId] = useState<string | null>(null)
  const [wipAsk, setWipAsk] = useState<{ id: string; move: MoveInput; column: BoardColumn } | null>(null)
  const saved = useRef('')
  const seq = useRef(0)
  const fellBack = useRef(false)
  const fixedRef = useRef(fixedProject)
  const columnsRef = useRef(columns)
  columnsRef.current = columns
  const quick = useMemo(() => parseQuick(chips), [chips])

  useEffect(() => {
    fixedRef.current = fixedProject
    if (fixedProject) setProjectId(fixedProject)
  }, [fixedProject])

  // Swimlane, quick filters and project come back from the viewer's saved board preferences.
  useEffect(() => {
    let live = true
    const apply = (board: BoardConfig) => {
      if (!live) return
      const lane = board.swimlane && SWIMLANES.includes(board.swimlane) ? board.swimlane : 'none'
      const filters = Array.isArray(board.quickFilters) ? board.quickFilters.filter(c => typeof c === 'string') : []
      const project = fixedRef.current ?? board.projectId ?? null
      setSwimlane(lane)
      setChips(filters)
      setProjectId(project)
      saved.current = JSON.stringify({ swimlane: lane, projectId: project, quickFilters: filters })
      setPrefsReady(true)
    }
    api<TaskPreferences & { preferences?: TaskPreferences }>('/api/admin/tasks/preferences')
      .then(({ ok, data: body }) => apply(ok ? ((body.preferences ?? body).board ?? {}) : {}))
      .catch(() => apply({}))
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    if (!prefsReady) return
    const board = { swimlane, projectId, quickFilters: chips.slice(0, 20) }
    const json = JSON.stringify(board)
    if (json === saved.current) return
    const id = setTimeout(() => {
      saved.current = json
      api('/api/admin/tasks/preferences', { method: 'PATCH', json: { board } }).catch(() => {})
    }, 600)
    return () => clearTimeout(id)
  }, [prefsReady, swimlane, projectId, chips])

  const load = useCallback(async () => {
    const mine = ++seq.current
    const p = new URLSearchParams()
    if (projectId) p.set('project', projectId)
    if (quick.mine) p.set('mine', '1')
    if (quick.recent) p.set('recent', '1')
    if (qServer) p.set('q', qServer)
    const qs = p.toString()
    try {
      const { ok, data: body } = await api<BoardPayload>(`/api/admin/tasks/board${qs ? `?${qs}` : ''}`)
      if (mine !== seq.current) return
      if (!ok || !Array.isArray(body.columns)) throw new Error(body.error)
      setData(body)
      setColumns(body.columns)
      setFailed(false)
    } catch {
      if (mine !== seq.current) return
      // A project kept in the preferences may be gone: fall back to the default project once.
      if (projectId && !fixedRef.current && !fellBack.current) {
        fellBack.current = true
        setProjectId(null)
        return
      }
      setFailed(true)
    }
  }, [projectId, quick.mine, quick.recent, qServer])

  useEffect(() => {
    if (prefsReady) void load()
  }, [prefsReady, load])

  // The side panel may have changed the issue: refresh when it closes.
  const issueParam = sp.get('issue')
  const lastIssue = useRef(issueParam)
  useEffect(() => {
    if (lastIssue.current && !issueParam) void load()
    lastIssue.current = issueParam
  }, [issueParam, load])

  const openIssue = useCallback(
    (key: string) => {
      const p = new URLSearchParams(sp.toString())
      p.set('issue', key)
      router.replace(`${pathname}?${p}`, { scroll: false })
    },
    [sp, router, pathname]
  )

  const epics = useMemo(() => data?.epics ?? [], [data])
  const epicIds = useMemo(() => new Set(epics.map(e => e.id)), [epics])
  const allCards = useMemo(() => columns.flatMap(c => c.issues), [columns])
  const visible = useMemo(() => columns.map(c => ({ ...c, issues: c.issues.filter(i => cardMatches(i, q, quick)) })), [columns, q, quick])
  const lanes = useMemo(() => buildLanes(visible.flatMap(c => c.issues), swimlane, epics), [visible, swimlane, epics])
  const { cells, cellOf } = useMemo(() => {
    const cells = new Map<string, { statusId: string; cards: IssueCard[] }>()
    const cellOf = new Map<string, string>()
    for (const lane of lanes) for (const c of visible) cells.set(cellIdOf(lane.key, c.status.id), { statusId: c.status.id, cards: [] })
    for (const c of visible) {
      for (const card of c.issues) {
        const id = cellIdOf(laneKeyOf(card, swimlane, epicIds), c.status.id)
        cells.get(id)?.cards.push(card)
        cellOf.set(card.id, id)
      }
    }
    return { cells, cellOf }
  }, [lanes, visible, swimlane, epicIds])
  const shown = useMemo(() => Object.fromEntries(visible.map(c => [c.status.id, c.issues.length])), [visible])

  /** Optimistic: the board changes at once and goes back if the server says no. */
  const requestMove = useCallback(
    async (id: string, move: MoveInput, force = false) => {
      const now = columnsRef.current
      const from = now.find(c => c.issues.some(i => i.id === id))
      const to = now.find(c => c.status.id === move.statusId) ?? from
      if (!from || !to) return
      if (data && !transitionAllowed(data.project, from.status.id, to.status.id)) {
        toast.error(t('board.errors.transition'))
        return
      }
      if (!force && to !== from && columnFull(to)) {
        setWipAsk({ id, move, column: to })
        return
      }
      setColumns(applyMove(now, id, move))
      try {
        const { ok, data: res } = await api<{ issue: IssueCard; code?: string }>(`/api/admin/tasks/issues/${id}/move`, {
          method: 'POST',
          json: force ? { ...move, force: true } : move,
        })
        if (ok && res.issue) {
          setColumns(cs => replaceCard(cs, res.issue))
          return
        }
        setColumns(now)
        if (res.code === 'wip' && !force) {
          setWipAsk({ id, move, column: to })
          return
        }
        toast.error(res.code === 'transition' ? t('board.errors.transition') : res.error || t('board.errors.move'))
      } catch {
        setColumns(now)
        toast.error(t('board.errors.move'))
      }
    },
    [data, toast, t]
  )

  const moveGroupsFor = (card: IssueCard) => (): MoveGroup[] => {
    const now = columnsRef.current
    const col = now.find(c => c.issues.some(i => i.id === card.id))
    if (!col) return []
    const at = col.issues.findIndex(i => i.id === card.id)
    const rest = col.issues.filter(i => i.id !== card.id)
    return [
      {
        label: t('board.move.position'),
        options: [
          { key: 'top', label: t('board.move.top'), disabled: at === 0, onSelect: () => void requestMove(card.id, { statusId: col.status.id, beforeId: null, afterId: rest[0]?.id ?? null }) },
          { key: 'bottom', label: t('board.move.bottom'), disabled: at === col.issues.length - 1, onSelect: () => void requestMove(card.id, { statusId: col.status.id, beforeId: rest[rest.length - 1]?.id ?? null, afterId: null }) },
        ],
      },
      {
        label: t('board.move.status'),
        options: now.map(c => ({
          key: c.status.id,
          label: statusName(c.status),
          current: c === col,
          disabled: c === col || (!!data && !transitionAllowed(data.project, col.status.id, c.status.id)),
          onSelect: () => void requestMove(card.id, { statusId: c.status.id, beforeId: null, afterId: c.issues[0]?.id ?? null }),
        })),
      },
    ]
  }

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragId(null)
    if (!over) return
    const id = String(active.id)
    const onList = isContainerId(over.id)
    const to = onList ? String(over.id) : cellOf.get(String(over.id))
    const target = to ? cells.get(to) : undefined
    if (!cellOf.get(id) || !target) return
    const place = dropPlacement(target.cards.map(c => c.id), id, onList ? null : String(over.id), droppedBelow(active, over))
    if (place) void requestMove(id, { statusId: target.statusId, ...place })
  }

  const keyOf = (id: UniqueIdentifier) => allCards.find(c => c.id === String(id))?.key ?? ''
  const columnOf = (id: UniqueIdentifier) => {
    const cell = isContainerId(id) ? String(id) : cellOf.get(String(id))
    const status = cell ? cells.get(cell)?.statusId : undefined
    return statusName(columns.find(c => c.status.id === status)?.status)
  }
  const announcements: Announcements = {
    onDragStart: ({ active }) => t('board.dnd.start', { key: keyOf(active.id) }),
    onDragOver: ({ active, over }) => (over ? t('board.dnd.over', { key: keyOf(active.id), column: columnOf(over.id) }) : t('board.dnd.away', { key: keyOf(active.id) })),
    onDragEnd: ({ active, over }) => (over ? t('board.dnd.end', { key: keyOf(active.id), column: columnOf(over.id) }) : t('board.dnd.cancel', { key: keyOf(active.id) })),
    onDragCancel: ({ active }) => t('board.dnd.cancel', { key: keyOf(active.id) }),
  }

  if (!data) {
    if (!failed) return <BoardSkeleton />
    return (
      <ErrorState
        body={t('board.errors.load')}
        actionNode={
          <FormButton type="button" onClick={() => { setFailed(false); void load() }}>
            {t('board.retry')}
          </FormButton>
        }
      />
    )
  }

  const sprintId = data.sprint?.state === 'active' ? data.sprint.id : null
  const createIn = (c: BoardColumn) => (
    <QuickCreate projectId={data.project.id} statusId={c.status.id} sprintId={sprintId} onCreated={card => setColumns(cs => appendCard(cs, card.statusId ?? c.status.id, card))} />
  )
  const empty = columns.every(c => c.total === 0)
  const dragCard = dragId ? allCards.find(c => c.id === dragId) : undefined

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SprintLine sprint={data.sprint} />
        <ProjectPicker
          value={projectId ?? data.project.id}
          onChange={id => {
            setProjectId(id)
            setData(null)
            setCollapsed(new Set())
          }}
        />
      </div>
      {failed && <p className="text-xs text-red-600 dark:text-red-400">{t('board.errors.load')}</p>}

      {empty ? (
        <EmptyState title={t('board.empty.title')} body={t('board.empty.body')} actionNode={canWrite && columns[0] && <div className="w-64">{createIn(columns[0])}</div>} />
      ) : (
        <>
          <BoardToolbar
            q={q}
            onQ={setQ}
            cards={allCards}
            people={data.people}
            chips={chips}
            onChips={setChips}
            swimlane={swimlane}
            onSwimlane={setSwimlane}
            onOpen={openIssue}
          />
          <DndContext
            sensors={sensors}
            collisionDetection={collide}
            onDragStart={({ active }) => setDragId(String(active.id))}
            onDragEnd={onDragEnd}
            onDragCancel={() => setDragId(null)}
            accessibility={{ announcements, screenReaderInstructions: { draggable: t('board.dnd.instructions') } }}
          >
            {/* The board's own white card, so the grey columns and the white cards on them stand out. */}
            <div className="rounded-xl border border-border-default bg-surface-elevated p-3 pb-0 max-md:px-4">
              <BoardLanes
                columns={columns}
                shown={shown}
                lanes={lanes}
                cardsIn={(lane, status) => cells.get(cellIdOf(lane, status))?.cards ?? []}
                cellId={cellIdOf}
                collapsed={collapsed}
                onToggleLane={key => setCollapsed(s => (s.has(key) ? new Set([...s].filter(k => k !== key)) : new Set([...s, key])))}
                onOpen={openIssue}
                moveGroupsFor={canWrite ? moveGroupsFor : undefined}
                footer={canWrite ? createIn : undefined}
              />
            </div>
            <DragOverlay>{dragCard ? <BoardCardView card={dragCard} onOpen={() => {}} lifted /> : null}</DragOverlay>
          </DndContext>
          {(chips.length > 0 || q.trim() !== '') && !visible.some(c => c.issues.length) && <p className="text-center text-sm text-foreground-muted">{t('board.noMatches')}</p>}
        </>
      )}

      <ConfirmDialog
        open={!!wipAsk}
        title={t('board.wip.title')}
        message={wipAsk ? t('board.wip.message', { column: statusName(wipAsk.column.status), limit: wipAsk.column.status.wipLimit ?? 0 }) : ''}
        confirmLabel={t('board.wip.confirm')}
        onClose={ok => {
          const ask = wipAsk
          setWipAsk(null)
          if (ok && ask) void requestMove(ask.id, ask.move, true)
        }}
      />
    </div>
  )
}
