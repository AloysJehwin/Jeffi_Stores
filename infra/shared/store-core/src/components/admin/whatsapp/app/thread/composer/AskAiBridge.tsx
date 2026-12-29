'use client'

import { Component, useEffect, useRef, type ReactNode } from 'react'
import { useAdminAgent } from '@/contexts/AdminAgentContext'
import { useHasScope } from '@/contexts/AdminScopesContext'
import type { PageContext } from '@/lib/admin-agent/conversations'

/** Hands the composer the admin assistant: null when it is off, not allowed, or there is no provider. */
export interface AskAi {
  ask: (prompt: string, context: PageContext) => void
}

export const AI_PREFIX = /^@ai(\s|$)/i

/** The page context for a chat: the WhatsApp page, plus its matched customer when there is one. */
export function aiContext(customerId: string | null | undefined): PageContext {
  return { path: '/admin/whatsapp', section: 'whatsapp', ...(customerId ? { entity: { kind: 'customer', id: customerId } } : {}) }
}

function Bridge({ onAi }: { onAi: (ai: AskAi | null) => void }) {
  const agent = useAdminAgent()
  const allowed = useHasScope('agent:write')
  const open = useRef(agent.openAgent)
  open.current = agent.openAgent
  const on = agent.enabled && allowed
  useEffect(() => {
    onAi(on ? { ask: (prompt, context) => open.current({ prompt, context }) } : null)
    return () => onAi(null)
  }, [on, onAi])
  return null
}

/** useAdminAgent throws outside AdminAgentProvider (tests, embeds); a boundary leaves the assistant off there. */
export default class AskAiBridge extends Component<{ onAi: (ai: AskAi | null) => void; children?: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    this.props.onAi(null)
  }
  render() {
    return this.state.failed ? null : <Bridge onAi={this.props.onAi} />
  }
}
