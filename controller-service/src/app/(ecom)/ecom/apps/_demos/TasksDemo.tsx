'use client'

import { useTranslations } from 'next-intl'
import { ListTodo, UserRoundPlus, CheckCircle2, BarChart3 } from 'lucide-react'
import { type DemoStep } from './kit'
import { Alarm, Bar, Chip, Film, Head, Press, Row, Show, Status, Tick, type Tone } from './motion-a'
import { Avatar } from './motion-b'

export default function TasksDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'due', label: t('apps.demos.tasks.stepDue'), icon: ListTodo },
    { id: 'assign', label: t('apps.demos.tasks.stepAssign'), icon: UserRoundPlus },
    { id: 'done', label: t('apps.demos.tasks.stepDone'), icon: CheckCircle2 },
    { id: 'overview', label: t('apps.demos.tasks.stepOverview'), icon: BarChart3 },
  ]
  const tasks: { title: string; bucket: string; tone: Tone; prio: string }[] = [
    { title: t('apps.demos.tasks.callBack', { name: 'Ananya Iyer' }), bucket: t('apps.demos.tasks.overdue', { n: 2 }), tone: 'bad', prio: t('apps.demos.tasks.urgent') },
    { title: t('apps.demos.tasks.checkReturn', { id: 'RT-07' }), bucket: t('apps.demos.tasks.today'), tone: 'warn', prio: t('apps.demos.tasks.high') },
    { title: t('apps.demos.tasks.sendQuote', { name: 'Kaveri Traders' }), bucket: t('apps.demos.tasks.inDays', { n: 3 }), tone: 'neutral', prio: t('apps.demos.tasks.medium') },
  ]
  const team = [{ name: 'Priya S.', open: 4, done: 12 }, { name: 'Dev P.', open: 2, done: 9 }, { name: 'Meera N.', open: 5, done: 7 }]
  return (
    <Film steps={STEPS} beats={[4, 3, 4, 4]} caption={t('apps.demos.tasks.caption')}>
      {(step, beat) => (
        <>
          {step === 'due' && (
            <div className="space-y-2">
              {tasks.map((k, i) => (
                <Show key={k.title} when={beat > i} x={-16} y={0}>
                  <Alarm on={i === 0 && beat >= 3} className="bg-surface-elevated"><Row title={k.title} sub={`${k.prio} · ${k.bucket}`} right={<Chip tone={k.tone}>{k.bucket}</Chip>} /></Alarm>
                </Show>
              ))}
              <Show when={beat >= 4}><Chip icon={ListTodo}>{t('apps.demos.tasks.auto')}</Chip></Show>
            </div>
          )}

          {step === 'assign' && (
            <>
              <Row title={tasks[0].title} sub={tasks[0].prio} right={<Chip tone="bad">{tasks[0].bucket}</Chip>} />
              <div className="mt-3 flex items-center gap-3">
                <Avatar name={beat >= 2 ? 'Dev P.' : 'Priya S.'} tone={beat >= 2 ? 1 : 0} />
                <Status tone={beat >= 2 ? 'ok' : 'neutral'} label={beat >= 2 ? t('apps.demos.tasks.reassigned', { name: 'Dev P.' }) : t('apps.demos.tasks.assignedTo', { name: 'Priya S.' })} />
              </div>
              <Show when={beat >= 1} className="mt-3"><Chip tone="bad">{t('apps.demos.tasks.priority', { level: t('apps.demos.tasks.urgent') })}</Chip></Show>
            </>
          )}

          {step === 'done' && (
            <div className="space-y-2">
              <Row lead={<Tick on={beat >= 2} />} title={tasks[1].title} sub={beat >= 2 ? t('apps.demos.tasks.completed') : tasks[1].bucket} right={beat >= 2 ? <Chip tone="ok">{t('apps.demos.tasks.completed')}</Chip> : undefined} />
              <Show when={beat >= 1}><Press label={t('apps.demos.tasks.markComplete')} done={beat >= 2} doneLabel={t('apps.demos.tasks.completed')} /></Show>
              <Show when={beat >= 3}><Row title={t('apps.demos.tasks.reopen')} sub={t('apps.demos.tasks.reopenNote')} /></Show>
              <Show when={beat >= 4}><p className="text-sm text-foreground-secondary">{t('apps.demos.tasks.empty')}</p></Show>
            </div>
          )}

          {step === 'overview' && (
            <>
              <Head title={t('apps.demos.tasks.byAssignee')} />
              <div className="space-y-2">
                {team.map((m, i) => (
                  <Show key={m.name} when={beat > i} x={16} y={0}>
                    <div className="rounded-2xl bg-surface-elevated px-3 py-2">
                      <div className="flex items-center justify-between gap-2 text-sm"><span className="font-semibold">{m.name}</span><span className="text-xs text-foreground-muted">{t('apps.demos.tasks.openDone', { open: m.open, done: m.done })}</span></div>
                      <Bar pct={beat > i ? (m.done / (m.open + m.done)) * 100 : 0} className="mt-1.5" />
                    </div>
                  </Show>
                ))}
              </div>
              <Show when={beat >= 4} className="mt-3"><Chip>{t('apps.demos.tasks.avgTime', { hours: 5 })}</Chip></Show>
            </>
          )}
        </>
      )}
    </Film>
  )
}
