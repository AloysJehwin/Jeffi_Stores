import 'server-only'

// Asks AWS for the store's server as a dry run before the setup builds anything: a missing image, group or permission
// used to show only at "launch server", after the store had been billed and its first steps had run.

/** What stays wrong however often it is asked; everything else (a timeout, a busy API) is tried again. */
const REFUSED = /UnauthorizedOperation|\bInvalid[A-Za-z]+|\bUnsupported\b|k8s node launch needs|has no K3S_TOKEN/

/** Throws when AWS would refuse a server of this type: "preflight: …" (the setup stops) for a lasting refusal. */
export async function assertServerLaunch(instanceType: string | null | undefined): Promise<void> {
  const { checkNodeLaunch } = await import('@/lib/k8s/tenant-compute')
  try {
    await checkNodeLaunch(instanceType)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    throw REFUSED.test(msg) ? new Error(`preflight: the store's server can't be launched: ${msg}`) : e
  }
}
