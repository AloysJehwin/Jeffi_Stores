'use client'

import { useState } from 'react'
import { Loader2, LocateFixed, Plus, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { SupportMessage } from '@/lib/support/types'
import { chatPath, wa } from '../api'
import { cleanPhone, parseLocation } from './share-parse'

const field = 'h-9 max-md:h-control w-full rounded-lg border border-border-default bg-surface px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400'
const send = 'h-9 max-md:h-control rounded-lg bg-primary-500 px-3 text-xs font-medium text-white hover:bg-primary-600 disabled:opacity-50 inline-flex items-center gap-1.5'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

function Shell({ title, closeLabel, onClose, children }: { title: string; closeLabel: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div role="region" aria-label={title} className="border-t border-border-default bg-surface-secondary px-3 py-2.5 space-y-2">
      <div className="flex items-center">
        <p className="flex-1 text-xs font-semibold text-foreground-secondary">{title}</p>
        <button type="button" onClick={onClose} aria-label={closeLabel} className="h-7 max-md:h-control w-7 max-md:w-control rounded-full flex items-center justify-center text-foreground-muted hover:bg-surface">
          <X className="w-4 h-4" />
        </button>
      </div>
      {children}
    </div>
  )
}

async function share(chatId: string, body: Record<string, unknown>, toast: ReturnType<typeof useActionToast>, onSent: (m: SupportMessage) => void, onClose: () => void, ok: string, t: T) {
  const r = await wa.api<{ message?: SupportMessage }>(chatPath(chatId, 'share'), 'POST', body)
  if (!r.ok) {
    toast.error(r.status === 409 ? t('waThread.share.windowClosed') : (r.error ?? t('waThread.share.failed')))
    return false
  }
  if (r.data.message) onSent(r.data.message)
  toast.success(ok)
  onClose()
  return true
}

export function LocationForm({ chatId, windowOpen, onSent, onClose }: { chatId: string; windowOpen: boolean; onSent: (m: SupportMessage) => void; onClose: () => void }) {
  const t = useTranslations('admin.customers')
  const toast = useActionToast()
  const canWrite = useCanWrite('whatsapp')
  const [where, setWhere] = useState('')
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const point = parseLocation(where)
  const bad = !!where.trim() && !point

  const locate = () => {
    if (!navigator.geolocation) return void toast.error(t('waThread.share.noGeolocation'))
    navigator.geolocation.getCurrentPosition(
      p => setWhere(`${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`),
      () => toast.error(t('waThread.share.allowLocation'))
    )
  }
  const go = async () => {
    if (!point) return
    setBusy(true)
    await share(chatId, { type: 'location', lat: point.lat, lng: point.lng, ...(name.trim() ? { name: name.trim() } : {}), ...(address.trim() ? { address: address.trim() } : {}) }, toast, onSent, onClose, t('waThread.share.locationSent'), t)
    setBusy(false)
  }
  return (
    <Shell title={t('waThread.share.sendLocation')} closeLabel={t('waThread.share.closeLocation')} onClose={onClose}>
      <div className="flex gap-1.5">
        <input value={where} onChange={e => setWhere(e.target.value)} aria-label={t('waThread.share.mapsLabel')} aria-invalid={bad} placeholder={t('waThread.share.mapsPlaceholder')} className={field} />
        <button type="button" onClick={locate} className="h-9 max-md:h-control shrink-0 rounded-lg border border-border-default px-2.5 text-xs font-medium text-foreground-secondary hover:bg-surface inline-flex items-center gap-1.5">
          <LocateFixed className="w-3.5 h-3.5" /> {t('waThread.share.useMine')}
        </button>
      </div>
      {bad && <p role="alert" className="text-[11px] text-red-500">{t('waThread.share.unreadable')}</p>}
      <input value={name} onChange={e => setName(e.target.value)} maxLength={100} aria-label={t('waThread.share.placeName')} placeholder={t('waThread.share.placeNamePlaceholder')} className={field} />
      <input value={address} onChange={e => setAddress(e.target.value)} maxLength={300} aria-label={t('waThread.share.address')} placeholder={t('waThread.share.addressPlaceholder')} className={field} />
      <button type="button" onClick={go} disabled={!point || busy || !windowOpen || !canWrite} className={send}>
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {t('waThread.share.sendLocation')}
      </button>
    </Shell>
  )
}

export function ContactForm({ chatId, windowOpen, onSent, onClose }: { chatId: string; windowOpen: boolean; onSent: (m: SupportMessage) => void; onClose: () => void }) {
  const t = useTranslations('admin.customers')
  const toast = useActionToast()
  const canWrite = useCanWrite('whatsapp')
  const [name, setName] = useState('')
  const [phones, setPhones] = useState([''])
  const [busy, setBusy] = useState(false)
  const cleaned = phones.map(cleanPhone)
  const filled = phones.filter(p => p.trim())
  const valid = !!name.trim() && filled.length > 0 && phones.every((p, i) => !p.trim() || cleaned[i])

  const go = async () => {
    setBusy(true)
    await share(chatId, { type: 'contacts', contacts: [{ name: name.trim(), phones: cleaned.filter((p): p is string => !!p) }] }, toast, onSent, onClose, t('waThread.share.contactSent'), t)
    setBusy(false)
  }
  return (
    <Shell title={t('waThread.share.sendContact')} closeLabel={t('waThread.share.closeContact')} onClose={onClose}>
      <input value={name} onChange={e => setName(e.target.value)} maxLength={100} aria-label={t('waThread.share.contactName')} placeholder={t('waThread.share.name')} className={field} />
      {phones.map((p, i) => (
        <div key={i} className="flex gap-1.5">
          <input value={p} onChange={e => setPhones(l => l.map((x, j) => (j === i ? e.target.value : x)))} inputMode="tel" aria-label={t('waThread.share.phone', { n: String(i + 1) })} aria-invalid={!!p.trim() && !cleaned[i]} placeholder="+91 98765 43210" className={field} />
          {phones.length > 1 && (
            <button type="button" aria-label={t('waThread.share.removePhone', { n: String(i + 1) })} onClick={() => setPhones(l => l.filter((_, j) => j !== i))} className="h-9 max-md:h-control w-9 max-md:w-control shrink-0 rounded-lg flex items-center justify-center text-foreground-muted hover:bg-surface">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      ))}
      <div className="flex items-center gap-2">
        {phones.length < 5 && (
          <button type="button" onClick={() => setPhones(l => [...l, ''])} className="inline-flex items-center gap-1 text-[11px] font-medium text-primary-600 dark:text-primary-400">
            <Plus className="w-3 h-3" /> {t('waThread.share.addNumber')}
          </button>
        )}
        <button type="button" onClick={go} disabled={!valid || busy || !windowOpen || !canWrite} className={`${send} ms-auto`}>
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {t('waThread.share.sendContact')}
        </button>
      </div>
    </Shell>
  )
}
