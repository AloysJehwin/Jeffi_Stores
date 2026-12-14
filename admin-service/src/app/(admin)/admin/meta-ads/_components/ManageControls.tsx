'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Archive, Copy, Pencil, Rocket, Trash2 } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import DatePicker from '@/components/ui/DatePicker'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField, MoneyInput, TextInput } from '@/components/admin/kit/form'
import { fromYmd, toYmd } from './wizard/draft'

export type ManageLevel = 'campaign' | 'adset' | 'ad'
type Pending = Record<string, unknown>

/** Row fields the console sends for campaigns, ad sets and ads (only the ones used here). */
export interface ManageRow {
  id: string
  name: string
  status: string | null
  dailyBudget?: number | null
  lifetimeBudget?: number | null
  budgetLevel?: 'campaign' | 'adset'
  pausedChildren?: number
  startTime?: string | null
  endTime?: string | null
  campaignBudget?: boolean
}

const hasBudget = (level: ManageLevel, r: ManageRow) => (level === 'campaign' && r.budgetLevel === 'campaign') || (level === 'adset' && !r.campaignBudget)

function EditDialog({ level, row, onClose, onSubmit }: { level: ManageLevel; row: ManageRow; onClose: () => void; onSubmit: (p: Pending) => void }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const type = row.dailyBudget != null ? 'daily' : 'lifetime'
  const amount0 = Number(row.dailyBudget ?? row.lifetimeBudget ?? 0)
  const withBudget = hasBudget(level, row) && amount0 > 0
  const [name, setName] = useState(row.name)
  const [amount, setAmount] = useState(amount0 ? String(amount0) : '')
  const [start, setStart] = useState(toYmd(row.startTime))
  const [end, setEnd] = useState(toYmd(row.endTime))
  const start0 = toYmd(row.startTime)
  const end0 = toYmd(row.endTime)
  const budgetChanged = withBudget && Number(amount) > 0 && Number(amount) !== amount0
  const payload: Pending = {
    action: 'edit',
    level,
    id: row.id,
    ...(name.trim() && name.trim() !== row.name ? { name: name.trim() } : {}),
    ...(budgetChanged ? { budget: { type, amount: Number(amount) } } : {}),
    ...(level === 'adset' && start !== start0 ? { start: fromYmd(start, 'start') } : {}),
    ...(level === 'adset' && end !== end0 ? { end: fromYmd(end, 'end') } : {}),
  }
  const changed = Object.keys(payload).length > 3
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('metaAds.manage.editTitle', { name: row.name })}
      size="md"
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>
            {tc('actions.cancel')}
          </FormButton>
          <FormButton type="button" disabled={!changed} onClick={() => onSubmit(payload)}>
            {t('metaAds.budget.preview')}
          </FormButton>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label={t('metaAds.cols.name')}>
          <TextInput value={name} maxLength={200} onChange={e => setName(e.target.value)} />
        </FormField>
        {withBudget && (
          <FormField label={t(type === 'daily' ? 'metaAds.manage.dailyBudget' : 'metaAds.manage.lifetimeBudget')} hint={t('metaAds.manage.budgetHint')}>
            <MoneyInput min={0} value={amount} onChange={e => setAmount(e.target.value)} />
          </FormField>
        )}
        {level === 'adset' && row.campaignBudget && <p className="text-xs text-foreground-muted">{t('metaAds.manage.campaignHoldsBudget')}</p>}
        {level === 'adset' && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormField label={t('metaAds.wizard.campaign.start')}>
              <DatePicker clearable value={start} onChange={setStart} aria-label={t('metaAds.wizard.campaign.start')} placeholder={t('metaAds.wizard.campaign.startPlaceholder')} />
            </FormField>
            <FormField label={t('metaAds.wizard.campaign.end')}>
              <DatePicker clearable min={start || undefined} value={end} onChange={setEnd} aria-label={t('metaAds.wizard.campaign.end')} placeholder={t('metaAds.wizard.campaign.endPlaceholder')} />
            </FormField>
          </div>
        )}
      </div>
    </Dialog>
  )
}

/** Edit, duplicate, archive, delete and (for a paused campaign with paused parts) launch; each goes through PreviewApply via onPending. */
export default function ManageControls({ level, row, onPending }: { level: ManageLevel; row: ManageRow; onPending: (p: Pending) => void }) {
  const t = useTranslations('admin.marketing')
  const [edit, setEdit] = useState(false)
  const act = (action: 'duplicate' | 'archive' | 'delete') => onPending({ action, level, id: row.id })
  return (
    <>
      <IconButton icon={Pencil} label={t('metaAds.manage.edit')} size="sm" onClick={() => setEdit(true)} />
      {level === 'campaign' && row.status === 'PAUSED' && (row.pausedChildren ?? 0) > 0 && (
        <IconButton icon={Rocket} label={t('metaAds.manage.launch')} size="sm" onClick={() => onPending({ action: 'launch', id: row.id })} />
      )}
      <IconButton icon={Copy} label={t('metaAds.manage.duplicate')} size="sm" onClick={() => act('duplicate')} />
      <IconButton icon={Archive} label={t('metaAds.manage.archive')} size="sm" onClick={() => act('archive')} />
      <IconButton icon={Trash2} label={t('metaAds.manage.delete')} size="sm" variant="danger" onClick={() => act('delete')} />
      {edit && (
        <EditDialog
          level={level}
          row={row}
          onClose={() => setEdit(false)}
          onSubmit={p => {
            setEdit(false)
            onPending(p)
          }}
        />
      )}
    </>
  )
}
