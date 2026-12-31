'use client'

import { useState, type ReactNode } from 'react'
import { FileClock, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useDraftLock } from '@/hooks/useDraftLock'
import { useDraftCounts, useDraftsList, type DraftListItem, type DraftsScope } from '@/hooks/useDraftsList'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { NO_REQUESTS } from '@/lib/client/draft-lock-client'
import { DataTable, DraftLockBadge, HandoverDialog, IncomingRequests, RequestControls, TakeoverDialog, Tabs, useActionToast, useListSort, type DataCol } from '@/components/admin/kit'
import { isToFinalise } from '@/lib/admin/draft-publish'
import { ChangesNote, NotReadyNote, PublishButton, useDraftBulkActions } from './DraftPublish'

// A list page's Drafts tab (one draft type, or a comma list with a Type column): one list, "Who is editing", with
// publish / delete and claim / hand over / take over / request / approve on each row, and publish / delete for several.

const SORT_NS = 'drafts'

const ghost =
  'control-sm inline-flex items-center border border-border-secondary bg-surface text-xs text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50'
const accent =
  'control-sm inline-flex items-center border border-accent-500/40 bg-accent-500/10 text-xs font-semibold text-accent-500 hover:bg-accent-500/20 disabled:opacity-50'
const danger =
  'control-sm inline-flex items-center gap-1 border border-red-500/40 text-xs text-red-600 dark:text-red-400 hover:bg-red-500/10 disabled:opacity-50'

// Types where the whole entity is the draft: deleting removes it, not an edit of something live.
// Values are message keys under drafts.whole.
const WHOLE: Record<string, string> = {
  mailer: 'mailer',
  invoice: 'invoice',
  quotation: 'quotation',
  purchase_order: 'purchaseOrder',
  po_new: 'poNew',
  po_receive: 'poReceive',
  cash_sale: 'cashSale',
  scenario: 'scenario',
  google_ads_campaign: 'googleAdsCampaign',
  meta_ads_campaign: 'metaAdsCampaign',
  rfq_reply: 'rfqReply',
}
// Catalog types: a never-published entity is its own draft (its edit link has no ?draft=).
const CATALOG = new Set(['product', 'brand', 'category', 'coupon', 'review_form'])

function deleteMessage(r: DraftListItem, holder: string | null, t: (key: string, values?: Record<string, string>) => string): string {
  const whole = WHOLE[r.resourceType]
  const what = whole
    ? t(`drafts.whole.${whole}`) // i18n-keys: admin.core.drafts.whole.*
    : CATALOG.has(r.resourceType) && !r.editHref.includes('draft=')
      ? t('drafts.table.neverPublished', { type: r.typeLabel.toLowerCase() })
      : t('drafts.table.changesLost')
  return holder ? `${t('drafts.table.holderEditing', { name: holder })}\n\n${what}` : what
}

const rowKey = (r: DraftListItem) => `${r.resourceType}:${r.resourceId}:${r.lock?.epoch ?? 0}:${r.lock?.ownerId ?? ''}`

function Owner({ r }: { r: DraftListItem }) {
  const t = useTranslations('admin.core')
  const l = r.lock
  if (isToFinalise(r.resourceType, r.ref)) return <span className="text-xs font-medium text-amber-700 dark:text-amber-400">{t('drafts.oneList.toFinalise')}</span>
  if (!l?.ownerId) return <span className="text-xs text-foreground-muted">{t('drafts.table.unclaimed')}</span>
  if (!l.ownerCanEdit) return <span className="text-xs text-foreground-muted">{t('drafts.table.cannotEdit', { name: l.ownerName ?? t('drafts.table.admin') })}</span>
  return <DraftLockBadge lock={l} mine={r.isMine} />
}

/** A page's own action on a row (an invoice's Finalise), shown with the row's actions to those who may write. */
export type DraftRowExtra = (r: DraftListItem, onChanged: () => void) => ReactNode
/** A page's own line under a row's name (an invoice's order number and amount). */
export type DraftRowNote = (r: DraftListItem) => ReactNode

