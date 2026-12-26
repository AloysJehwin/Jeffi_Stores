'use client'

import { useState, useEffect, useCallback } from 'react'
import { ChevronRight, Headset, Phone, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import AdminSupportChat from '@/components/admin/AdminSupportChat'
import WhatsAppEngagement from '@/components/admin/WhatsAppEngagement'
import { useMessagingChannels } from '@/hooks/useStoreFlags'
import { useLiveRefresh } from '@/lib/client/live-refresh'

interface Props {
  customerId: string
  phone: string | null
  marketingOptOut?: boolean
  autoOpenChat?: boolean
}

function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
}) {
  const t = useTranslations('admin.customers')
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6">
      {/* backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      {/* panel — large, fills most of the viewport */}
      <div className="relative z-10 w-full sm:max-w-3xl h-[92dvh] sm:h-[85dvh] bg-surface-elevated rounded-t-2xl sm:rounded-2xl shadow-2xl border border-border-default flex flex-col overflow-hidden">
        {/* header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border-default shrink-0">
          <h2 className="text-base font-semibold text-foreground">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="max-md:relative max-md:hit-44 text-foreground-muted hover:text-foreground transition-colors p-1.5 rounded-lg hover:bg-surface-secondary"
            aria-label={t('customers.engagement.close')}
          >
            {/* X */}
            <X aria-hidden className="w-5 h-5" />
          </button>
        </div>
        {/* content — fills remaining height, inner component scrolls */}
        <div className="flex-1 overflow-hidden">{children}</div>
      </div>
    </div>
  )
}

// Geometric headset icon (no emoji)
function HeadsetIcon({ className }: { className?: string }) {
  return (
    <Headset aria-hidden className={className} />
  )
}

function SupportChatChip({ customerId, autoOpen }: { customerId: string; autoOpen?: boolean }) {
  const t = useTranslations('admin.customers')
  const [open, setOpen] = useState(!!autoOpen)
  const [hasActive, setHasActive] = useState(false)
  const [liveTick, setLiveTick] = useState(0)
  useLiveRefresh(() => setLiveTick(n => n + 1))

  useEffect(() => {
    let cancelled = false
    async function check() {
      try {
        const res = await fetch(`/api/admin/support/sessions?customerId=${customerId}&filter=open&limit=1`, { credentials: 'include' })
        if (!res.ok) return
        const data = await res.json()
        if (!cancelled) setHasActive((data.sessions?.length ?? 0) > 0)
      } catch {
        /* ignore */
      }
    }
    check()
    return () => {
      cancelled = true
    }
  }, [customerId, liveTick])

  const handleClose = useCallback(() => setOpen(false), [])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex flex-col items-start gap-2 px-4 py-3 rounded-xl border border-border-default bg-surface-secondary hover:bg-surface-primary hover:border-border-strong hover: transition-all group w-full"
      >
        <div className="flex items-center justify-between w-full">
          <div className="flex items-center gap-2">
            <HeadsetIcon className="w-4 h-4 text-foreground-secondary group-hover:text-foreground transition-colors" />
            <span className="text-xs font-semibold text-foreground">{t('customers.engagement.supportChat')}</span>
          </div>
          <ChevronRight aria-hidden className="w-3 h-3 text-foreground-muted" />
        </div>
        <div className="flex items-center gap-1.5">
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${hasActive ? 'bg-green-500' : 'bg-foreground-muted/30'}`}
          />
          <span className="text-[10px] text-foreground-muted">
            {hasActive ? t('customers.engagement.activeSession') : t('customers.engagement.noSession')}
          </span>
        </div>
      </button>

      <Modal open={open} onClose={handleClose} title={t('customers.engagement.supportChat')}>
        <AdminSupportChat customerId={customerId} />
      </Modal>
    </>
  )
}

function WhatsAppChip({
  customerId,
  phone,
  marketingOptOut,
}: {
  customerId: string
  phone: string | null
  marketingOptOut?: boolean
}) {
  const t = useTranslations('admin.customers')
  const [open, setOpen] = useState(false)
  const hasPhone = !!phone
  const handleClose = useCallback(() => setOpen(false), [])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex flex-col items-start gap-2 px-4 py-3 rounded-xl border border-border-default bg-surface-secondary hover:bg-surface-primary hover:border-border-strong hover: transition-all group w-full"
      >
        <div className="flex items-center justify-between w-full">
          <div className="flex items-center gap-2">
            <Phone className="w-4 h-4 text-green-600 dark:text-green-400 group-hover:text-green-700 dark:group-hover:text-green-300 transition-colors" />
            {/* i18n-ignore */}
            <span className="text-xs font-semibold text-foreground">WhatsApp</span>
          </div>
          <ChevronRight aria-hidden className="w-3 h-3 text-foreground-muted" />
        </div>
        <div className="flex items-center gap-1.5">
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${hasPhone ? 'bg-green-500' : 'bg-foreground-muted/30'}`}
          />
          <span className="text-[10px] text-foreground-muted truncate max-w-[90px]" title={phone ?? undefined}>
            {hasPhone ? phone : t('customers.engagement.noNumber')}
          </span>
        </div>
      </button>

      <Modal open={open} onClose={handleClose} title={t('customers.engagement.whatsappTitle')}>
        <WhatsAppEngagement customerId={customerId} phone={phone} marketingOptOut={marketingOptOut} forceOpen />
      </Modal>
    </>
  )
}

export default function CustomerEngagementChips({ customerId, phone, marketingOptOut, autoOpenChat }: Props) {
  const { whatsapp } = useMessagingChannels()
  return (
    // Two beside each other where both have room for their words, else one below the other.
    <div className="grid grid-cols-[repeat(auto-fill,minmax(max(8.5rem,calc(50%_-_0.25rem)),1fr))] gap-2 mb-5">
      <SupportChatChip customerId={customerId} autoOpen={autoOpenChat} />
      {whatsapp && <WhatsAppChip customerId={customerId} phone={phone} marketingOptOut={marketingOptOut} />}
    </div>
  )
}
