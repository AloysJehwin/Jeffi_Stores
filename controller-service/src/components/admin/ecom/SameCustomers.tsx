'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Combine, Undo2, Users } from 'lucide-react'
import { Badge, Card, EmptyState, ErrorState, FormButton, ListSkeleton, Table, when, type Col } from '@/components/admin/kit'
import { ActionButton } from '@/components/admin/kit/actions'
import { CardTable } from '@/components/admin/kit/card-table'
import { Pager, usePagedRows } from '@/components/admin/kit/pager'
import { StackedCard } from '@/components/admin/kit/stacked-card'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useActionToast } from '@/components/admin/kit/toast'
import type { CustomerCard, MergeRecord, SameGroup } from '@controller/lib/customers/types'
import BusinessLinks from './BusinessLinks'
import { MergeCustomersDialog } from './MergeCustomers'

// "Same customer?" on the customers page: customers that share a mailbox, phone or tax number, each group with Merge,
// and the past merges (folded, paged) with Undo. Refreshes by itself after a merge or an undo. Merge and Undo are grey,
// with the reason, for anyone the server wouldn't let merge (mayMerge, lib/customers/merge-access).
// i18n-keys: controller.console.tenants.same.*

export interface SameData { groups: SameGroup[]; total: number; merges: MergeRecord[]; mayMerge?: boolean }
type Load = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; data: SameData }

function Person({ c }: { c: CustomerCard }) {
  const t = useTranslations('controller.console.tenants.same')
  return (
    <div className="min-w-0 space-y-0.5">
      <div className="text-sm font-medium text-foreground break-all">{c.email}</div>
      <div className="text-xs text-foreground-muted break-all">
        {[c.name, c.phone, t('since', { date: when(c.createdAt) })].filter(Boolean).join(' · ')}
      </div>
      <BusinessLinks list={c.businesses} empty={t('noBusiness')} />
    </div>
  )
}

const groupKey = (g: SameGroup) => g.customers.map(c => c.id).join('|')

/** On a phone a group is a card: its customers on top, why they look alike, then Merge. */
function GroupCards({ groups, cols, noun }: { groups: SameGroup[]; cols: Col<SameGroup>[]; noun: string }) {
  const { shown, pager } = usePagedRows(groups)
  return (
    <div className="min-w-0 space-y-3">
      {shown.map(g => (
        <StackedCard key={groupKey(g)} r={g} cols={cols} />
      ))}
      <Pager control={pager} noun={noun} />
    </div>
  )
}

export default function SameCustomers() {
  const t = useTranslations('controller.console.tenants.same')
  const phone = useIsMobile()
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [round, setRound] = useState(0)
  const [group, setGroup] = useState<SameGroup | null>(null)
  const reload = useCallback(() => setRound(r => r + 1), [])

  useEffect(() => {
    let live = true
    fetch('/api/admin/ecom/customers/same')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: SameData) => live && setLoad({ state: 'ready', data }))
      .catch(() => live && setLoad(l => (l.state === 'ready' ? l : { state: 'failed' })))
    return () => {
      live = false
    }
  }, [round])

  if (load.state === 'loading') return <ListSkeleton kpis={0} rows={4} cols={3} header={false} />
  if (load.state === 'failed')
    return <ErrorState title={t('loadFailed')} actionNode={<FormButton type="button" variant="secondary" onClick={reload}>{t('retry')}</FormButton>} />

  const { groups, total, merges, mayMerge = false } = load.data
  const cols: Col<SameGroup>[] = [
    {
      key: 'customers',
      label: t('colCustomers'),
      wrap: true,
      render: g => (
        <div className="space-y-3 divide-y divide-border-default/60">
          {g.customers.map(c => (
            <div key={c.id} className="pt-3 first:pt-0">
              <Person c={c} />
            </div>
          ))}
        </div>
      ),
    },
    {
      key: 'why',
      label: t('colWhy'),
      render: g => (
        <span className="flex flex-wrap gap-1">
          {g.reasons.map(r => (
            <Badge key={r} tone="amber">{t(`reason.${r}`)}</Badge>
          ))}
        </span>
      ),
    },
    { key: 'merge', label: '', num: true, render: g => <ActionButton action={{ label: t('merge'), icon: Combine, disabled: !mayMerge, onClick: () => setGroup(g) }} /> },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <Card title={t('title')} hint={total > groups.length ? t('more', { shown: groups.length, total }) : t('hint')}>
        {!mayMerge && <p className="mb-3 text-sm text-foreground-muted">{t('locked')}</p>}
        {groups.length ? (
          phone ? <GroupCards groups={groups} cols={cols} noun={t('noun')} /> : <Table rows={groups} cols={cols} rowKey={groupKey} noun={t('noun')} />
        ) : (
          <EmptyState bare icon={<Users className="h-5 w-5" />} title={t('empty')} body={t('emptyBody')} />
        )}
      </Card>
      <PastMerges merges={merges} onChange={reload} mayMerge={mayMerge} />
      <MergeCustomersDialog
        open={!!group}
        customers={group?.customers ?? []}
        onClose={() => setGroup(null)}
        onDone={() => {
          setGroup(null)
          reload()
        }}
      />
    </div>
  )
}

