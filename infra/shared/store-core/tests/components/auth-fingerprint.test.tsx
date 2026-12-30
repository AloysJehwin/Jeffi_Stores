import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup, act, waitFor } from '@testing-library/react'

let country = 'DE'
const order: string[] = []
const ensure = vi.fn(async () => {
  order.push('fingerprint')
})
vi.mock('@/lib/client/fp-beacon', () => ({ ensureFingerprintCookie: () => ensure() }))
vi.mock('@/contexts/StoreConfigContext', async importOriginal => ({
  ...(await importOriginal<object>()),
  useStoreConfig: () => ({ region: { country } }),
}))

import { AuthProvider, useAuth } from '@/contexts/AuthContext'

const USER = { id: 'u1', email: 'a@example.com', firstName: 'A' }
let signedIn = false
let auth: ReturnType<typeof useAuth>

function Probe() {
  auth = useAuth()
  return null
}

async function mount() {
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  )
  await act(async () => {})
}

beforeEach(() => {
  country = 'DE'
  signedIn = false
  order.length = 0
  ensure.mockClear()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      order.push(String(url))
      if (url === '/api/auth/me') return { ok: signedIn, json: async () => ({ user: USER }) }
      return { ok: true, json: async () => ({ user: USER }) }
    })
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the device fingerprint in a European shop', () => {
  it('is not computed for a visitor who is not signed in', async () => {
    await mount()
    expect(ensure).not.toHaveBeenCalled()
  })

  it('is computed for someone signed in', async () => {
    signedIn = true
    await mount()
    await waitFor(() => expect(ensure).toHaveBeenCalled())
  })

  it('is computed right before a sign-in', async () => {
    await mount()
    await act(() => auth.login('a@example.com', '123456'))
    expect(order.indexOf('fingerprint')).toBeLessThan(order.indexOf('/api/auth/login'))
  })
})

describe('the device fingerprint in an Indian shop', () => {
  it('is computed for every visitor on arrival, as today', async () => {
    country = 'IN'
    await mount()
    expect(ensure).toHaveBeenCalledTimes(1)
  })
})
