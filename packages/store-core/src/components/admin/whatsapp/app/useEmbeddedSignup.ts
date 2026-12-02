'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useActionToast } from '@/components/admin/kit'
import type { WhatsAppConnection } from '@/lib/support/inbox-types'
import { waApi } from './api'

// Meta's Embedded Signup (Facebook JS SDK popup) for linking the store's own WhatsApp number.

declare global {
  interface Window {
    FB?: any
    fbAsyncInit?: () => void
  }
}

export type SignupMode = 'coexistence' | 'cloud'

let fbLoad: Promise<any> | null = null
export function loadFacebookSdk(appId: string, version: string): Promise<any> {
  if (fbLoad) return fbLoad
  fbLoad = new Promise((resolve, reject) => {
    const init = () => {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: true, version })
      resolve(window.FB)
    }
    if (window.FB) return init()
    window.fbAsyncInit = init
    const s = document.createElement('script')
    s.src = 'https://connect.facebook.net/en_US/sdk.js'
    s.async = true
    s.defer = true
    s.crossOrigin = 'anonymous'
    s.onerror = () => {
      fbLoad = null
      reject(new Error('Could not load the Facebook sign-in. Check your connection or ad blocker and try again.'))
    }
    document.body.appendChild(s)
  })
  return fbLoad
}

const STEP_LABEL: Record<string, string> = {
  PHONE_NUMBER_SETUP: 'adding the phone number',
  PHONE_NUMBER_VERIFICATION: 'verifying the phone number',
  BUSINESS_ACCOUNT_SELECTION: 'choosing the business account',
  BUSINESS_PORTFOLIO_SELECTION: 'choosing the business portfolio',
  PERMISSIONS: 'granting permissions',
  FINISH: 'the last step',
}

export type SignupNotice = { ok: boolean; text: string } | null

/** The redirect_uri and fallback_redirect_uri of a Facebook OAuth dialog URL, if that is what the SDK opened. */
function dialogRedirectsOf(url: unknown): string[] {
  try {
    const u = new URL(String(url))
    if (!/(^|\.)facebook\.com$/.test(u.hostname)) return []
    return ['redirect_uri', 'fallback_redirect_uri'].map(k => u.searchParams.get(k)).filter((v): v is string => !!v)
  } catch {
    return []
  }
}

/** State + actions of the link flow: pick a mode (+ PIN for the Cloud API), open the popup, POST /connect on FINISH.
 *  `renew` (the linked number's mode): the same flow for that number, no PIN; the server swaps in the new token. */
