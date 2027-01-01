'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { useActionToast } from '@/components/admin/kit/toast'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { productChannel, type ProductChannel } from '@/lib/channels/product-channels'
import { useCounted, type Picked } from './ChannelChoice'

// The stock number a sales channel shows. With stock validation off it is the channel's own: typed here, for one product
// or option, or for all that are ticked, and taken to the channel at once. With it on it follows the inventory.

const MAX = 999_999
const whole = (v: string): number | null => (/^\d{1,6}$/.test(v.trim()) ? Number(v) : null)

type Saved = { saved: number; products: number; sent: 'now' | 'later' | 'file' | 'no_account'; problem: string | null }
export type SaveStock = (target: Picked, quantity: number) => Promise<boolean>

/** Saves a number and says where it is now. */
export function useSaveStock(channel: ProductChannel, onSaved: () => void): SaveStock {
  const t = useTranslations('admin.marketing.channelProducts.stock')
  const toast = useActionToast()
  const counted = useCounted()
  const { name } = productChannel(channel)
  return async (target, quantity) => {
    const r = await api<Saved>(`/api/admin/channels/${channel}/products`, { method: 'POST', json: { action: 'stock', quantity, ...target } }).catch(() => null)
    if (!r?.ok) {
      toast.result({ ok: false, error: r?.data?.error })
      return false
    }
    const { saved, sent, problem } = r.data
    // i18n-keys: admin.marketing.channelProducts.stock.sent.*
    const sub = problem ?? t(`sent.${sent}`, { channel: name })
    const done = saved > 1 ? t('savedMany', counted(saved)) : t('saved')
    if (problem) toast.warning(done, { sub })
    else toast.success(done, { sub })
    onSaved()
    return true
  }
}

/** A number to type over; it is saved with Enter or on leaving the field. */
export function StockField({ value, label, onSave }: { value: number | null; label: string; onSave: (n: number) => Promise<boolean> }) {
  const [text, setText] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const shown = text ?? (value == null ? '' : String(value))
  const bad = text !== null && whole(text) === null

  async function save() {
    const n = text === null ? null : whole(text)
    if (n === null || n === value) return setText(null)
    setBusy(true)
    await onSave(n)
    setBusy(false)
    setText(null)
  }
  return (
    <input
      type="text"
      inputMode="numeric"
      value={shown}
      disabled={busy}
      aria-label={label}
      aria-invalid={bad || undefined}
      onChange={e => setText(e.target.value)}
      onFocus={e => e.target.select()}
      onBlur={() => void save()}
      onKeyDown={e => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') setText(null)
      }}
      className={`h-control-sm max-md:h-control w-20 rounded-lg border bg-surface-elevated px-2 text-end text-sm tabular-nums text-foreground disabled:opacity-50 ${bad ? 'border-red-500' : 'border-border-default'}`}
    />
  )
}

export interface StockEdit {
  /** The store may type numbers here: stock validation is off and the person may write. */
  editable: boolean
  save: SaveStock
}

/** The number a product or option shows on the channel, to type over where that is allowed. */
export function ListedStock({ value, name, target, edit }: { value: number | null; name: string; target: Picked; edit: StockEdit }) {
  const t = useTranslations('admin.marketing.channelProducts.stock')
  const f = useStoreFormatters()
  if (value == null) return <span className="text-foreground-muted">-</span>
  if (edit.editable) return <StockField value={value} label={t('of', { product: name })} onSave={n => edit.save(target, n)} />
  return <span className={`tabular-nums ${value > 0 ? 'text-foreground' : 'text-red-600 dark:text-red-400'}`}>{f.number(value)}</span>
}

/** One number for all that are ticked. */
export function StockDialog({ channel, products, onSave, onClose }: { channel: ProductChannel; products: number; onSave: (n: number) => Promise<boolean>; onClose: () => void }) {
  const t = useTranslations('admin.marketing.channelProducts.stock')
  const tc = useTranslations('common')
  const counted = useCounted()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const n = whole(text)

  async function save() {
    if (n === null) return
    setBusy(true)
    const ok = await onSave(n)
    setBusy(false)
    if (ok) onClose()
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('set')}
      description={t('setFor', { ...counted(products), channel: productChannel(channel).name })}
      footer={
        <>
          <button type="button" onClick={onClose} className="control-md border border-border-default text-foreground hover:bg-surface-secondary">
            {tc('actions.cancel')}
          </button>
          <button type="button" onClick={() => void save()} disabled={busy || n === null} className="control-md bg-accent-500 font-medium text-white hover:bg-accent-600 disabled:opacity-50">
            {tc('actions.save')}
          </button>
        </>
      }
    >
      <form
        onSubmit={e => {
          e.preventDefault()
          void save()
        }}
      >
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium text-foreground-secondary">{t('title')}</span>
          <input
            type="text"
            inputMode="numeric"
            autoFocus
            value={text}
            maxLength={String(MAX).length}
            onChange={e => setText(e.target.value)}
            className="h-control w-full rounded-lg border border-border-default bg-surface-elevated px-3 text-sm tabular-nums text-foreground"
          />
        </label>
        <p className="mt-2 text-xs text-foreground-muted">{t('each')}</p>
      </form>
    </Dialog>
  )
}
