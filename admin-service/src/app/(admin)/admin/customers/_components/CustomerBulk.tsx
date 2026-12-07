'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Ban, CheckCircle2, Flag, Tag, X } from 'lucide-react'
import { Dialog, fieldInputCls, useActionToast } from '@/components/admin/kit'
import { api } from '@/components/admin/kit/core'
import type { BulkAction } from '@/components/admin/kit/data-table'

type Row = { id: string }
type Action = 'activate' | 'deactivate' | 'flag' | 'add_tag' | 'remove_tag'
type Asking = { action: 'flag' | 'add_tag' | 'remove_tag'; rows: Row[] }

const TITLE_KEY = { flag: 'flag', add_tag: 'addTag', remove_tag: 'removeTag' }

/** Bulk actions of the customers list; `dialog` asks for the tag or flag reason and must be rendered. */
export function useCustomerBulk() {
  const t = useTranslations('admin.customers')
  const tc = useTranslations('common')
  const router = useRouter()
  const toast = useActionToast()
  const [asking, setAsking] = useState<Asking | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  async function run(action: Action, rows: Row[], extra: { tag?: string; reason?: string } = {}) {
    const res = await api<{ updated?: number; error?: string }>('/api/admin/customers/bulk', {
      method: 'POST',
      json: { action, ids: rows.map(r => r.id), ...extra },
    })
    if (!res.ok) return toast.error(res.data.error || t('customers.bulk.failed'))
    toast.success(t('customers.bulk.done', { count: res.data.updated ?? 0 }))
    router.refresh()
  }

  const ask = (action: Asking['action'], rows: Row[]) => {
    setText('')
    setAsking({ action, rows })
  }

  async function submit() {
    if (!asking) return
    setBusy(true)
    await run(asking.action, asking.rows, asking.action === 'flag' ? { reason: text.trim() } : { tag: text.trim() })
    setBusy(false)
    setAsking(null)
  }

  const icon = (I: typeof Ban) => <I className="h-3.5 w-3.5" />
  const actions: BulkAction<Row>[] = [
    { key: 'add_tag', label: t('customers.bulk.addTag'), icon: icon(Tag), scope: 'customers:write', onRun: rows => ask('add_tag', rows) },
    { key: 'remove_tag', label: t('customers.bulk.removeTag'), icon: icon(X), scope: 'customers:write', onRun: rows => ask('remove_tag', rows) },
    { key: 'activate', label: t('customers.bulk.activate'), icon: icon(CheckCircle2), scope: 'customers:write', confirm: t('customers.bulk.activateConfirm'), onRun: rows => run('activate', rows).then(() => {}) },
    { key: 'deactivate', label: t('customers.bulk.deactivate'), icon: icon(Ban), scope: 'customers:write', danger: true, confirm: t('customers.bulk.deactivateConfirm'), onRun: rows => run('deactivate', rows).then(() => {}) },
    { key: 'flag', label: t('customers.bulk.flag'), icon: icon(Flag), scope: 'customers:write', danger: true, onRun: rows => ask('flag', rows) },
  ]

  const label = asking?.action === 'flag' ? t('customers.bulk.reason') : t('customers.bulk.tag')
  const dialog = (
    <Dialog
      open={!!asking}
      onClose={() => setAsking(null)}
      // i18n-keys: admin.customers.customers.bulk.*
      title={asking ? t(`customers.bulk.${TITLE_KEY[asking.action]}`) : ''}
      description={asking ? t('customers.bulk.selected', { count: asking.rows.length }) : undefined}
      zIndex="z-[300]"
      footer={
        <>
          <button type="button" onClick={() => setAsking(null)} className="control-md border border-border-default text-foreground">
            {tc('actions.cancel')}
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={busy || (asking?.action !== 'flag' && !text.trim())}
            className="control-md bg-accent-500 font-medium text-white hover:bg-accent-600 disabled:opacity-50"
          >
            {t('customers.bulk.apply')}
          </button>
        </>
      }
    >
      <label htmlFor="customer-bulk-text" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
        {label}
      </label>
      <input
        id="customer-bulk-text"
        value={text}
        maxLength={asking?.action === 'flag' ? 500 : 60}
        onChange={e => setText(e.target.value)}
        className={fieldInputCls}
      />
    </Dialog>
  )

  return { actions, dialog }
}
