'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { useAdminAgent } from '@/contexts/AdminAgentContext'
import { useAdminHost } from '@/contexts/AdminHostContext'
import { useAgentChanges } from '@/lib/client/agent-events'
import { ap } from '@/lib/shared/admin-path'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { dayItems, dayLineParts, promptCards, type DayPeriod } from '@/lib/admin/home/brief'
import type { HomeSnapshot } from '@/lib/admin/home/snapshot'
import ChatHome from './ChatHome'
import HomeAgentLocked, { type HomeAssistantOffer } from './HomeAgentLocked'
import HomePrompts from './HomePrompts'
import { AlertGrid, GlancePills, JumpRow, type JumpTile } from './HomeGlance'

// Home: a chat-first start page with the store's day built in. Greeting and day line, the composer, prompt cards,
// glance pills and shortcuts, all in one screen that never scrolls. Once the conversation has messages the start
// content folds away and the chat fills the page. After an agent change the admin approved, the numbers refresh in place.

interface Props {
  /** The admin's first name. */
  name: string
  period: DayPeriod
  snapshot: HomeSnapshot
  /** Shortcuts the admin may open (up to six). */
  jump: JumpTile[]
  /** Reads Home's numbers again for the signed-in admin (a server action, which checks each card's scope). */
  refresh: () => Promise<HomeSnapshot | null>
  /** Set for the owner when the store's plan lacks the assistant: the plan that has it. */
  assistantOffer?: HomeAssistantOffer | null
}

const NAME = '\u0001'
const TONE_TEXT = { red: 'text-red-600 dark:text-red-400', amber: 'text-foreground' }

export default function HomeClient({ name, period, snapshot: initial, jump, refresh, assistantOffer }: Props) {
  const t = useTranslations('admin.core')
  const locale = useLocale()
  const formatters = useStoreFormatters()
  const host = useAdminHost()
  const { chat, enabled } = useAdminAgent()
  const [snapshot, setSnapshot] = useState(initial)
  const busy = useRef(false)

  useAgentChanges(() => {
    if (busy.current) return
    busy.current = true
    refresh()
      .then(next => next && setSnapshot(next))
      .catch(() => {})
      .finally(() => {
        busy.current = false
      })
  })

  const cards = useMemo(() => promptCards(snapshot.alerts), [snapshot.alerts])
  const pick = useCallback((prompt: string) => chat.sendMessage(prompt), [chat])
  const parts = useMemo(
    () => dayLineParts(dayItems(snapshot.alerts), (key, count) => t(`home.day.${key}`, { count }), locale), // i18n-keys: admin.core.home.day.*
    [snapshot.alerts, t, locale]
  )
  const y = snapshot.yesterday
  const [before, after] = t(`home.greeting.${period}`, { name: NAME }).split(NAME) // i18n-keys: admin.core.home.greeting.*

  const brief = (
    <>
      {parts.length ? (
        <>
          {parts.map((p, i) =>
            p.path ? (
              <Link key={i} href={ap(p.path, host)} className={`font-medium underline underline-offset-4 hover:opacity-80 ${TONE_TEXT[p.tone ?? 'amber']}`}>
                {p.text}
              </Link>
            ) : (
              <span key={i}>{p.text}</span>
            )
          )}
          {t('home.end')}
        </>
      ) : snapshot.alerts.length ? (
        t('home.otherWaiting', { count: snapshot.alerts.length })
      ) : (
        t('home.caughtUp')
      )}
      {y && (y.orders > 0 || y.sales > 0) && <> {t('home.yesterday', { amount: formatters.money(y.sales, { fractionDigits: 0 }), count: y.orders })}</>}
    </>
  )

  return (
    <ChatHome
      before={before}
      name={name}
      after={after}
      brief={brief}
      enabled={enabled}
      cards={<HomePrompts cards={cards} onPick={pick} />}
      extras={
        <>
          <GlancePills snapshot={snapshot} tourNeeds />
          {jump.length > 0 && <JumpRow tiles={jump} />}
        </>
      }
      fallback={
        <>
          {assistantOffer && <HomeAgentLocked {...assistantOffer} />}
          <AlertGrid alerts={snapshot.alerts} />
          <GlancePills snapshot={snapshot} tourNeeds={false} />
          {jump.length > 0 && <JumpRow tiles={jump} />}
        </>
      }
    />
  )
}
