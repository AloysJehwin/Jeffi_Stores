// Browser UI test for the admin login page (anonymous). Needs the admin app at UI_BASE_URL (default :3011).
//   UI_APP=admin npx playwright test -c infra/playwright.ui.config.ts admin-service/ui-tests/login
import { test, expect } from '@playwright/test'
import { expectPageVisible, watchPageErrors } from '../../../infra/tests/ui-kit/visible'

// The admin panel lives only on its own host, served at the root (admin.localhost here, admin.<root> in production).
const LOCAL = process.env.UI_BASE_URL || 'http://localhost:3011'
const ADMIN = LOCAL.replace('://localhost', '://admin.localhost')

test.describe('admin login (UI)', () => {
  test('the login page shows the admin panel sign-in', async ({ page }) => {
    const errors = watchPageErrors(page)
    const res = await page.goto(`${ADMIN}/login`)
    expect(res?.status()).toBeLessThan(400)
    await expect(page.getByRole('heading', { name: 'Admin Panel' })).toBeVisible()
    await expect(page.getByText('Sign in to access the dashboard')).toBeVisible()
    await expectPageVisible(page)
    expect(errors()).toEqual([])
  })

  // Production redirects drop the port and use https (the load balancer's), which `next start` on :3011 doesn't
  // serve, so check the redirect itself; the login page is the test above.
  test('a signed-out visit to the dashboard redirects to the login page', async ({ request }) => {
    const res = await request.get(`${LOCAL}/dashboard`, { headers: { host: new URL(ADMIN).host }, maxRedirects: 0 })
    expect([302, 303, 307, 308]).toContain(res.status())
    expect(new URL(res.headers()['location'], 'http://x').pathname).toBe('/login')
  })

  test('/admin on the bare host is refused, as in production', async ({ request }) => {
    expect((await request.get(`${LOCAL}/admin/login`, { maxRedirects: 0 })).status()).toBe(403)
  })
})
