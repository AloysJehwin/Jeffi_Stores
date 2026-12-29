import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const h = vi.hoisted(() => ({ tenant: null as string | null, area: vi.fn() }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(h.tenant ? { 'x-tenant-id': h.tenant } : {}) }))
vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('NOT_FOUND') },
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/workflows/mails',
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('@/lib/controller-auth/page', () => ({ controllerPageArea: h.area }))
vi.mock('@controller/app/(controller)/controller/workflows/mails/MailsClient', () => ({ default: () => <p>the emails</p> }))

import MailsPage from '@controller/app/(controller)/controller/workflows/mails/page'
import Loading from '@controller/app/(controller)/controller/workflows/mails/loading'

beforeEach(() => {
  h.tenant = null
  h.area.mockReset()
})

describe('controller/workflows/mails', () => {
  it('asks for the outreach area before it shows the emails', async () => {
    const html = renderToStaticMarkup(await MailsPage())
    expect(h.area).toHaveBeenCalledWith('outreach')
    expect(html).toContain('the emails')
    expect(renderToStaticMarkup(<Loading />)).toContain('Emails to shops')
  })

  it('shows nothing to somebody without the area, or on a store host', async () => {
    h.area.mockRejectedValue(new Error('REDIRECT'))
    await expect(MailsPage()).rejects.toThrow('REDIRECT')
    h.tenant = 't1'
    await expect(MailsPage()).rejects.toThrow('NOT_FOUND')
  })
})
