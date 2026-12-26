import 'server-only'
import { after } from 'next/server'
import { resolveTenant, runWithTenantContext } from '@/lib/tenancy/tenant-context'

/** Run work after the response is sent, in the request's store; inline when there is no request. */
export async function afterResponse(job: () => Promise<unknown>): Promise<void> {
  const tenant = await resolveTenant().catch(() => null)
  const run = () => (tenant ? runWithTenantContext(tenant, job) : job()).catch(err => console.error('[after-response] background job failed', err))
  try {
    after(run)
  } catch {
    void run()
  }
}
