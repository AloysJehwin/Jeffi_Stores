'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { DndContext, DragOverlay, type Announcements, type DragEndEvent, type UniqueIdentifier } from '@dnd-kit/core'
import { CheckCircle2, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { ConfirmDialog, ErrorState, FormButton, Sk, api, useActionToast } from '@/components/admin/kit'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { BacklogPayload, BulkAction, IssueCard, MoveInput, Priority, Sprint } from '@/lib/tasks/types'
import ProjectPicker from '../common/ProjectPicker'
import QuickCreate from '../common/QuickCreate'
import { cardMatches, dropPlacement, isContainerId, parseQuick, type Placement } from '../board/board-logic'
import { collide, droppedBelow, useDragSensors } from '../board/dnd'
import BoardToolbar from '../board/BoardToolbar'
import type { MoveGroup } from '../board/MoveMenu'
import { useDebounced } from '../board/use-debounced'
import { BACKLOG, appendTo, pointsOf, rangeIds, relocate, replaceIn, sectionOf, sectionOfDropId, sprintIdOf, type Lists } from './backlog-logic'
import { BacklogRowView } from './BacklogRow'
import BacklogSection from './BacklogSection'
import BulkBar from './BulkBar'
import { CompleteSprintDialog, SprintFormDialog } from './SprintDialogs'

// Backlog and sprint planning: active and planned sprints above the backlog; drag rows between them.

type DialogState = { kind: 'edit' | 'start' | 'complete' | 'delete'; sprint: Sprint } | null

const iconBtn = 'control-sm control-icon relative hit-44 text-foreground-muted hover:bg-surface-elevated focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500'

function BacklogSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true">
      <Sk className="h-8 w-full max-w-md" />
      {[3, 5].map((n, i) => (
        <div key={i} className="overflow-hidden rounded-xl border border-border-default bg-surface-elevated">
          <div className="bg-surface-secondary px-3 py-2.5">
            <Sk className="h-4 w-40" />
          </div>
          {Array.from({ length: n }).map((_, j) => (
            <div key={j} className="flex items-center gap-3 border-b border-border-default px-3 py-3 last:border-b-0">
              <Sk className="h-4 w-4" />
              <Sk className="h-3 w-16" />
              <Sk className="h-3 flex-1" />
              <Sk className="h-5 w-5 rounded-full" />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

export default function BacklogClient({ projectId: fixedProject = null }: { projectId?: string | null }) {
  // Readers see sprints and backlog: no drag, selection, sprint actions or quick create.
  const canWrite = useCanWrite('tasks')
  const t = useTranslations('admin.tasks')
  const toast = useActionToast()
  const router = useRouter()
  const pathname = usePathname()
  const sp = useSearchParams()
  const sensors = useDragSensors()

  const [projectId, setProjectId] = useState<string | null>(fixedProject)
  const [q, setQ] = useState('')
  const qServer = useDebounced(q.trim(), 350)
  const [chips, setChips] = useState<string[]>([])
  const [data, setData] = useState<BacklogPayload | null>(null)
  const [lists, setLists] = useState<Lists>({})
  const [failed, setFailed] = useState(false)
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [anchor, setAnchor] = useState<string | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<DialogState>(null)
  const [busy, setBusy] = useState(false)
  const listsRef = useRef(lists)
  listsRef.current = lists
  const seq = useRef(0)
  const quick = useMemo(() => parseQuick(chips), [chips])

  useEffect(() => {
    if (fixedProject) setProjectId(fixedProject)
  }, [fixedProject])

  const load = useCallback(async () => {
    const mine = ++seq.current
    const p = new URLSearchParams()
    if (projectId) p.set('project', projectId)
    if (qServer) p.set('q', qServer)
    const qs = p.toString()
    try {
      const { ok, data: body } = await api<BacklogPayload>(`/api/admin/tasks/backlog${qs ? `?${qs}` : ''}`)
      if (mine !== seq.current) return
      if (!ok || !Array.isArray(body.backlog)) throw new Error(body.error)
      const next: Lists = { [BACKLOG]: body.backlog }
      for (const s of body.sprints) next[s.id] = s.issues
      setData(body)
      setLists(next)
      setSelected(sel => new Set([...sel].filter(id => sectionOf(next, id))))
      setFailed(false)
    } catch {
      if (mine === seq.current) setFailed(true)
    }
  }, [projectId, qServer])

  useEffect(() => {
    void load()
  }, [load])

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

  const sprints = useMemo<Sprint[]>(() => {
    const all = data?.sprints ?? []
    return [...all.filter(s => s.state === 'active'), ...all.filter(s => s.state === 'planned')]
  }, [data])
  const active = sprints.find(s => s.state === 'active') ?? null
  const planned = sprints.filter(s => s.state === 'planned')
  const sections = [...sprints.map(s => ({ key: s.id, sprint: s as Sprint | null })), { key: BACKLOG, sprint: null as Sprint | null }]
  const visible = useMemo(() => {
    const out: Lists = {}
    for (const [k, v] of Object.entries(lists)) out[k] = v.filter(c => cardMatches(c, q, quick))
    return out
  }, [lists, q, quick])
  const allCards = useMemo(() => Object.values(lists).flat(), [lists])
  const order = sections.flatMap(s => (collapsed.has(s.key) ? [] : (visible[s.key] ?? []).map(c => c.id)))

  const onSelect = (id: string, shift: boolean) => {
    setSelected(sel => {
      const next = new Set(sel)
      if (shift && anchor) for (const x of rangeIds(order, anchor, id)) next.add(x)
      else if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    setAnchor(id)
  }

  /** Optimistic, like the board: the row moves at once and goes back if the server refuses. */
  const requestMove = async (id: string, toKey: string, place: Placement) => {
    const now = listsRef.current
    setLists(relocate(now, id, toKey, place))
    try {
      const body: MoveInput = { sprintId: sprintIdOf(toKey), beforeId: place.beforeId ?? null, afterId: place.afterId ?? null }
      const { ok, data: res } = await api<{ issue: IssueCard; code?: string }>(`/api/admin/tasks/issues/${id}/move`, { method: 'POST', json: body })
      if (ok && res.issue) {
        setLists(l => replaceIn(l, res.issue))
        return
      }
      setLists(now)
      toast.error(res.code === 'transition' ? t('board.errors.transition') : res.error || t('board.errors.move'))
    } catch {
      setLists(now)
      toast.error(t('board.errors.move'))
    }
  }

  const moveGroupsFor = (card: IssueCard) => (): MoveGroup[] => {
    const now = listsRef.current
    const here = sectionOf(now, card.id)
    const backlog = (now[BACKLOG] ?? []).filter(c => c.id !== card.id)
    const lastOf = (key: string) => (now[key] ?? []).filter(c => c.id !== card.id).pop()?.id ?? null
    return [
      {
        label: t('backlog.title'),
        options: [
          { key: 'top', label: t('backlog.move.top'), disabled: here === BACKLOG && now[BACKLOG]?.[0]?.id === card.id, onSelect: () => void requestMove(card.id, BACKLOG, { beforeId: null, afterId: backlog[0]?.id ?? null }) },
          { key: 'bottom', label: t('backlog.move.bottom'), disabled: here === BACKLOG && now[BACKLOG]?.[now[BACKLOG].length - 1]?.id === card.id, onSelect: () => void requestMove(card.id, BACKLOG, { beforeId: lastOf(BACKLOG), afterId: null }) },
        ],
      },
      {
        label: t('backlog.move.sprints'),
        options: sprints.map(s => ({ key: s.id, label: s.name, current: here === s.id, disabled: here === s.id, onSelect: () => void requestMove(card.id, s.id, { beforeId: lastOf(s.id), afterId: null }) })),
      },
    ].filter(g => g.options.length > 0)
  }

  const onDragEnd = ({ active: a, over }: DragEndEvent) => {
    setDragId(null)
    if (!over) return
    const id = String(a.id)
    const onList = isContainerId(over.id)
    const to = onList ? sectionOfDropId(String(over.id)) : sectionOf(visible, String(over.id))
    if (!sectionOf(lists, id) || !to || !visible[to]) return
    const place = dropPlacement(visible[to].map(c => c.id), id, onList ? null : String(over.id), droppedBelow(a, over))
    if (place) void requestMove(id, to, place)
  }

  const bulk = async (action: BulkAction, value: string | null) => {
    const ids = [...selected]
    if (!ids.length) return
    setBusy(true)
    try {
      const { ok, data: res } = await api<{ updated: number }>('/api/admin/tasks/bulk', { method: 'POST', json: { ids, action, value } })
      if (!ok) return toast.error(res.error || t('backlog.bulk.failed'))
      toast.success(t('backlog.bulk.updated', { count: res.updated ?? ids.length }))
      setSelected(new Set())
      await load()
    } catch {
      toast.error(t('backlog.bulk.failed'))
    } finally {
      setBusy(false)
    }
  }

  const createSprint = async () => {
    if (!data || busy) return
    setBusy(true)
    try {
      const { ok, data: res } = await api(`/api/admin/tasks/projects/${data.project.id}/sprints`, { method: 'POST', json: {} })
      if (!ok) return toast.error(res.error || t('backlog.errors.save'))
      toast.success(t('backlog.created'))
      await load()
    } catch {
      toast.error(t('backlog.errors.save'))
    } finally {
      setBusy(false)
    }
  }

  const deleteSprint = async (sprint: Sprint) => {
    try {
      const { ok, data: res } = await api(`/api/admin/tasks/sprints/${sprint.id}`, { method: 'DELETE' })
      if (!ok) return toast.error(res.error || t('backlog.errors.save'))
      toast.success(t('backlog.deleted'))
      await load()
    } catch {
      toast.error(t('backlog.errors.save'))
    }
  }

  const keyOf = (id: UniqueIdentifier) => allCards.find(c => c.id === String(id))?.key ?? ''
  const sectionName = (id: UniqueIdentifier) => {
    const key = isContainerId(id) ? sectionOfDropId(String(id)) : sectionOf(visible, String(id))
    return key === BACKLOG ? t('backlog.title') : (sprints.find(s => s.id === key)?.name ?? '')
  }
  const announcements: Announcements = {
    onDragStart: ({ active: a }) => t('board.dnd.start', { key: keyOf(a.id) }),
    onDragOver: ({ active: a, over }) => (over ? t('board.dnd.over', { key: keyOf(a.id), column: sectionName(over.id) }) : t('board.dnd.away', { key: keyOf(a.id) })),
    onDragEnd: ({ active: a, over }) => (over ? t('board.dnd.end', { key: keyOf(a.id), column: sectionName(over.id) }) : t('board.dnd.cancel', { key: keyOf(a.id) })),
    onDragCancel: ({ active: a }) => t('board.dnd.cancel', { key: keyOf(a.id) }),
  }

  if (!data) {
    if (!failed) return <BacklogSkeleton />
    return (
      <ErrorState
        body={t('backlog.errors.load')}
        actionNode={
          <FormButton type="button" onClick={() => { setFailed(false); void load() }}>
            {t('board.retry')}
          </FormButton>
        }
      />
    )
  }

  const statuses = data.project.statuses
  const dragCard = dragId ? allCards.find(c => c.id === dragId) : undefined
  const actionsFor = (s: Sprint) => {
    const issues = lists[s.id] ?? []
    return (
      <>
        {s.state === 'active' && (
          <FormButton type="button" variant="secondary" icon={CheckCircle2} onClick={() => setDialog({ kind: 'complete', sprint: s })}>
            {t('backlog.completeSprint')}
          </FormButton>
        )}
        {s.state === 'planned' && (
          <FormButton type="button" variant="secondary" icon={Play} disabled={!!active} {...(active ? { title: t('backlog.anotherActive') } : {})} onClick={() => setDialog({ kind: 'start', sprint: s })}>
            {t('backlog.startSprint')}
          </FormButton>
        )}
        <button type="button" aria-label={t('backlog.editSprint')} title={t('backlog.editSprint')} onClick={() => setDialog({ kind: 'edit', sprint: s })} className={`${iconBtn} hover:text-foreground`}>
          <Pencil className="h-3.5 w-3.5" />
        </button>
        {s.state === 'planned' && !issues.length && (
          <button type="button" aria-label={t('backlog.deleteSprint')} title={t('backlog.deleteSprint')} onClick={() => setDialog({ kind: 'delete', sprint: s })} className={`${iconBtn} hover:text-red-600`}>
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <BoardToolbar mode="backlog" q={q} onQ={setQ} cards={allCards} people={data.people} chips={chips} onChips={setChips} onOpen={openIssue} />
        <ProjectPicker
          value={projectId ?? data.project.id}
          onChange={id => {
            setProjectId(id)
            setData(null)
            setSelected(new Set())
          }}
        />
      </div>
      {failed && <p className="text-xs text-red-600 dark:text-red-400">{t('backlog.errors.load')}</p>}

      <DndContext
        sensors={sensors}
        collisionDetection={collide}
        onDragStart={({ active: a }) => setDragId(String(a.id))}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragId(null)}
        accessibility={{ announcements, screenReaderInstructions: { draggable: t('board.dnd.instructions') } }}
      >
        <div className="space-y-3">
          {sections.map(({ key, sprint }) => {
            const all = lists[key] ?? []
            return (
              <BacklogSection
                key={key}
                sectionKey={key}
                sprint={sprint}
                cards={visible[key] ?? []}
                count={all.length}
                points={pointsOf(all)}
                statuses={statuses}
                open={!collapsed.has(key)}
                onToggle={() => setCollapsed(c => (c.has(key) ? new Set([...c].filter(k => k !== key)) : new Set([...c, key])))}
                selected={selected}
                onSelect={canWrite ? onSelect : undefined}
                onOpen={openIssue}
                moveGroupsFor={canWrite ? moveGroupsFor : undefined}
                actions={
                  !canWrite ? undefined : sprint ? (
                    actionsFor(sprint)
                  ) : (
                    <FormButton type="button" variant="secondary" icon={Plus} pending={busy} onClick={() => void createSprint()}>
                      {t('backlog.createSprint')}
                    </FormButton>
                  )
                }
                footer={canWrite ? <QuickCreate projectId={data.project.id} sprintId={sprintIdOf(key)} onCreated={card => setLists(l => appendTo(l, key, card))} /> : undefined}
              />
            )
          })}
        </div>
        <DragOverlay>{dragCard ? <BacklogRowView card={dragCard} status={statuses.find(s => s.id === dragCard.statusId) ?? null} selected={false} onSelect={() => {}} onOpen={() => {}} lifted /> : null}</DragOverlay>
      </DndContext>

      {canWrite && selected.size > 0 && (
        <BulkBar
          count={selected.size}
          sprints={sprints}
          people={data.people}
          busy={busy}
          onMove={v => void bulk('sprint', v)}
          onAssign={v => void bulk('assign', v)}
          onPriority={(v: Priority) => void bulk('priority', v)}
          onClear={() => setSelected(new Set())}
        />
      )}

      {(dialog?.kind === 'edit' || dialog?.kind === 'start') && (
        <SprintFormDialog
          mode={dialog.kind}
          sprint={dialog.sprint}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null)
            void load()
          }}
        />
      )}
      {dialog?.kind === 'complete' && (
        <CompleteSprintDialog
          sprint={dialog.sprint}
          issues={lists[dialog.sprint.id] ?? []}
          planned={planned}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null)
            void load()
          }}
        />
      )}
      <ConfirmDialog
        open={dialog?.kind === 'delete'}
        variant="danger"
        title={dialog?.kind === 'delete' ? t('backlog.delete.title', { name: dialog.sprint.name }) : undefined}
        message={t('backlog.delete.message')}
        confirmLabel={t('backlog.deleteSprint')}
        onClose={ok => {
          const s = dialog?.sprint
          setDialog(null)
          if (ok && s) void deleteSprint(s)
        }}
      />
    </div>
  )
}
