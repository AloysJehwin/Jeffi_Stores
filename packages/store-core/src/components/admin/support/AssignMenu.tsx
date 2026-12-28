'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Loader2, UserRound } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit/toast'
import Popover from '@/components/ui/Popover'
import type { SupportSession } from '@/lib/support/types'
import { makeOpsApi, useOpsApi, type OpsApiConfig } from './ops-api'

type Agent = { id: string; name: string }
const agentsCache = new Map<string, Promise<Agent[]>>()
type T = ReturnType<typeof useTranslations<'admin.customers'>>
const loadAgents = (cfg: OpsApiConfig, t: T) => {
  let hit = agentsCache.get(cfg.base)
  if (!hit) {
    hit = makeOpsApi(cfg, t).api('agents').then(r => {
      if (!r.ok) {
        agentsCache.delete(cfg.base)
        throw new Error(r.error ?? t('support.assign.loadFailed'))
      }
      return (r.data.agents ?? []) as Agent[]
    })
    agentsCache.set(cfg.base, hit)
  }
  return hit
}

/** Who the chat is assigned to: a button with an attached list (Unassigned, Me, each agent). `inMenu`: a row of a phone's
 *  "…" menu, named for what it does (who has the chat is in the status line above). */
export default function AssignMenu({ session, me, canWrite, onAssigned, inMenu = false }: { session: SupportSession; me: string | null; canWrite: boolean; onAssigned: (s: SupportSession) => void; inMenu?: boolean }) {
  const t = useTranslations('admin.customers')
  const { api, cfg } = useOpsApi()
  const toast = useActionToast()
  const [open, setOpen] = useState(false)
  const [agents, setAgents] = useState<Agent[] | null>(null)
  const [busy, setBusy] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    let dead = false
    loadAgents(cfg, t).then(a => !dead && setAgents(a), e => !dead && (toast.error(e instanceof Error ? e.message : t('support.assign.loadFailed')), setOpen(false)))
    return () => {
      dead = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const current = session.assignedAdminId
  const label = !current ? t('support.assign.unassigned') : current === me ? t('support.assign.me') : session.adminName ?? t('support.sender.agent')

  const assign = async (adminId: string | null) => {
    setOpen(false)
    if (adminId === current) return
    setBusy(true)
    const r = await api(`sessions/${session.id}/assign`, 'POST', { adminId })
    setBusy(false)
    if (r.ok && r.data.session) onAssigned(r.data.session)
    else toast.error(r.error ?? t('support.assign.failed'))
  }

  const rows: Array<{ id: string | null; name: string }> = [{ id: null, name: t('support.assign.unassigned') }, ...(me ? [{ id: me, name: t('support.assign.me') }] : []), ...(agents ?? []).filter(a => a.id !== me)]
  return (
    <div className="relative">
      <button
        ref={trigger}
        type="button"
        disabled={!canWrite || busy}
        onClick={() => setOpen(v => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={t('support.assign.title')}
        className="h-control px-2.5 rounded-lg border border-border-default text-xs font-medium text-foreground-secondary hover:bg-surface-secondary disabled:opacity-60 inline-flex items-center gap-1.5 max-w-[11rem]"
      >
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserRound className="w-3.5 h-3.5 shrink-0" />}
        <span className="truncate">{inMenu ? t('support.assign.title') : label}</span>
        {!inMenu && <ChevronDown className="w-3 h-3 shrink-0 opacity-60" />}
      </button>
      {open && (
        <Popover as="ul" open anchor={trigger} placement="bottom-end" onDismiss={() => setOpen(false)} role="listbox" aria-label={t('support.assign.list')} className="w-52 max-h-64 overflow-y-auto rounded-xl border border-border-default bg-surface-elevated shadow-xl py-1">
          {!agents && (
            <li className="px-3 py-2 text-xs text-foreground-muted flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> {t('support.assign.loading')}
            </li>
          )}
          {rows.map(r => (
            <li key={r.id ?? 'none'} role="option" aria-selected={r.id === current}>
              <button type="button" onClick={() => assign(r.id)} className="w-full text-start px-3 py-1.5 max-md:min-h-11 text-xs text-foreground hover:bg-surface-secondary flex items-center gap-2">
                <span className="flex-1 truncate">{r.name}</span>
                {r.id === current && <Check className="w-3.5 h-3.5 text-primary-500" />}
              </button>
            </li>
          ))}
        </Popover>
      )}
    </div>
  )
}