/** Publish / claim / release / hand over / take over / request / approve / delete for one row. Its own lock state; no presence. */
function RowLockActions({ r, onChanged, extra }: { r: DraftListItem; onChanged: () => void; extra?: DraftRowExtra }) {
  const canWrite = useCanWrite(r.writeScope)
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const confirm = useConfirm()
  const [dialog, setDialog] = useState<'handover' | 'takeover' | null>(null)
  const lock = useDraftLock({
    resourceType: r.resourceType,
    resourceId: r.resourceId,
    presence: false,
    initial: { lock: r.lock, draftExists: true, isMine: r.isMine, canEdit: r.canEdit, canTakeOver: r.canTakeOver, canDiscard: r.canDiscard },
    initialRequests: r.requests,
  })
  if (!canWrite) return null
  const done = (ok: boolean) => {
    if (ok) onChanged()
    return ok
  }
  // The dialogs act through this copy so a handover / takeover also refreshes the list.
  const dialogLock = {
    ...lock,
    handover: async (to: string) => done(await lock.handover(to)),
    takeover: async (reason: string) => done(await lock.takeover(reason)),
  }
  const buttons: ReactNode[] = []
  if (r.canPublish && !lock.closed) buttons.push(<PublishButton key="publish" r={r} onDone={onChanged} />)
  const own = extra?.(r, onChanged)
  if (own) buttons.push(<span key="extra" className="contents">{own}</span>)
  const requests = lock.requests ?? NO_REQUESTS
  const incoming = lock.isMine ? requests.incoming : []
  if (lock.isMine) {
    buttons.push(
      <button key="handover" type="button" className={ghost} disabled={lock.busy} onClick={() => setDialog('handover')}>
        {t('drafts.table.handOver')}
      </button>,
      <button key="release" type="button" className={ghost} disabled={lock.busy} onClick={async () => done(await lock.release())}>
        {t('drafts.table.release')}
      </button>
    )
  } else if (lock.claimable) {
    buttons.push(
      <button
        key="claim"
        type="button"
        className={accent}
        disabled={lock.busy}
        onClick={async () => {
          if (done(await lock.claim())) toast.success(t('drafts.table.claimed'))
        }}
      >
        {t('drafts.table.claim')}
      </button>
    )
  } else if (lock.lock?.ownerId && !lock.closed) {
    buttons.push(
      <RequestControls
        key="request"
        size="sm"
        mine={requests.mine}
        holderName={lock.lock.ownerName}
        busy={lock.busy}
        onRequest={message => lock.requestAccess(message)}
        onCancel={() => lock.cancelRequest()}
      />
    )
    if (lock.canTakeOver)
      buttons.push(
        <button key="takeover" type="button" className={accent} disabled={lock.busy} onClick={() => setDialog('takeover')}>
          {t('drafts.takeOver')}
        </button>
      )
  }
  if (lock.canDiscard && !lock.closed) {
    const l = lock.lock
    const holder = l?.ownerId && l.ownerCanEdit && !lock.isMine ? (l.ownerName ?? t('drafts.table.anotherAdmin')) : null
    buttons.push(
      <button
        key="delete"
        type="button"
        className={danger}
        disabled={lock.busy}
        onClick={async () => {
          const cancel = r.resourceType === 'purchase_order'
          const ok = await confirm({
            title: cancel ? t('drafts.table.cancelPoTitle') : t('drafts.table.deleteTitle'),
            message: deleteMessage(r, holder, t),
            confirmLabel: cancel ? t('drafts.table.cancelPo') : tc('actions.delete'),
            cancelLabel: t('drafts.keep'),
            variant: 'danger',
          })
          if (ok) done(await lock.discard())
        }}
      >
        <Trash2 className="h-3.5 w-3.5" />
        {tc('actions.delete')}
      </button>
    )
  }
  if (!buttons.length) return null
  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex flex-wrap items-center justify-end gap-1.5">{buttons}</div>
      {incoming.length > 0 && (
        <div className="w-full max-w-md text-xs">
          <IncomingRequests
            requests={incoming}
            size="sm"
            busy={lock.busy}
            onApprove={async id => done(await lock.approve(id))}
            onDecline={(id, response) => lock.decline(id, response)}
          />
        </div>
      )}
      <HandoverDialog lock={dialogLock} open={dialog === 'handover'} onClose={() => setDialog(null)} />
      <TakeoverDialog lock={dialogLock} open={dialog === 'takeover'} onClose={() => setDialog(null)} />
    </div>
  )
}

/** Tab label for a list page's Drafts tab, with a live count. `count` replaces it when the tab lists more than edit-drafts. */
export function DraftsTabLabel({ type, label, count }: { type: string; label?: string; count?: number }) {
  const t = useTranslations('admin.core')
  const { counts } = useDraftCounts(type)
  const n = count ?? counts?.every ?? 0
  return (
    <span className="inline-flex items-center gap-1.5">
      {label ?? t('drafts.tabLabel')}
      {n > 0 && <span className="rounded-full bg-accent-500/15 px-1.5 text-[11px] font-semibold text-accent-500">{n}</span>}
    </span>
  )
}

/** Body of a list page's Drafts tab: the one list of drafts. `actions` sit in its header (start a new draft); `rowExtra` / `rowNote` add a page's own row action / line. */
export default function PageDrafts({ type, actions, rowExtra, rowNote }: { type: string; actions?: ReactNode; rowExtra?: DraftRowExtra; rowNote?: DraftRowNote }) {
  const { counts, refresh: refreshCounts } = useDraftCounts(type)
  const [scope, setScope] = useState<DraftsScope>('every')
  const t = useTranslations('admin.core')
  const tabs = [
    { id: 'every' as const, label: t('drafts.table.tabAll', { count: counts?.every ?? 0 }) },
    { id: 'mine' as const, label: t('drafts.table.tabMine', { count: counts?.mine ?? 0 }) },
    { id: 'unclaimed' as const, label: t('drafts.table.tabUnclaimed', { count: counts?.unclaimed ?? 0 }) },
  ]
  return (
    <section data-card="" className="space-y-3 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileClock className="h-4 w-4 shrink-0 text-accent-500" />
          <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('drafts.table.whoIsEditing')}</h2>
        </div>
        {actions}
      </div>
      <Tabs tabs={tabs} value={scope} onChange={setScope} />
      <DraftsTable type={type} scope={scope} onChanged={() => void refreshCounts()} rowExtra={rowExtra} rowNote={rowNote} />
    </section>
  )
}

