'use client'

import { createContext, useContext, useState, useEffect, ReactNode } from 'react'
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
  isLoading: boolean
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

export function AuthProvider({ children, meEndpoint = '/api/auth/me' }: { children: ReactNode; meEndpoint?: string }) {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  // A store in Europe fingerprints no visitor on arrival: only someone signed in, or about to sign in here.
  const fpAtSignIn = isEuropeanStore(useStoreConfig().region?.country)

  const isBusiness = meEndpoint === '/api/business/me'
  const logoutEndpoint = isBusiness ? '/api/business/logout' : '/api/auth/logout'
  const logoutRedirect = isBusiness ? bp('/business/signin') : '/'

  const fetchUser = async () => {
    try {
      const headers: HeadersInit = isBusiness ? { 'X-Auth-Portal': 'business' } : {}
      const response = await fetch(meEndpoint, { credentials: 'include', headers })
      if (response.ok) {
        const data = await response.json()
        setUser(data.user)
      } else {
        setUser(null)
      }
    } catch {
      setUser(null)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    fetchUser()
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
    setUser(data.user)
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
    setUser(data.user)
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
    setUser(data.user)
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
    setUser(data.user)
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
    setUser(data.user)
  }

  const logout = async () => {
    try {
      await fetch(logoutEndpoint, { method: 'POST' })
    } finally {
      setUser(null)
      window.location.href = logoutRedirect
    }
  }

  const refreshUser = async () => {
    await fetchUser()
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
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
