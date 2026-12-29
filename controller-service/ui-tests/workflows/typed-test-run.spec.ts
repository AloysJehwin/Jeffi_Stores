// Browser UI test: the Test panel of a workflow asks for the trigger's declared inputs (typed fields), nothing about a store,
// and a dry run on a typed row shows its values on the call step. Also keeps the form controls on the 32px control height.
//   UI_APP=controller npx playwright test -c infra/playwright.ui.config.ts controller-service/ui-tests/workflows
import { test, expect, type Page } from '@playwright/test'
import { expectPageVisible, watchPageErrors } from '../../../infra/tests/ui-kit/visible'
import { storageStatePath } from '../../../infra/tests/ui-kit/session'

test.use({ storageState: storageStatePath('controller') })

const CONTROLLER = (process.env.UI_BASE_URL || 'http://localhost:3013').replace('://localhost', '://controller.localhost')
const API = `${CONTROLLER}/api/admin/ecom/outreach/workflows`
const LABELS = ['Business name', 'Phone', 'What the business does', 'City', 'Language of the call', 'Where the lead came from', 'Google Maps link', 'Reviews', 'Notes for the caller', 'Rating', 'Rating from', 'Number of ratings', 'What customers like', 'Services or products', 'Address', 'Opening hours', 'Years running', 'Owner name']
const CONTROL = 'input:not([type=checkbox]):not([type=hidden]), select, [role=combobox], button.h-control'

let workflowId = ''

test.describe('typed test run (UI)', () => {
  test.beforeAll(async ({ playwright }) => {
    const ctx = await playwright.request.newContext({ storageState: storageStatePath('controller') })
    const res = await ctx.post(`${API}/templates`, { data: { key: 'showcase-call', name: `UI typed test ${Date.now()}`, choices: { 'agent:showcase-offer': { create: true }, 'workflow:showcase-callback': { leave: true } } } })
    expect(res.ok(), await res.text()).toBe(true)
    workflowId = (await res.json()).workflow.id
    await ctx.dispose()
  })

  test.afterAll(async ({ playwright }) => {
    if (!workflowId) return
    const ctx = await playwright.request.newContext({ storageState: storageStatePath('controller') })
    await ctx.delete(`${API}/${workflowId}`).catch(() => {})
    await ctx.dispose()
  })

  async function openTest(page: Page) {
    await page.goto(`${CONTROLLER}/workflows/${workflowId}`)
    await page.getByRole('button', { name: 'Test run' }).click()
    await expect(page.getByText('Test execution')).toBeVisible()
  }

  async function heights(page: Page, scope: string) {
    return page.locator(`${scope} :is(${CONTROL})`).evaluateAll(els =>
      els.filter(e => (e as HTMLElement).offsetParent !== null).map(e => Math.round(e.getBoundingClientRect().height * 10) / 10),
    )
  }

  test('asks for exactly the declared fields, no store and no by-ID lookup', async ({ page }) => {
    const errors = watchPageErrors(page)
    await openTest(page)
    const form = page.getByTestId('test-row').first()
    for (const l of LABELS) await expect(form.getByLabel(l, { exact: true }), l).toBeVisible()
    await expect(form.locator('label')).toHaveCount(LABELS.length)
    // The node palette has a "Store" category; only the Test card matters here.
    const card = form.locator('xpath=ancestor::*[.//*[normalize-space()="Test execution"]][1]')
    await expect(card.getByText('Store', { exact: true })).toHaveCount(0)
    await expect(card.getByText('By ID')).toHaveCount(0)
    await expectPageVisible(page)
    expect(errors()).toEqual([])
  })

  test('a dry run on a typed row puts its values on the call step', async ({ page }) => {
    await openTest(page)
    const form = page.getByTestId('test-row').first()
    const field = (label: string) => form.getByLabel(label, { exact: true })
    await field('Business name').fill('Sri Ganesh Sweets')
    await field('Phone').fill('9600000001')
    await field('What the business does').fill('Sweet shop')
    await field('Rating').fill('4.6')
    await field('Number of ratings').fill('312')
    await field('Years running').fill('12')
    await field('Where the lead came from').click()
    await page.getByRole('option', { name: 'google_maps', exact: true }).click()
    await expect(page.getByRole('switch', { name: 'Dry run' }).or(page.getByRole('checkbox', { name: 'Dry run' }))).toBeChecked()
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(page.getByText('Dry run started').first()).toBeVisible({ timeout: 15_000 })
    await page.getByRole('link', { name: 'Open run', exact: true }).first().click()
    await expect(page.getByText('Sri Ganesh Sweets').filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 })
    for (const v of ['4.6', '312', 'google_maps']) await expect(page.getByText(v).filter({ visible: true }).first()).toBeVisible()
  })

  test('form controls are 32px tall in the test form, the inspector and the new-execution form', async ({ page }) => {
    await openTest(page)
    const test32 = (hs: number[], where: string) => {
      expect(hs.length, `${where} has controls`).toBeGreaterThan(0)
      for (const h of hs) expect(Math.abs(h - 32), `${where} control height ${h}`).toBeLessThanOrEqual(1)
    }
    test32(await heights(page, '[data-testid=test-row]'), 'test form')
    await page.getByText('Showcase reach on call').first().click().catch(() => {})
    if (await page.locator('aside').count()) test32(await heights(page, 'aside'), 'inspector')
    await page.goto(`${CONTROLLER}/workflows/executions`)
    const create = page.getByRole('button', { name: /new execution/i })
    if (await create.count()) {
      await create.click()
      test32(await heights(page, '[role=dialog], form'), 'new execution form')
    }
  })
})
