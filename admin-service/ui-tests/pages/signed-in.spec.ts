// Browser UI tests for signed-in admin pages: dashboard, products list, one product editor. The session comes from
// infra/tests/ui-kit/global-setup.ts (admin_sid for the seeded store owner); data from infra/scripts/seed-test-db.sql.
//   UI_APP=admin npx playwright test -c infra/playwright.ui.config.ts admin-service/ui-tests/pages
import { test, expect } from '@playwright/test'
import { expectPageVisible, watchPageErrors } from '../../../infra/tests/ui-kit/visible'
import { storageStatePath } from '../../../infra/tests/ui-kit/session'

test.use({ storageState: storageStatePath('admin') })

const PRODUCT_ID = '00000000-0000-4000-b000-000000000001'
// The admin panel lives only on its own host, served at the root (admin.localhost here, admin.<root> in production).
const ADMIN = (process.env.UI_BASE_URL || 'http://localhost:3011').replace('://localhost', '://admin.localhost')

test.describe('admin signed in (UI)', () => {
  test('dashboard greets the store owner', async ({ page }) => {
    const errors = watchPageErrors(page)
    const res = await page.goto(`${ADMIN}/dashboard`)
    expect(res?.status()).toBeLessThan(400)
    await expect(page).not.toHaveURL(/\/login/)
    await expect(page.getByRole('heading', { name: 'Store analytics' })).toBeVisible()
    await expect(page.getByText(/^Welcome back, /)).toBeVisible()
    await expectPageVisible(page)
    expect(errors()).toEqual([])
  })

  test('products list renders', async ({ page }) => {
    const errors = watchPageErrors(page)
    await page.goto(`${ADMIN}/products`)
    await expect(page).not.toHaveURL(/\/login/)
    await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible()
    await expect(page.getByText('Manage your product inventory')).toBeVisible()
    await expectPageVisible(page)
    expect(errors()).toEqual([])
  })

  // A live product is edited through a draft: /edit without one redirects to the product, which redirects to /view.
  test('the product page shows the seeded product', async ({ page }) => {
    const errors = watchPageErrors(page)
    const res = await page.goto(`${ADMIN}/products/${PRODUCT_ID}/view`)
    expect(res?.status()).toBeLessThan(400)
    await expect(page.getByRole('heading', { name: 'API Test Bolt' })).toBeVisible()
    await expectPageVisible(page)
    expect(errors()).toEqual([])
  })

  // Only a browser with the real stylesheet can tell: the menu was in the page, its rules kept it hidden.
  test('on a phone the page keeps its actions behind "…", and the menu opens', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 })
    await page.goto(`${ADMIN}/products/${PRODUCT_ID}/view`)
    await page.getByRole('button', { name: 'More actions' }).filter({ visible: true }).first().click()
    await expect(page.getByRole('menuitem').filter({ visible: true }).first()).toBeVisible()
  })
})
