'use client'

import { useState } from 'react'
import { X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { countryInfo } from '@jeffi/i18n'
import { useActionToast } from '@/components/admin/kit/toast'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { isIndiaStore } from '@/lib/region/country-policy'
import { INDIA_REGION } from '@/lib/region/store-region'
import { toE164 } from '@/lib/shared/phone'
import { useOpsApi } from './ops-api'
import TemplatePicker from './TemplatePicker'

/** A mobile number in E.164 for the store's country, null when it can't be one. India keeps its rule: "98765 43210" or
 *  "+91 98765 43210" to +919876543210, and a '+' number of 10 to 15 digits as typed. */
export function normalizePhone(raw: string, country: string = INDIA_REGION.country): string | null {
  if (!isIndiaStore({ country })) return toE164(raw, country)
  const digits = raw.replace(/\D/g, '')
  if (raw.trim().startsWith('+')) return digits.length >= 10 && digits.length <= 15 ? `+${digits}` : null
  // Ten digits, or India's code and ten, once leading zeros are gone.
  return toE164(digits.replace(/^0+/, ''), country)
}

/** Starts a WhatsApp chat with someone who hasn't written yet: number, name, an approved template. Inline, not a dialog. */
export default function NewChatPanel({ onCreated, onClose }: { onCreated: (sessionId: string) => void; onClose: () => void }) {
  const t = useTranslations('admin.customers')
  const { api } = useOpsApi()
  const toast = useActionToast()
  const [phone, setPhone] = useState('')
  const [name, setName] = useState('')
  const country = useStoreConfig().region?.country ?? INDIA_REGION.country
  const normalized = normalizePhone(phone, country)
  const india = isIndiaStore({ country })
  // A mobile as typed in India; abroad, the country's calling code to start from.
  const example = india ? '98765 43210' : `+${countryInfo(country)?.callingCode ?? ''}`

  const send = async (slug: string, variables: Record<string, string>) => {
    if (!normalized) return false
    const r = await api('new-chat', 'POST', { phone: normalized, ...(name.trim() ? { name: name.trim() } : {}), slug, variables })
    if (r.ok && r.data.sessionId) {
      toast.success(t('support.templateSent'))
      onCreated(r.data.sessionId)
      return true
    }
    toast.error(r.error ?? t('support.newChat.failed'))
    return false
  }

  return (
    <div className="border-b border-border-default bg-surface-secondary/50">
      <div className="flex items-center gap-2 px-3 pt-2.5">
        <p className="flex-1 text-xs font-semibold text-foreground">{t('support.newChat.title')}</p>
        <button type="button" onClick={onClose} aria-label={t('support.newChat.close')} className="h-6 max-md:h-control w-6 max-md:w-control rounded-md flex items-center justify-center text-foreground-muted hover:bg-surface-secondary">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2 px-3 pt-2">
        <label className="block min-w-0">
          <span className="block text-[11px] text-foreground-muted">{india ? t('support.newChat.phone') : t('support.newChat.phoneLabel')}</span>
          <input value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" placeholder={example} aria-label={t('support.newChat.phoneLabel')} className="mt-0.5 w-full h-control px-2.5 rounded-lg border border-border-default bg-surface text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400" />
        </label>
        <label className="block min-w-0">
          <span className="block text-[11px] text-foreground-muted">{t('support.newChat.name')}</span>
          <input value={name} onChange={e => setName(e.target.value)} aria-label={t('support.newChat.customerName')} className="mt-0.5 w-full h-control px-2.5 rounded-lg border border-border-default bg-surface text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400" />
        </label>
      </div>
      <TemplatePicker menu="down" onSend={send} customerName={name} blocked={phone && !normalized ? t('support.newChat.invalidNumber') : !phone ? t('support.newChat.needNumber') : null} className="border-t-0 bg-transparent" />
    </div>
  )
}
