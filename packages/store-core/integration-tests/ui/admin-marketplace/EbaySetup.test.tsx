import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import ConnectPanel from '@/components/admin/marketplace/ConnectPanel'
import EbaySetup from '@/components/admin/marketplace/EbaySetup'
import type { MarketplaceConnectionStatus } from '@/lib/marketplace/connection-route'
import { res, routeFetch } from './marketplace-kit'

vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast: vi.fn() }), useToast: () => ({ showToast: vi.fn() }) }))

const status = (over: Partial<MarketplaceConnectionStatus> = {}): MarketplaceConnectionStatus => ({
  channel: 'ebay' as any,
  connected: false,
  mode: null,
  fields: [{ key: 'client_id', label: 'App ID (Client ID)', secret: false, set: false, value: null, placeholder: null }],
  pushUrl: 'https://shop.test/api/webhooks/marketplaces/ebay',
  hasPushToken: false,
  pushTokenRotatedAt: null,
  previousTokenValidUntil: null,
  ipAllowlist: [],
  lastEventAt: null,
  ...over,
})

describe('eBay setup steps', () => {
  it('before saving: the deletion address to copy, the token promised after save, sign-in waits', () => {
    render(<EbaySetup status={status()} canWrite />)
    expect(screen.getByText('https://shop.test/api/webhooks/marketplaces/ebay')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy the deletion notices address' })).toBeInTheDocument()
    expect(screen.getByText('Save the keys first: the token appears here.')).toBeInTheDocument()
    expect(screen.getByText(`${window.location.origin}/api/admin/marketplaces/ebay/oauth/callback`)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Sign in with eBay/ })).toBeDisabled()
    expect(screen.getByText('Save the keys before signing in.')).toBeInTheDocument()
  })

  it('saved and signed in: the token to copy, sign in again, and until when', () => {
    routeFetch([[/categories$/, res({ rows: [] })]])
    render(<EbaySetup status={status({ connected: true, mode: 'live', signedIn: true, shown: { verification_token: 'tok_abcdefghijklmnopqrstuvwxyz0123456789', signed_in_until: '2028-06-25T12:00:00.000Z' } })} canWrite />)
    expect(screen.getByText('tok_abcdefghijklmnopqrstuvwxyz0123456789')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy the verification token' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Sign in with eBay again/ })).toBeEnabled()
    expect(screen.getByText(/^Signed in with eBay until /)).toBeInTheDocument()
  })

  it('without write access: steps only, no sign-in button', () => {
    render(<EbaySetup status={status({ connected: true })} canWrite={false} />)
    expect(screen.queryByRole('button', { name: /Sign in with eBay/ })).toBeNull()
  })

  it('the connect form shows the steps for eBay instead of the push-token card', () => {
    render(<ConnectPanel status={status({ connected: true, mode: 'sandbox', hasPushToken: true })} canWrite onChanged={vi.fn()} />)
    expect(screen.getByText('How eBay connects')).toBeInTheDocument()
    expect(screen.queryByText('Push token')).toBeNull()
  })
})
