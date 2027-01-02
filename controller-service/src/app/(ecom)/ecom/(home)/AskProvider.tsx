'use client'

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Dialog } from '@/components/admin/kit/dialog'
import { useLeaveTo } from '@/components/auth/useLeaveTo'
import OwnerAuthForm from '../OwnerAuthForm'
import { askTarget, inPage, type Ask } from './ask'

// The first page's one way in: whatever a visitor types or picks asks them to sign in, in a pop-up over the page, and
// then happens. An owner who is signed in goes straight on.

const KEY = 'ecom-ask'

interface Desk {
  signedIn: boolean
  /** May click through the demo. */
  demoOpen: boolean
  ask: (a: Ask) => void
  /** The question being answered on the page. */
  question: string | null
}
const Ctx = createContext<Desk>({ signedIn: false, demoOpen: false, ask: () => {}, question: null })
export const useAsk = () => useContext(Ctx)

// Kept for the way through /signin, which is a page of its own.
function keep(a: Ask | null) {
  try {
    if (a) window.sessionStorage.setItem(KEY, JSON.stringify(a))
    else window.sessionStorage.removeItem(KEY)
  } catch {}
}
function kept(): Ask | null {
  try {
    return JSON.parse(window.sessionStorage.getItem(KEY) || 'null') as Ask | null
  } catch {
    return null
  }
}

export default function AskProvider({ signedIn, demoOpen, children }: { signedIn: boolean; demoOpen: boolean; children: ReactNode }) {
  const t = useTranslations('controller.ecom')
  const { go } = useLeaveTo()
  const [pending, setPending] = useState<Ask | null>(null)
  const [question, setQuestion] = useState<string | null>(null)

  const show = useCallback((a: Ask) => {
    if (a.card === 'question') setQuestion(a.text ?? null)
    else document.getElementById('demo-stage')?.scrollIntoView({ behavior: 'smooth' })
  }, [])

  const ask = useCallback(
    (a: Ask) => {
      if (!signedIn && !(demoOpen && a.card === 'demo')) {
        keep(inPage(a) ? a : null)
        return setPending(a)
      }
      if (inPage(a)) return show(a)
      const { onboardQuery, returnTo } = askTarget(a)
      go(returnTo ?? `/onboard?${onboardQuery}`)
    },
    [signedIn, demoOpen, show, go]
  )

  // Back from signing in: what they asked for on this page is shown now.
  useEffect(() => {
    if (!signedIn) return
    setPending(null)
    const a = kept()
    keep(null)
    if (a && inPage(a)) show(a)
  }, [signedIn, show])

  return (
    <Ctx.Provider value={{ signedIn, demoOpen, ask, question }}>
      {children}
      {pending && (
        <Dialog open onClose={() => setPending(null)} size="sm" title={t('site.home.v4.signIn.title')} description={t('site.home.v4.signIn.body')}>
          <OwnerAuthForm mode="signup" framed {...askTarget(pending)} />
        </Dialog>
      )}
    </Ctx.Provider>
  )
}
