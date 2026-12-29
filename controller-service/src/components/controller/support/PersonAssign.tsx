'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronDown } from 'lucide-react'
import Popover from '@/components/ui/Popover'
import { CONTROLLER_ROLES, type ControllerRole } from '@/lib/controller-auth/roles'
import type { PersonDetail } from '@controller/lib/owner-support/inbox-types'
import { TEAM_WA_BASE } from '@controller/lib/team-whatsapp/types'

// i18n-keys: controller.console.roles.*

type Member = { id: string; name: string; role: string }
export type AssignBody = { assigneeRole?: ControllerRole | null; assigneeId?: string | null }

/** Who has the chat: a button with the members (and, for a Team chat, the teams); the list loads on first open. */
export default function PersonAssign({ person, me, assignee, onAssign }: { person: PersonDetail; me: string | null; assignee: string; onAssign: (body: AssignBody) => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const [assignOpen, setAssignOpen] = useState(false)
  const [members, setMembers] = useState<Member[] | null>(null)
  const assignBtn = useRef<HTMLButtonElement>(null)
  const team = person.team

  const toggleAssign = async () => {
    const open = !assignOpen
    setAssignOpen(open)
    if (open && !members) {
      const r = await fetch(`${TEAM_WA_BASE}/members`).catch(() => null)
      setMembers(r?.ok ? (((await r.json()) as { members?: Member[] }).members ?? []) : [])
    }
  }
  const assign = (body: AssignBody) => {
    setAssignOpen(false)
    onAssign(body)
  }

  return (
    <div className="relative min-w-0 max-w-full">
      <button
        ref={assignBtn}
        type="button"
        aria-haspopup="menu"
        aria-expanded={assignOpen}
        onClick={() => void toggleAssign()}
        className="h-control inline-flex min-w-0 max-w-full items-center gap-1 whitespace-nowrap rounded-lg border border-border-default bg-surface-elevated px-2.5 text-xs text-foreground-secondary hover:text-foreground"
      >
        <span className="truncate" title={assignee}>{t.rich('support.conversation.assignee', { name: assignee, b: chunks => <span className="font-medium text-foreground">{chunks}</span> })}</span> <ChevronDown className="h-3 w-3 shrink-0" aria-hidden />
      </button>
      <Popover as="ul" open={assignOpen} anchor={assignBtn} placement="bottom-start" onDismiss={() => setAssignOpen(false)} role="menu" className="max-h-80 w-max min-w-44 max-w-[18rem] overflow-y-auto break-words rounded-lg border border-border-default bg-surface-elevated py-1 shadow-lg">
        {me && (
          <li role="none">
            <button type="button" role="menuitem" onClick={() => assign({ assigneeId: me })} className="w-full px-3 py-1.5 text-start text-xs hover:bg-surface-secondary max-md:min-h-11">
              {t('support.conversation.assignToMe')}
            </button>
          </li>
        )}
        {/* A team takes only Team chats; owner conversations go to a person. */}
        {team && (
          <>
            <li role="presentation" className="px-3 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-foreground-muted">{t('teamWa.thread.teams')}</li>
            {CONTROLLER_ROLES.map(role => (
              <li key={role} role="none">
                <button type="button" role="menuitem" aria-checked={person.assigneeRole === role && !person.assigneeId} onClick={() => assign({ assigneeRole: role, assigneeId: null })} className="w-full px-3 py-1.5 text-start text-xs hover:bg-surface-secondary max-md:min-h-11">
                  {t(`roles.${role}`)}
                </button>
              </li>
            ))}
          </>
        )}
        <li role="presentation" className="px-3 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-foreground-muted">{t('teamWa.thread.members')}</li>
        {members === null && <li className="px-3 py-1.5 text-xs text-foreground-muted">{tc('status.loading')}</li>}
        {members?.filter(m => m.id !== me).map(m => (
          <li key={m.id} role="none">
            <button type="button" role="menuitem" onClick={() => assign({ assigneeId: m.id })} className="w-full px-3 py-1.5 text-start text-xs hover:bg-surface-secondary max-md:min-h-11">
              {m.name}
            </button>
          </li>
        ))}
        <li role="none">
          <button type="button" role="menuitem" onClick={() => assign({ assigneeRole: null, assigneeId: null })} className="w-full px-3 py-1.5 text-start text-xs hover:bg-surface-secondary max-md:min-h-11">
            {t('support.unassigned')}
          </button>
        </li>
      </Popover>
    </div>
  )
}
