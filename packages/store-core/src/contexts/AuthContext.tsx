'use client'

import { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react'
import { ensureFingerprintCookie } from '@/lib/client/fp-beacon'
import { bp } from '@/lib/shared/business-path'
import { isEuropeanStore } from '@/lib/legals/europe'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import type { OrderUpdates } from '@/lib/messaging/abroad'

interface User {
  id: string
  email: string
  firstName: string
  lastName: string | null
  phone: string | null
  phoneVerified?: boolean
  dateOfBirth?: string | null
  createdAt: string
  avatarUrl: string | null
  isBusiness?: boolean
  approvalStatus?: string
  companyName?: string
  businessDiscountMap?: Record<string, number>
  policiesAcceptedVersion?: string | null
  requiresPolicyAcceptance?: boolean
  requiresDob?: boolean
  policyVersion?: string
  /** Only in a store outside India that has an SMS or WhatsApp number of its own. */
  orderUpdates?: OrderUpdates | null
}

export interface GoogleProfile {
  email: string
  firstName: string
  lastName: string
}

export type GoogleAuthResult = { newUser: true; profile: GoogleProfile } | { newUser: false; user: User }

interface GoogleSignupArgs {
  accessToken: string
  firstName: string
  lastName?: string
  phone: string
  dateOfBirth: string
}

interface AuthContextType {
  user: User | null
  /** Nobody knows yet whether someone is signed in: without a user, only `!isLoading` means signed out. */
  isLoading: boolean
  /** The server refused or failed to say and is asked again, so `isLoading` lasts: don't hide the page behind it. */
  unsure: boolean
  login: (email: string, otp: string, policiesAccepted?: boolean) => Promise<void>
  googleLogin: (idToken: string) => Promise<void>
  googleLoginWithAccessToken: (accessToken: string) => Promise<GoogleAuthResult>
  googleSignupComplete: (args: GoogleSignupArgs) => Promise<User>
  signup: (data: SignupData) => Promise<void>
  logout: () => Promise<void>
  refreshUser: () => Promise<void>
}

interface SignupData {
  email: string
  otp: string
  firstName: string
  lastName?: string
  phone?: string
  dateOfBirth?: string
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

/** How many times a refused or failed "who am I" is asked again. */
const REPEATS = 5

/** Seconds until then: what the server asks for, else 2, 4, 8 …; never under 2 or over 60. */
const waitSecs = (retryAfter: string | null, repeat: number) =>
  Math.min(60, Math.max(2, Number(retryAfter) || 2 ** (repeat + 1)))

export function AuthProvider({ children, meEndpoint = '/api/auth/me' }: { children: ReactNode; meEndpoint?: string }) {
  const [user, setUser] = useState<User | null>(null)
  // 'first': the page's first question is out. 'again': it was refused or failed, and is asked again shortly.
  const [open, setOpen] = useState<'first' | 'again' | null>('first')
  const question = useRef(0)
  const repeatTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // A store in Europe fingerprints no visitor on arrival: only someone signed in, or about to sign in here.
  const fpAtSignIn = isEuropeanStore(useStoreConfig().region?.country)

  const isBusiness = meEndpoint === '/api/business/me'
  const logoutEndpoint = isBusiness ? '/api/business/logout' : '/api/auth/logout'
  const logoutRedirect = isBusiness ? bp('/business/signin') : '/'

  // A later question, a sign-in or a sign-out: an answer still on its way no longer counts.
  const supersede = () => {
    clearTimeout(repeatTimer.current)
    return ++question.current
  }

  const settle = (known: User | null) => {
    supersede()
    setUser(known)
    setOpen(null)
  }

  // Only the server's word signs someone out: a 401, or an answer that names nobody. While it refuses (429), fails or
  // can't be reached, the user we know stays and it is asked again.
  const askWho = async (repeat = 0): Promise<void> => {
    const mine = supersede()
    let retryAfter: string | null = null
    try {
      const headers: HeadersInit = isBusiness ? { 'X-Auth-Portal': 'business' } : {}
      const response = await fetch(meEndpoint, { credentials: 'include', headers })
      const data = response.ok ? await response.json() : null
      if (mine !== question.current) return
      if (response.ok || response.status === 401) return settle(data?.user ?? null)
      if (response.status !== 429 && !(response.status >= 500)) return setOpen(null)
      retryAfter = response.headers.get('Retry-After')
    } catch {
      if (mine !== question.current) return
    }
    if (repeat >= REPEATS) return setOpen(null)
    setOpen('again')
    repeatTimer.current = setTimeout(() => void askWho(repeat + 1), waitSecs(retryAfter, repeat) * 1000)
  }

  useEffect(() => {
    void askWho()
    return () => {
      supersede()
    }
  }, [])

  // Set the fp_hash device-binding cookie once on mount (SOFT/advisory session signal). evaluateBinding ignores a
  // missing one, so a session without it keeps working.
  useEffect(() => {
    if (!fpAtSignIn) ensureFingerprintCookie()
  }, [fpAtSignIn])
  useEffect(() => {
    if (fpAtSignIn && user) ensureFingerprintCookie()
  }, [fpAtSignIn, user])

  const login = async (email: string, otp: string, policiesAccepted?: boolean) => {
    if (fpAtSignIn) await ensureFingerprintCookie()
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email, otp, policiesAccepted }),
    })
    if (!response.ok) {
      const data = await response.json()
      throw new Error(data.error || 'Login failed')
    }
    const data = await response.json()
    settle(data.user)
  }

  const googleLogin = async (idToken: string) => {
    if (fpAtSignIn) await ensureFingerprintCookie()
    const response = await fetch('/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    })
    if (!response.ok) {
      const data = await response.json()
      throw new Error(data.error || 'Google login failed')
    }
    const data = await response.json()
    settle(data.user)
  }

  const googleLoginWithAccessToken = async (accessToken: string): Promise<GoogleAuthResult> => {
    if (fpAtSignIn) await ensureFingerprintCookie()
    const response = await fetch('/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken }),
    })
    if (!response.ok) {
      const data = await response.json()
      throw new Error(data.error || 'Google login failed')
    }
    const data = await response.json()
    if (data.newUser) {
      return { newUser: true, profile: data.profile as GoogleProfile }
    }
    settle(data.user)
    return { newUser: false, user: data.user as User }
  }

  const googleSignupComplete = async (args: GoogleSignupArgs): Promise<User> => {
    if (fpAtSignIn) await ensureFingerprintCookie()
    const response = await fetch('/api/auth/google/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(args),
    })
    if (!response.ok) {
      const data = await response.json()
      throw new Error(data.error || 'Failed to create account')
    }
    const data = await response.json()
    settle(data.user)
    return data.user
  }

  const signup = async (signupData: SignupData) => {
    if (fpAtSignIn) await ensureFingerprintCookie()
    const response = await fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(signupData),
    })
    if (!response.ok) {
      const data = await response.json()
      throw new Error(data.error || 'Signup failed')
    }
    const data = await response.json()
    settle(data.user)
  }

  const logout = async () => {
    try {
      await fetch(logoutEndpoint, { method: 'POST' })
    } finally {
      settle(null)
      window.location.href = logoutRedirect
    }
  }

  const refreshUser = () => askWho()

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading: !user && open !== null,
        unsure: !user && open === 'again',
        login,
        googleLogin,
        googleLoginWithAccessToken,
        googleSignupComplete,
        signup,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}

/** The signed-in state, or null outside an AuthProvider (a page part drawn where there is none). */
export function useAuthOptional() {
  return useContext(AuthContext) ?? null
}