/** The latest merges, folded at first; each not yet undone has Undo (grey without mayMerge). */
export function PastMerges({ merges, onChange, mayMerge = false }: { merges: MergeRecord[]; onChange: () => void; mayMerge?: boolean }) {
  const t = useTranslations('controller.console.tenants.same.merges')
  const toast = useActionToast()
  const [open, setOpen] = useState(false)
  const undo = async (m: MergeRecord) => {
    const res = await fetch(`/api/admin/ecom/customers/merges/${m.id}/undo`, { method: 'POST' }).catch(() => null)
    const data = res ? await res.json().catch(() => ({})) : {}
    if (res?.ok && data.ok) {
      toast.success(t('undoDone'))
      onChange()
      return
    }
    const known = ['undone', 'laterMerge', 'notFound', 'payout'].includes(data.error)
    toast.error(known ? t(`undoRefused.${data.error}`, { store: data.store ?? '' }) : t('undoFailed'))
    if (known) onChange()
  }
  const who = (p: MergeRecord['main']) => p.email ?? p.name ?? p.id
  const cols: Col<MergeRecord>[] = [
    { key: 'kept', label: t('colKept'), wrap: true, render: m => <span className="break-all">{who(m.main)}</span> },
    { key: 'merged', label: t('colMerged'), wrap: true, render: m => <span className="break-all">{who(m.merged)}</span> },
    { key: 'businesses', label: t('colBusinesses'), num: true, hideUnder: 'md', render: m => m.businesses },
    {
      key: 'when',
      label: t('colWhen'),
      sort: m => m.createdAt,
      sortType: 'date',
      render: m => (
        <span className="text-xs text-foreground-secondary">
          {when(m.createdAt)}
          {m.mergedBy && <span className="block text-foreground-muted break-all">{t('by', { who: m.mergedBy })}</span>}
        </span>
      ),
    },
    {
      key: 'undo',
      label: '',
      num: true,
      render: m =>
        m.undoneAt ? (
          <Badge tone="muted">{t('undone')}</Badge>
        ) : (
          <ActionButton
            action={{
              label: t('undo'),
              icon: Undo2,
              confirm: { title: t('undoTitle'), message: `${t('undoMessage', { email: who(m.merged) })} ${t('signedOut')}`, confirmLabel: t('undo'), variant: 'danger' },
              disabled: !mayMerge,
              onClick: () => undo(m),
            }}
          />
        ),
    },
  ]
  return (
    <Card
      title={t('title')}
      action={
        merges.length > 0 && (
          <FormButton type="button" variant="secondary" onClick={() => setOpen(o => !o)} aria-expanded={open}>
            {open ? t('hide') : t('show', { count: merges.length })}
          </FormButton>
        )
      }
    >
      {!merges.length ? (
        <p className="text-sm text-foreground-muted">{t('empty')}</p>
      ) : (
        open && (
          <>
            {!mayMerge && <p className="mb-3 text-sm text-foreground-muted">{t('locked')}</p>}
            <CardTable rows={merges} cols={cols} rowKey={m => m.id} noun={t('noun')} />
          </>
        )
      )}
    </Card>
  )
}
