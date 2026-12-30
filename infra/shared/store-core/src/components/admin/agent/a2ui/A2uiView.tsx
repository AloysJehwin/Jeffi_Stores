'use client'

import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { A2uiSurface } from '@a2ui/react'
import { MessageProcessor, STRICT_VALIDATION } from '@a2ui/web_core/processing'
import { useProductPreview } from '@/components/admin/product-preview/ProductPreview'
import { mapSurfaceAction, type SurfaceIntent } from '@/lib/admin-agent/a2ui/actions'
import { originOf, surfaceIdOf, type A2uiMessage } from '@/lib/admin-agent/a2ui/protocol'
import { ruleErrors } from '@/lib/admin-agent/a2ui/validate'
import { ap } from '@/lib/shared/admin-path'
import { ANSWER_EVENTS, chatCatalog, Locked, setAppNavigator } from './catalog'

// Draws one surface from its messages with the official renderer. The messages are checked again
// here, and a Button only does what mapSurfaceAction allows.

export interface A2uiViewProps {
  messages: A2uiMessage[]
  /** The proposed change this surface may approve or reject. */
  decides?: string
  /** Handles an action; false when it was not taken, so the question stays open. */
  onIntent?: (intent: SurfaceIntent) => boolean | void
  /** Pickers and forms on this surface are already answered. */
  locked?: boolean
}

const PRODUCT = /^\/admin\/products\/([0-9a-f]{8}-[0-9a-f-]{27})(?:\/view)?$/i

class Guard extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

interface Drawn {
  processor: MessageProcessor<any>
  /** The messages already processed, as JSON. */
  seen: string[]
  generation: number
}

export default function A2uiView({ messages, decides, onIntent, locked }: A2uiViewProps) {
  const router = useRouter()
  const t = useTranslations('admin.core')
  const preview = useProductPreview()
  const [view, setView] = useState<{ surface: any; generation: number } | null>(null)
  const [failed, setFailed] = useState(false)
  const [answered, setAnswered] = useState(false)
  const drawn = useRef<Drawn | null>(null)
  const act = useRef<(action: any) => void>(() => {})
  const keys = useMemo(() => messages.map(m => JSON.stringify(m)), [messages])
  const signature = keys.join('\n')

  useEffect(() => {
    setAppNavigator(path => {
      const id = PRODUCT.exec(path)?.[1]
      if (id && preview) preview.open({ id })
      else router.push(ap(path))
    })
  }, [router, preview])

  useEffect(() => {
    act.current = action => {
      const intent = mapSurfaceAction(action, { origin: originOf(messages), decides })
      if (!intent || (answered && ANSWER_EVENTS.has(action.name))) return
      const taken = onIntent?.(intent)
      if (onIntent && taken !== false && ANSWER_EVENTS.has(action.name)) setAnswered(true)
    }
  })

  useEffect(() => {
    // Nothing to draw until the components arrive.
    if (!messages.some(m => m.updateComponents)) return
    if (ruleErrors(messages).length) {
      setFailed(true)
      return
    }
    let state = drawn.current
    if (!state || state.seen.some((seen, i) => seen !== keys[i])) {
      const processor = new MessageProcessor([chatCatalog], undefined, { validationConfig: STRICT_VALIDATION })
      processor.model.onAction.subscribe((a: any) => act.current(a))
      state = drawn.current = { processor, seen: [], generation: (state?.generation ?? 0) + 1 }
    }
    // Only the new messages: what was typed into the surface stays.
    const errors = state.processor.processMessagesWithErrors(structuredClone(messages.slice(state.seen.length)) as any)
    state.seen = keys
    setFailed(errors.length > 0)
    setView({ surface: state.processor.model.getSurface(surfaceIdOf(messages[0])!), generation: state.generation })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature])

  const unshown = <p className="text-xs text-foreground-muted">{t('agent.a2ui.unshown')}</p>
  if (failed) return unshown
  if (!view?.surface) return null
  return (
    <div className="min-w-0 text-xs" data-a2ui={view.surface.id}>
      <Guard key={view.generation} fallback={unshown}>
        <Locked.Provider value={!!locked || answered}>
          <A2uiSurface surface={view.surface} />
        </Locked.Provider>
      </Guard>
    </div>
  )
}