/** Lock table of one scope. `type` '' = every type the admin can read; `showType` adds the Type column. */
export function DraftsTable({ type, scope, onChanged, showType, rowExtra, rowNote }: { type: string; scope: DraftsScope; onChanged: () => void; showType?: boolean; rowExtra?: DraftRowExtra; rowNote?: DraftRowNote }) {
  const t = useTranslations('admin.core')
  const fmt = useStoreFormatters()
  const ago = (at: string | null | undefined) => (at ? fmt.relativeTime(at) : '—')
  const { sort, dir } = useListSort(SORT_NS)
  const list = useDraftsList(scope, type, sort, dir)
  const refresh = () => {
    void list.refresh()
    onChanged()
  }
  const bulk = useDraftBulkActions(refresh)
  const canAct = list.rows.some(r => r.canPublish || r.canDiscard)
  const entity = (r: DraftListItem) => (
    <div className="min-w-0 break-words">
      <Link href={ap(r.editHref)} className="font-medium text-foreground hover:text-accent-500 hover:underline">
        {r.label}
      </Link>
      <p className="text-[11px] text-foreground-muted empty:hidden">
        <ChangesNote r={r} />
        {rowNote?.(r)}
      </p>
    </div>
  )
  const actions = (r: DraftListItem) => (
    // The least width keeps two buttons side by side, else they stack one per line beside a long name.
    <div className="flex flex-col items-end gap-1 md:min-w-[12rem]">
      <RowLockActions r={r} onChanged={refresh} extra={rowExtra} />
      <NotReadyNote r={r} />
    </div>
  )
  const cols: DataCol<DraftListItem>[] = [
    // Wraps: on one line a long name pushed the holder and the row's own buttons out of view.
    { key: 'entity', label: t('drafts.table.colDraft'), sortParam: 'label', wrap: true, render: entity },
    ...((showType ?? type.includes(','))
      ? [{ key: 'type', label: t('drafts.table.colType'), hideBelow: 'md' as const, render: (r: DraftListItem) => <span className="text-foreground-secondary">{r.typeLabel}</span> }]
      : []),
    { key: 'owner', label: t('drafts.table.colOwner'), sortParam: 'owner', render: r => <Owner r={r} /> },
    {
      key: 'started',
      label: t('drafts.table.colStarted'),
      hideBelow: 'lg',
      sortParam: 'started',
      sortType: 'date',
      render: r => <span className="whitespace-nowrap text-foreground-secondary">{ago(r.lock?.startedAt)}</span>,
    },
    {
      key: 'active',
      label: t('drafts.table.colLastActive'),
      sortParam: 'active',
      sortType: 'date',
      render: r => <span className="whitespace-nowrap text-foreground-secondary">{ago(r.lock?.lastActiveAt ?? r.updatedAt)}</span>,
    },
    { key: 'viewers', label: t('drafts.table.colViewers'), num: true, hideBelow: 'md', sortParam: 'viewers', render: r => <span className="text-foreground-secondary">{r.viewers || '—'}</span> },
    { key: 'actions', label: '', render: actions },
  ]

  return (
      <DataTable<DraftListItem>
        rows={list.rows}
        cols={cols}
        rowKey={rowKey}
        loading={list.loading}
        infinite={list.infinite}
        noun={t('drafts.table.noun')}
        sortNs={SORT_NS}
        bare
        selectable={canAct}
        tickCards
        bulkActions={canAct ? bulk : undefined}
        mobileCard={r => (
          <div data-list-card="" className="space-y-2 rounded-xl border border-border-default bg-surface-elevated px-3 py-2.5">
            {/* The holder has a line of its own: beside a long name it was cut to a letter. */}
            <div className="min-w-0">
              {entity(r)}
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <Owner r={r} />
                <span className="text-[11px] text-foreground-muted">{t('drafts.table.activeAgo', { ago: ago(r.lock?.lastActiveAt ?? r.updatedAt) })}</span>
              </div>
            </div>
            {actions(r)}
          </div>
        )}
        empty={
          scope === 'mine'
            ? { title: t('drafts.table.emptyMineTitle'), body: t('drafts.table.emptyMineBody') }
            : scope === 'every'
              ? { title: t('drafts.oneList.emptyEveryTitle'), body: t('drafts.oneList.emptyEveryBody') }
              : scope === 'all'
                ? { title: t('drafts.table.emptyAllTitle') }
                : { title: t('drafts.table.emptyUnclaimedTitle'), body: t('drafts.table.emptyUnclaimedBody') }
        }
      />
  )
}
