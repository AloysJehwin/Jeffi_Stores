'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Loader2, UserRound } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import type { SupportSession } from '@/lib/support/types'
import { makeOpsApi, useOpsApi, type OpsApiConfig } from './ops-api'

type Agent = { id: string; name: string }
const agentsCache = new Map<string, Promise<Agent[]>>()
const loadAgents = (cfg: OpsApiConfig) => {
  let hit = agentsCache.get(cfg.base)
  if (!hit) {
    hit = makeOpsApi(cfg).api('agents').then(r => {
      if (!r.ok) {
        agentsCache.delete(cfg.base)
        throw new Error(r.error ?? 'Could not load agents')
      }
      return (r.data.agents ?? []) as Agent[]
    })
    agentsCache.set(cfg.base, hit)
  }
  return hit
}

/** Who the chat is assigned to: a button with an attached list (Unassigned, Me, each agent). */
export default function AssignMenu({ session, me, canWrite, onAssigned }: { session: SupportSession; me: string | null; canWrite: boolean; onAssigned: (s: SupportSession) => void }) {
  const { api, cfg } = useOpsApi()
  const toast = useActionToast()
  const [open, setOpen] = useState(false)
  const [agents, setAgents] = useState<Agent[] | null>(null)
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    let dead = false
    loadAgents(cfg).then(a => !dead && setAgents(a), e => !dead && (toast.error(e instanceof Error ? e.message : 'Could not load agents'), setOpen(false)))
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', off)
    return () => {
      dead = true
      document.removeEventListener('mousedown', off)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const current = session.assignedAdminId
  const label = !current ? 'Unassigned' : current === me ? 'Me' : session.adminName ?? 'Agent'

  const assign = async (adminId: string | null) => {
    setOpen(false)
    if (adminId === current) return
    setBusy(true)
    const r = await api(`sessions/${session.id}/assign`, 'POST', { adminId })
    setBusy(false)
    if (r.ok && r.data.session) onAssigned(r.data.session)
    else toast.error(r.error ?? 'Could not assign the chat')
  }

  const rows: Array<{ id: string | null; name: string }> = [{ id: null, name: 'Unassigned' }, ...(me ? [{ id: me, name: 'Me' }] : []), ...(agents ?? []).filter(a => a.id !== me)]
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        disabled={!canWrite || busy}
        onClick={() => setOpen(v => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title="Assign this chat"
        className="h-8 px-2.5 rounded-lg border border-border-default text-xs font-medium text-foreground-secondary hover:bg-surface-secondary disabled:opacity-60 inline-flex items-center gap-1.5 max-w-[11rem]"
      >
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserRound className="w-3.5 h-3.5 shrink-0" />}
        <span className="truncate">{label}</span>
        <ChevronDown className="w-3 h-3 shrink-0 opacity-60" />
      </button>
      {open && (
        <ul role="listbox" aria-label="Assign to" className="absolute right-0 top-9 z-30 w-52 max-h-64 overflow-y-auto rounded-xl border border-border-default bg-surface-elevated shadow-xl py-1">
          {!agents && (
            <li className="px-3 py-2 text-xs text-foreground-muted flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…
            </li>
          )}
          {rows.map(r => (
            <li key={r.id ?? 'none'} role="option" aria-selected={r.id === current}>
              <button type="button" onClick={() => assign(r.id)} className="w-full text-left px-3 py-1.5 max-md:min-h-11 text-xs text-foreground hover:bg-surface-secondary flex items-center gap-2">
                <span className="flex-1 truncate">{r.name}</span>
                {r.id === current && <Check className="w-3.5 h-3.5 text-primary-500" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
