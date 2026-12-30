'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Pause, Play, Plus, SquarePen, Users } from 'lucide-react'
import { ActionButton, Card, CardTable, Dialog, ErrorState, FormButton, FormField, NumberInput, StatusBadge, TableSkeleton, api, count, money, when, type Col, type KitAction, type StatusMap } from '@/components/admin/kit'
import { useToast } from '@/contexts/ToastContext'
import type { Campaign } from '@controller/lib/ecom-campaigns/types'
import { OUTCOME_DAYS } from '@controller/lib/ecom-campaigns/types'
import { SCENARIOS } from '@controller/lib/ecom-campaigns/scenarios/catalog'
import type { ScenarioPerson, ScenarioState } from '@controller/lib/ecom-campaigns/scenarios/setup'
import { total } from './Brought'
import PauseSetting from './PauseSetting'
import { API, HOME, rate, useLoad, useT, type T } from './shared'

// i18n-keys: controller.marketing.campaigns.scenarios.items.*
// i18n-keys: controller.marketing.campaigns.scenarios.groups.*
// i18n-keys: controller.marketing.campaigns.scenarios.state.*
// i18n-keys: controller.marketing.campaigns.scenarios.channels.*
// i18n-keys: controller.marketing.campaigns.scenarios.template.*
// i18n-keys: controller.marketing.campaigns.scenarios.hold.*

type State = 'none' | 'off' | 'on' | 'paused'
const stateOf = (s: ScenarioState): State =>
  !s.campaign || s.campaign.status === 'cancelled' ? 'none' : s.campaign.status === 'draft' ? 'off' : s.campaign.status === 'paused' ? 'paused' : 'on'

const stateMap = (t: T): StatusMap => ({
  none: { label: t('campaigns.scenarios.state.none'), tone: 'muted' },
  off: { label: t('campaigns.scenarios.state.off'), tone: 'muted' },
  on: { label: t('campaigns.scenarios.state.on'), tone: 'green' },
  paused: { label: t('campaigns.scenarios.state.paused'), tone: 'amber' },
})

