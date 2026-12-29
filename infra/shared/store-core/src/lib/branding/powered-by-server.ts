import 'server-only'
import { showPoweredBy } from './powered-by'

/** Whether the current store shows the link: its plan, then the "hide" switch in Site controls. */
export async function currentPoweredByVisible(hidden: boolean): Promise<boolean> {
  try {
    const { billingTenantId } = await import('@/lib/tenancy/tenant-context')
    const { getTenantPlan } = await import('@/lib/auth/plan-gate')
    const { plan } = await getTenantPlan(await billingTenantId())
    return showPoweredBy({ plan, hidden })
  } catch {
    return true
  }
}

/** The merchant's slug for ?ref= and utm_campaign; the flagship is 'flagship'. */
export async function currentPoweredBySlug(): Promise<string> {
  try {
    const { resolveTenant } = await import('@/lib/tenancy/tenant-context')
    return (await resolveTenant())?.slug ?? 'flagship'
  } catch {
    return 'flagship'
  }
}

/** The one-line footer link for a shopper email, or '' when the plan or the store's switch hides it. */
export async function poweredByEmailLine(m: { locale: string; t: (key: string) => string }): Promise<string> {
  // Never in the way of an order email.
  try {
    const { getSiteControls } = await import('@/lib/catalog/site-controls')
    const { poweredByHref } = await import('./powered-by')
    const c = await getSiteControls()
    if (!(await currentPoweredByVisible(!c.flags.poweredByEnabled))) return ''
    const href = poweredByHref({ surface: 'email', slug: await currentPoweredBySlug(), locale: m.locale }).replace(/&/g, '&amp;')
    return `<a href="${href}" target="_blank" rel="nofollow noopener" style="color:#9ca3af;font-size:12px;text-decoration:none">${m.t('poweredBy')}</a>`
  } catch {
    return ''
  }
}

/** Whether the store's plan lets it hide the link (Growth and above): the Site controls switch is locked otherwise. */
export async function currentPlanCanHidePoweredBy(): Promise<boolean> {
  return !(await currentPoweredByVisible(true))
}
