import 'server-only'
import { resolve4 } from 'node:dns/promises'
import { cronRootDomain as rootDomain } from '@controller/lib/cron/targets'

// "Can a new store be set up now?": what the provisioning steps need, asked for without building, changing or paying
// for anything (Infrastructure → Provisioning).

export const SETUP_CHECKS = ['engine', 'cluster', 'server', 'images', 'dns', 'payments', 'payouts', 'courier'] as const
export type SetupCheckId = (typeof SETUP_CHECKS)[number]
export interface SetupCheck {
  id: SetupCheckId
  ok: boolean
  /** What was found, or what stands in the way. */
  detail: string
}

const TIMEOUT_MS = 20_000

const text = (e: unknown) => {
  const err = e as { error?: { description?: string }; message?: string }
  return (err?.error?.description || err?.message || String(e)).slice(0, 400)
}

const RUN: Record<SetupCheckId, () => Promise<string>> = {
  async engine() {
    const { PROVISIONING_PROVIDER: provider, PROVISIONING_COMPUTE: compute } = process.env
    if (provider !== 'aws' || compute !== 'k8s')
      throw new Error(`PROVISIONING_PROVIDER=${provider || 'unset'}, PROVISIONING_COMPUTE=${compute || 'unset'} (aws and k8s build real stores)`)
    return 'aws, k8s'
  },
  async cluster() {
    const { list } = await import('@/lib/k8s/client')
    const nodes: any[] = await list<any>('Node')
    const { isReady } = await import('@/lib/k8s/tenant-compute')
    const down = nodes.filter(n => !isReady(n)).map(n => n.metadata?.name)
    if (!nodes.length) throw new Error('the cluster lists no servers')
    if (down.length) throw new Error(`not ready: ${down.join(', ')}`)
    return nodes.map(n => n.metadata?.name).join(', ')
  },
  async server() {
    const { checkNodeLaunch } = await import('@/lib/k8s/tenant-compute')
    const r = await checkNodeLaunch()
    return [r.imageId, r.securityGroupId, r.iamProfile].join(', ')
  },
  async images() {
    const { releaseImages } = await import('@/lib/k8s/tenant-compute')
    const images = await releaseImages()
    const missing = (['storefront', 'admin', 'business', 'messaging', 'documents'] as const).filter(k => !images[k])
    if (missing.length) throw new Error(`no released image for ${missing.join(', ')}`)
    return String(images.storefront).split(':').pop() ?? ''
  },
  async dns() {
    // Every server that takes web traffic serves every store: the wildcard may point at any of them.
    const ingress = (process.env.CLUSTER_INGRESS_IP || '').trim()
    if (!ingress) throw new Error('CLUSTER_INGRESS_IP is not set')
    const { list } = await import('@/lib/k8s/client')
    const nodes = await list<any>('Node').catch(() => [] as any[])
    const ours = new Map<string, string>([[ingress, 'CLUSTER_INGRESS_IP']])
    for (const n of nodes) for (const a of n.status?.addresses ?? []) if (a.type === 'ExternalIP') ours.set(a.address, n.metadata?.name)
    const got = await resolve4(`setup-check.${rootDomain()}`)
    const strange = got.filter(ip => !ours.has(ip))
    if (strange.length) throw new Error(`*.${rootDomain()} → ${strange.join(', ')}: none of our servers (${[...ours.keys()].join(', ')})`)
    return `*.${rootDomain()} → ${got.map(ip => `${ip} (${ours.get(ip)})`).join(', ')}`
  },
  async payments() {
    const { getCentralRazorpay } = await import('@/lib/payments/razorpay')
    await ((await getCentralRazorpay()) as any).payments.all({ count: 1 })
    return 'Razorpay'
  },
  async payouts() {
    const { getCentralRazorpay } = await import('@/lib/payments/razorpay')
    await ((await getCentralRazorpay()) as any).transfers.all({ count: 1 })
    return 'Razorpay Route'
  },
  async courier() {
    const { centralDelhivery } = await import('@/lib/integrations/central')
    const account = await centralDelhivery()
    if (!account) throw new Error('DELHIVERY_API_KEY is not set: only a store with its own courier account can ship')
    const { verifyDelhiveryToken } = await import('@/lib/shipping/delhivery')
    const r = await verifyDelhiveryToken(account.token)
    if (r !== 'valid') throw new Error(r === 'invalid' ? 'Delhivery refused our key' : 'Delhivery did not answer')
    return 'Delhivery'
  },
}

async function check(id: SetupCheckId): Promise<SetupCheck> {
  let timer: NodeJS.Timeout | undefined
  try {
    const late = new Promise<never>((_, no) => {
      timer = setTimeout(() => no(new Error(`no answer within ${TIMEOUT_MS / 1000} s`)), TIMEOUT_MS)
    })
    return { id, ok: true, detail: await Promise.race([RUN[id](), late]) }
  } catch (e) {
    return { id, ok: false, detail: text(e) }
  } finally {
    clearTimeout(timer)
  }
}

/** Every check at once, in their order. */
export const runSetupChecks = (): Promise<SetupCheck[]> => Promise.all(SETUP_CHECKS.map(check))