export function useEmbeddedSignup(connection: WhatsAppConnection, onConnected: (c: WhatsAppConnection) => void, renew?: SignupMode) {
  const toast = useActionToast()
  const [mode, setMode] = useState<SignupMode>(renew ?? 'coexistence')
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState<null | 'opening' | 'saving'>(null)
  const [notice, setNotice] = useState<SignupNotice>(null)
  const code = useRef<string | null>(null)
  const ids = useRef<{ phoneNumberId?: string; wabaId?: string } | null>(null)
  const started = useRef<{ mode: SignupMode; pin: string } | null>(null)
  const dialogRedirects = useRef<string[]>([])
  const sentCode = useRef<string | null>(null)

  // Sends once both halves are in: the code (FB.login) and the ids (the FINISH event). `force` sends the code alone:
  // Meta's "Continue with your previous settings" can skip the number step and post no ids; the server then uses the
  // one account and number the code was granted, or asks the owner to pick them with Edit settings.
  const finish = useCallback(async (force = false) => {
    if (!code.current || !started.current) return
    if (!ids.current && !force) return
    const { mode: m, pin: p } = started.current
    const body = {
      code: code.current,
      ...(ids.current ? { wabaId: ids.current.wabaId, phoneNumberId: ids.current.phoneNumberId } : {}),
      mode: m,
      ...(m === 'cloud' && p ? { pin: p } : {}),
      ...(dialogRedirects.current.length ? { dialogRedirects: dialogRedirects.current } : {}),
      pageUrl: `${window.location.origin}${window.location.pathname}`,
    }
    sentCode.current = code.current
    code.current = null
    ids.current = null
    setBusy('saving')
    const r = await waApi<{ connection: WhatsAppConnection }>('connect', 'POST', body)
    setBusy(null)
    if (r.ok && r.data.connection) {
      onConnected(r.data.connection)
      toast.success(renew ? 'WhatsApp reconnected.' : 'WhatsApp number linked.')
    } else setNotice({ ok: false, text: r.error ?? 'Could not link WhatsApp' })
  }, [onConnected, toast, renew])

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      let host = ''
      try {
        host = new URL(ev.origin).hostname
      } catch {
        return
      }
      if (!/(^|\.)facebook\.com$/.test(host)) return
      let d: any
      try {
        d = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data
      } catch {
        return
      }
      if (d?.type !== 'WA_EMBEDDED_SIGNUP') return
      if (d.event === 'CANCEL') {
        const step = STEP_LABEL[d.data?.current_step] ?? d.data?.current_step
        setBusy(null)
        setNotice({ ok: false, text: step ? `Linking was cancelled while ${step}. Start again when you are ready.` : 'Linking was cancelled.' })
      } else if (d.event === 'ERROR') {
        setBusy(null)
        setNotice({ ok: false, text: d.data?.error_message || 'WhatsApp reported an error while linking.' })
      } else if (d.event === 'FINISH' || d.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' || d.event === 'FINISH_ONLY_WABA') {
        // A WhatsApp Business app sign-up can report the account without the number, and "Continue with your previous
        // settings" can report neither: whatever is missing, the server finds from what the code was granted.
        const wabaId = d.data?.waba_id ? String(d.data.waba_id) : undefined
        const phoneNumberId = d.data?.phone_number_id ? String(d.data.phone_number_id) : undefined
        ids.current = wabaId || phoneNumberId ? { wabaId, phoneNumberId } : null
        void finish(true)
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [finish])

  const start = useCallback(async () => {
    if (!connection.appId || !connection.configId) return
    if (mode === 'cloud' && !renew && !/^\d{6}$/.test(pin)) {
      setNotice({ ok: false, text: 'Choose a 6-digit PIN for this number first.' })
      return
    }
    setNotice(null)
    setBusy('opening')
    code.current = null
    ids.current = null
    dialogRedirects.current = []
    sentCode.current = null
    started.current = { mode, pin }
    try {
      const FB = await loadFacebookSdk(connection.appId, connection.graphVersion)
      // Meta ties the code to the redirect_uri of the popup the SDK opens, which the server can't see: note it while
      // FB.login opens the window, for the server's code exchange.
      const onLogin = (response: any) => {
        if (!response?.authResponse?.code) {
          setBusy(null)
          setNotice(prev => prev ?? { ok: false, text: 'Linking was cancelled before WhatsApp shared the account.' })
          return
        }
        // The SDK can call back twice; a code already sent is single-use.
        if (response.authResponse.code === sentCode.current || response.authResponse.code === code.current) return
        code.current = response.authResponse.code
        void finish()
        // No FINISH event within a few seconds (Meta skipped its number step): send the code alone.
        setTimeout(() => void finish(true), 5000)
      }
      const open = window.open
      window.open = function (this: Window, ...args: Parameters<Window['open']>) {
        const r = dialogRedirectsOf(args[0])
        if (r.length) dialogRedirects.current = r
        return open.apply(this, args)
      } as Window['open']
      try {
        FB.login(onLogin, {
          config_id: connection.configId,
          response_type: 'code',
          override_default_response_type: true,
          extras: { setup: {}, ...(mode === 'coexistence' ? { featureType: 'whatsapp_business_app_onboarding' } : {}), sessionInfoVersion: '3' },
        })
      } finally {
        window.open = open
      }
    } catch (e) {
      setBusy(null)
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Could not start linking' })
    }
  }, [connection.appId, connection.configId, connection.graphVersion, mode, pin, finish, renew])

  // Meta's window can sit behind the page, or be closed without the SDK calling back: never leave the button waiting.
  // Clearing `started` makes a late FINISH from that window a no-op.
  const cancel = useCallback(() => {
    if (busy !== 'opening') return
    started.current = null
    code.current = null
    ids.current = null
    setBusy(null)
    setNotice(null)
  }, [busy])

  return { mode, setMode, pin, setPin, busy, notice, start, cancel }
}