/** The platform's own automatic campaigns: who each one finds now, its switch and its results. */
export default function ScenarioList({ canWrite }: { canWrite: boolean }) {
  const t = useT()
  const router = useRouter()
  const { showToast, showConfirm } = useToast()
  const { data, error, loading, reload } = useLoad<{ scenarios: ScenarioState[] }>(`${API}/scenarios`)
  const [shown, setShown] = useState<ScenarioState | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  if (loading && !data) return <TableSkeleton rows={8} cols={5} />
  if (error || !data) return <ErrorState body={error ?? undefined} />

  async function setUp(s: ScenarioState, after = s.after) {
    setBusy(s.key)
    const r = await api<{ campaign: Campaign }>(`${API}/scenarios/${s.key}`, { method: 'POST', json: { after } })
    setBusy(null)
    if (!r.ok) return showToast(r.data.error || t('campaigns.common.failed'), 'error')
    if (stateOf(s) === 'none') {
      showToast(t('campaigns.scenarios.done.setUp'), 'success')
      return router.push(`${HOME}/${r.data.campaign.id}`)
    }
    showToast(t('campaigns.scenarios.done.saved'), 'success')
    setShown(null)
    reload()
  }

  async function turn(s: ScenarioState, on: boolean) {
    const name = t(`campaigns.scenarios.items.${s.key}.name`)
    if (on) {
      const ok = await showConfirm({
        title: t('campaigns.scenarios.confirm.title', { name }),
        message: t('campaigns.scenarios.confirm.body', { n: count(s.people) }),
        confirmText: t('campaigns.scenarios.actions.on'),
        type: 'warning',
      })
      if (!ok) return
    }
    setBusy(s.key)
    const action = !on ? 'pause' : stateOf(s) === 'paused' ? 'resume' : 'schedule'
    const r = await api(`${API}/${s.campaign!.id}/action`, { method: 'POST', json: { action } })
    setBusy(null)
    if (!r.ok) return showToast(r.data.error || t('campaigns.common.failed'), 'error')
    showToast(t(on ? 'campaigns.scenarios.done.on' : 'campaigns.scenarios.done.paused'), 'success')
    reload()
  }

  const card = (s: ScenarioState) => {
    const state = stateOf(s)
    const main: KitAction =
      state === 'none' ? { label: t('campaigns.scenarios.actions.setUp'), icon: Plus, onClick: () => setUp(s) }
      : state === 'on' ? { label: t('campaigns.scenarios.actions.pause'), icon: Pause, onClick: () => turn(s, false) }
      : { label: t('campaigns.scenarios.actions.on'), icon: Play, onClick: () => turn(s, true) }
    return (
      <Card
        key={s.key}
        title={t(`campaigns.scenarios.items.${s.key}.name`)}
        hint={t(`campaigns.scenarios.items.${s.key}.what`)}
        action={<StatusBadge status={state} map={stateMap(t)} />}
      >
        <div className="space-y-3">
          <p className="text-sm text-foreground">
            {t(`campaigns.scenarios.items.${s.key}.when`, { n: s.after })}{' '}
            <span className="text-foreground-muted">{t(`campaigns.scenarios.channels.${channelsOf(s)}`)}</span>
          </p>
          {s.error ? <p className="text-sm text-red-600 dark:text-red-400">{t('campaigns.scenarios.unread')}</p> : <Figures s={s} t={t} />}
          {s.held > 0 && <p className="text-xs text-foreground-muted">{t('campaigns.scenarios.held', { n: s.held })}</p>}
          {(s.template === 'waiting' || s.template === 'missing') && (
            <p className="break-words text-xs text-foreground-muted">{t(`campaigns.scenarios.template.${s.template}`, { slug: SCENARIOS[s.key].whatsapp!.slug })}</p>
          )}
          <div className="flex flex-wrap gap-2">
            {canWrite && <ActionButton action={{ ...main, busy: busy === s.key }} variant={state === 'on' ? 'secondary' : 'primary'} />}
            <ActionButton action={{ label: t('campaigns.scenarios.actions.people'), icon: Users, onClick: () => setShown(s) }} />
            {state !== 'none' && <ActionButton action={{ label: t('campaigns.scenarios.actions.open'), icon: SquarePen, href: `${HOME}/${s.campaign!.id}` }} />}
          </div>
        </div>
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-foreground-muted">{t('campaigns.scenarios.intro')}</p>
      {/* A phone shows the scenarios first. */}
      <div className="empty:hidden max-md:order-last"><PauseSetting canWrite={canWrite} onSaved={reload} /></div>
      {(['start', 'customer'] as const).map(g => {
        const rows = data.scenarios.filter(s => SCENARIOS[s.key].group === g)
        return rows.length > 0 && (
          <section key={g} className="space-y-3">
            <h2 className="text-sm font-semibold text-foreground">{t(`campaigns.scenarios.groups.${g}`)}</h2>
            <div className="grid gap-4 lg:grid-cols-2">{rows.map(card)}</div>
          </section>
        )
      })}
      {shown && <People key={shown.key} s={shown} canWrite={canWrite} busy={busy === shown.key} onClose={() => setShown(null)} onSave={after => setUp(shown, after)} />}
    </div>
  )
}

const channelsOf = (s: ScenarioState) => {
  const { email, whatsapp } = SCENARIOS[s.key]
  return email && whatsapp ? 'both' : email ? 'email' : 'whatsapp'
}

function Figures({ s, t }: { s: ScenarioState; t: T }) {
  const c = s.campaign
  const items: [string, string][] = [
    [t('campaigns.scenarios.figures.people'), count(s.people)],
    ...(s.template ? ([[t('campaigns.scenarios.figures.whatsapp'), count(s.whatsapp)]] as [string, string][]) : []),
    ...(c ? ([
      [t('campaigns.scenarios.figures.sent'), count(c.sent)],
      [t('campaigns.scenarios.figures.opened'), rate(c.opened, c.sent)],
      [t('campaigns.scenarios.figures.clicked'), rate(c.clicked, c.sent)],
    ] as [string, string][]) : []),
  ]
  const b = c?.brought
  return (
    <>
      <FigureRow items={items} />
      {!!c?.sent && b && (
        <div className="space-y-1">
          <p className="text-xs text-foreground-muted">{t('campaigns.brought.within', { days: OUTCOME_DAYS })}</p>
          <FigureRow
            items={[
              ...(['signed_up', 'started', 'paid', 'back', ...(total(b.took) ? (['took', 'used'] as const) : [])] as const).map((k): [string, string] => [t(`campaigns.brought.${k}`), count(total(b[k]))]),
              [t('campaigns.brought.monthly'), money(total(b.monthly))],
            ]}
          />
        </div>
      )}
    </>
  )
}

const FigureRow = ({ items }: { items: [string, string][] }) => (
  <dl className="grid grid-cols-3 gap-3 sm:grid-cols-5">
    {items.map(([label, value]) => (
      <div key={label} className="min-w-0">
        <dt className="break-words text-xs text-foreground-muted">{label}</dt>
        <dd className="text-lg font-semibold tabular-nums text-foreground">{value}</dd>
      </div>
    ))}
  </dl>
)

/** Who matches now with the details we hold, and the wait that decides it. */
function People({ s, canWrite, busy, onClose, onSave }: { s: ScenarioState; canWrite: boolean; busy: boolean; onClose: () => void; onSave: (after: number) => void }) {
  const t = useT()
  const { unit, min, max } = SCENARIOS[s.key]
  const [after, setAfter] = useState<number | ''>(s.after)
  const valid = after !== '' && after >= min && after <= max
  const { data, error, loading } = useLoad<{ people: ScenarioPerson[] }>(`${API}/scenarios/${s.key}?after=${valid ? after : s.after}`)
  const cols: Col<ScenarioPerson>[] = [
    { key: 'name', label: t('campaigns.scenarios.people.name'), render: p => <span className="font-medium text-foreground">{p.name || p.company || p.email || p.phone}</span>, sort: p => p.name ?? '', wrap: true },
    { key: 'store', label: t('campaigns.scenarios.people.store'), render: p => p.company || '-', hideUnder: 'md', wrap: true },
    { key: 'city', label: t('campaigns.scenarios.people.city'), render: p => p.city || '-', hideUnder: 'lg' },
    {
      key: 'contact', label: t('campaigns.scenarios.people.contact'), wrap: true,
      render: p => (
        <span className="[overflow-wrap:anywhere]">
          {p.email}
          {p.phone && <span className="block text-xs text-foreground-muted">{p.phone}</span>}
        </span>
      ),
    },
    { key: 'whatsapp', label: t('campaigns.scenarios.people.whatsapp'), render: p => (p.unsubscribed ? t('campaigns.scenarios.people.unsubscribed') : t(`campaigns.consent.${p.consent}`)), hideUnder: 'sm' },
    { key: 'written', label: t('campaigns.scenarios.people.written'), render: p => (p.written_at ? when(p.written_at) : '-'), hideUnder: 'sm' },
    {
      key: 'hold', label: t('campaigns.scenarios.people.hold'), wrap: true,
      render: p => p.hold ? (
        <span>
          {t(`campaigns.scenarios.hold.${p.hold.reason}`)}
          <span className="block text-xs text-foreground-muted">{p.hold.until ? t('campaigns.scenarios.people.freeOn', { date: when(p.hold.until) }) : t('campaigns.scenarios.people.freeLater')}</span>
        </span>
      ) : '-',
    },
  ]
  return (
    <Dialog open onClose={onClose} title={t(`campaigns.scenarios.items.${s.key}.name`)} description={t(`campaigns.scenarios.items.${s.key}.what`)} size="xl">
      <div className="space-y-4">
        {max > min && (
          <div className="flex flex-wrap items-end gap-3">
            <FormField label={t(unit === 'days' ? 'campaigns.scenarios.wait.days' : 'campaigns.scenarios.wait.hours')} htmlFor="scenario-wait" hint={t('campaigns.scenarios.wait.hint', { min, max })}>
              <NumberInput id="scenario-wait" min={min} max={max} value={after} disabled={!canWrite} onChange={e => setAfter(e.target.value === '' ? '' : Math.round(Number(e.target.value)))} />
            </FormField>
            {canWrite && s.campaign && after !== s.after && (
              <FormButton type="button" pending={busy} disabled={!valid} onClick={() => onSave(after as number)}>{t('campaigns.scenarios.wait.save')}</FormButton>
            )}
          </div>
        )}
        {error ? <ErrorState body={error} /> : loading && !data ? <TableSkeleton rows={4} cols={4} /> : !data?.people.length ? (
          <p className="text-sm text-foreground-muted">{t('campaigns.scenarios.people.none')}</p>
        ) : (
          <CardTable rows={data.people} cols={cols} rowKey={p => p.email ?? p.phone ?? ''} noun={t('campaigns.scenarios.people.noun')} />
        )}
      </div>
    </Dialog>
  )
}
