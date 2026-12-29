'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Blocks, Radio } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'
import { api } from '@/components/admin/kit/core'

/**
 * Which builder customers see. `target` is the builder this control belongs to: "Make … live" switches to it (the
 * other one keeps its work). `setup` (Site Builder not started yet) brings today's homepage layouts over without
 * changing what customers see.
 */
export default function SiteBuilderSwitch({ target, live, setup = false }: { target: 'site' | 'homepage'; live: boolean; setup?: boolean }) {
  const t = useTranslations('admin.core')
  const canWrite = useCanWrite('settings:write')
  const router = useRouter()
  const { showToast, showConfirm } = useToast()
  const [busy, setBusy] = useState(false)
  if (!canWrite) return null

  async function send(body: Record<string, unknown>, done: string) {
    setBusy(true)
    const { ok, data } = await api<{ imported?: number; error?: string }>('/api/admin/site-builder', { method: 'POST', json: body })
    setBusy(false)
    if (!ok) return showToast(data.error || t('siteBuilder.switch.failed'), 'error')
    showToast(done, 'success')
    router.refresh()
  }

  async function makeLive() {
    const site = target === 'site'
    const ok = await showConfirm({
      title: site ? t('siteBuilder.switch.site.title') : t('siteBuilder.switch.homepage.title'),
      message: site ? t('siteBuilder.switch.site.message') : t('siteBuilder.switch.homepage.message'),
      confirmText: t('siteBuilder.switch.makeLive'),
    })
    if (ok) await send({ enabled: site }, site ? t('siteBuilder.switch.site.done') : t('siteBuilder.switch.homepage.done'))
  }

  if (setup) {
    return (
      <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5 space-y-4 max-w-2xl">
        <div className="flex items-start gap-3">
          <span className="p-2 rounded-lg bg-accent-500/10 text-accent-600">
            <Blocks className="w-5 h-5" />
          </span>
          <div className="space-y-1">
            <p className="text-base font-semibold text-foreground">{t('siteBuilder.switch.setupTitle')}</p>
            <p className="text-sm text-foreground-muted">
              {t('siteBuilder.switch.setupBody')}
            </p>
          </div>
        </div>
        <button type="button" disabled={busy} onClick={() => send({ setup: true }, t('siteBuilder.switch.setupReady'))} className="inline-flex items-center gap-1.5 px-4 h-control text-sm font-medium rounded-lg bg-accent-500 text-white disabled:opacity-50">
          {busy ? t('siteBuilder.switch.settingUp') : t('siteBuilder.switch.setup')}
        </button>
      </div>
    )
  }

  if (live) return null
  // Behind "…" on phones even when it is the header's only action: its long label would break the title.
  return (
    <button type="button" data-fold-always="" disabled={busy} onClick={makeLive} className="inline-flex items-center gap-1.5 px-3 h-control whitespace-nowrap text-sm font-medium rounded-lg border border-accent-500 text-accent-600 hover:bg-accent-500/10 disabled:opacity-50">
      <Radio className="w-4 h-4" /> {target === 'site' ? t('siteBuilder.switch.site.button') : t('siteBuilder.switch.homepage.button')}
    </button>
  )
}
