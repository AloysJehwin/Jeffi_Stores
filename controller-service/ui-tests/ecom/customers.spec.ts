// Browser UI tests for the controller panel: the tenants overview and list on controller.localhost. The session comes
// from infra/tests/ui-kit/global-setup.ts (controller_sid, a controller session for an administrator listed in CONTROLLER_OWNER_EMAILS).
//   UI_APP=controller npx playwright test -c infra/playwright.ui.config.ts controller-service/ui-tests/ecom
import { test, expect, type Page } from '@playwright/test'
import { expectPageVisible, watchPageErrors } from '../../../infra/tests/ui-kit/visible'
import { storageStatePath } from '../../../infra/tests/ui-kit/session'

test.use({ storageState: storageStatePath('controller') })

const CONTROLLER = (process.env.UI_BASE_URL || 'http://localhost:3013').replace('://localhost', '://controller.localhost')

// loading.tsx repeats the header, and streamed content waits in a hidden node before it swaps in: count only what shows.
const shown = (page: Page, text: string) => page.getByText(text).filter({ visible: true })

test.describe('controller ecom console (UI)', () => {
  test('customers overview tab renders', async ({ page }) => {
    const errors = watchPageErrors(page)
    const res = await page.goto(`${CONTROLLER}/tenants?tab=overview`)
    expect(res?.status()).toBeLessThan(400)
    await expect(page.getByRole('heading', { name: 'Customers', exact: true })).toBeVisible()
    await expect(shown(page, 'Stores and API (Messaging / Documents) workspaces')).toBeVisible()
    await expectPageVisible(page)
    expect(errors()).toEqual([])
  })

  test('customers list tab renders', async ({ page }) => {
    const errors = watchPageErrors(page)
    await page.goto(`${CONTROLLER}/tenants?tab=list`)
    await expect(page.getByRole('heading', { name: 'Customers', exact: true })).toBeVisible()
    await expect(shown(page, 'Monthly Recurring Revenue')).toBeVisible()
    await expectPageVisible(page)
    expect(errors()).toEqual([])
  })
})
