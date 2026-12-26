import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import CertList from '@controller/app/(portal)/certportal/certs/CertList'

const future = new Date(Date.now() + 86_400_000).toISOString()
const cert = (o: any) => ({ serial: 'S1', commonName: 'cn', role: 'admin', storeName: 'Acme', adminHost: 'admin-acme.jeffistores.in', expiresAt: future, downloadedAt: null, status: 'available', ...o })
const stub = (certs: any[]) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ certs }) })))
afterEach(() => vi.unstubAllGlobals())

describe('CertList', () => {
  it('words a controller certificate as a controller sign-in and offers the download without a mobile step', async () => {
    stub([cert({ role: 'controller', storeName: 'Jeffi Controller', adminHost: 'controller.jeffistores.in', isController: true, needsMobile: false })])
    render(<CertList />)
    expect(await screen.findByText(/Use it to sign in to the controller at/)).toBeInTheDocument()
    expect(screen.getByText('controller.jeffistores.in')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Download certificate/ })).toBeInTheDocument()
    expect(screen.queryByText(/Verify your mobile number/)).toBeNull()
  })

  it("dates a store's certificate on its clock and Jeffi's own on Indian time", async () => {
    stub([cert({ serial: 'S1', expiresAt: '2027-10-05T02:00:00Z', timeZone: 'America/New_York' }), cert({ serial: 'S2', expiresAt: '2027-10-05T02:00:00Z', timeZone: null })])
    render(<CertList />)
    expect(await screen.findByText('Expires 4 Oct 2027')).toBeInTheDocument()
    expect(screen.getByText('Expires 5 Oct 2027')).toBeInTheDocument()
  })

  it('keeps the admin wording and mobile step for an admin certificate', async () => {
    stub([cert({ needsMobile: true })])
    render(<CertList />)
    expect(await screen.findByText(/Admin panel:/)).toBeInTheDocument()
    expect(screen.getByText(/Verify your mobile number/)).toBeInTheDocument()
  })
})
