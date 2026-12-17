'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { Sparkles } from 'lucide-react'
import { useAdminAgent } from '@/contexts/AdminAgentContext'
import { useAdminHost } from '@/contexts/AdminHostContext'
import { useAgentChanges } from '@/lib/client/agent-events'
import { ap } from '@/lib/shared/admin-path'
import { formatINR } from '@/lib/shared/format'
import { dayItems, dayLineParts, promptCards, type DayPeriod } from '@/lib/admin/home/brief'
import type { HomeSnapshot } from '@/lib/admin/home/snapshot'
import HomeAgentBox from './HomeAgentBox'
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
}

const NAME = '\u0001'
const TONE_TEXT = { red: 'text-red-600 dark:text-red-400', amber: 'text-foreground' }

export default function HomeClient({ name, period, snapshot: initial, jump, refresh }: Props) {
  const t = useTranslations('admin.core')
  const locale = useLocale()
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

  const start = (
    <div className="flex flex-col items-center px-4 pb-4 pt-5 text-center md:px-0 md:pb-6 md:pt-0">
      <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 via-fuchsia-500 to-orange-400 [@media(max-height:760px)]:hidden">
        <Sparkles className="h-5 w-5 text-white" aria-hidden="true" />
      </span>
      <h1 className="text-balance text-2xl font-semibold tracking-tight text-foreground md:text-4xl">
        {before}
        <span className="bg-gradient-to-r from-violet-600 via-fuchsia-600 to-orange-600 bg-clip-text text-transparent dark:from-violet-300 dark:via-fuchsia-300 dark:to-orange-300">{name}</span>
        {after}
      </h1>
      <p data-tour="home.brief" className="mt-2 text-sm text-foreground-secondary md:text-base">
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
        {y && (y.orders > 0 || y.sales > 0) && <> {t('home.yesterday', { amount: formatINR(y.sales, 0), count: y.orders })}</>}
      </p>
    </div>
  )

  const glows = (
    <>
      <div aria-hidden="true" className="pointer-events-none absolute -left-32 -top-32 -z-10 h-[28rem] w-[28rem] rounded-full bg-violet-400/20 blur-3xl dark:bg-violet-500/15" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 -right-32 -z-10 h-[28rem] w-[28rem] rounded-full bg-orange-300/20 blur-3xl dark:bg-fuchsia-500/10" />
    </>
  )
  const root = 'relative isolate h-[calc(100dvh-3rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] overflow-hidden'
  const column = 'mx-auto flex h-full w-full flex-col motion-safe:animate-fade-in-up'

  if (!enabled) {
    return (
      <div className={root}>
        {glows}
        <div className={`${column} max-w-[44rem] justify-center overflow-y-auto py-4`}>
          {start}
          <AlertGrid alerts={snapshot.alerts} />
          <GlancePills snapshot={snapshot} tourNeeds={false} />
          {jump.length > 0 && <JumpRow tiles={jump} />}
        </div>
      </div>
    )
  }

  return (
    <div className={root}>
      {glows}
      <div className={column}>
        <HomeAgentBox
          start={start}
          cards={
            <div data-tour="home.chips" className="pt-3 md:pt-4">
              <HomePrompts cards={cards} onPick={pick} />
            </div>
          }
          extras={
            <>
              <GlancePills snapshot={snapshot} tourNeeds />
              {jump.length > 0 && <JumpRow tiles={jump} />}
            </>
          }
        />
      </div>
    </div>
  )
}
