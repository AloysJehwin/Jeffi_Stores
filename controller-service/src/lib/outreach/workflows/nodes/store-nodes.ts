import { errText } from './shared'
import type { NodeExecutor } from './types'

const store = () => import('../../agent/store')

/** An order's status by number, only when it belongs to the contact's phone (loadOrder re-checks it). */
export const storeOrder: NodeExecutor = {
  async execute(ctx) {
    const ref = String(ctx.config.order ?? '').trim().replace(/^#/, '')
    if (!ref) return { kind: 'next', port: 'not_found', output: { found: false, error: 'no_order' } }
    try {
      const m = await store()
      const o = await m.withFlagshipStore(() => m.loadOrder(ref, ctx.contact.phone))
      return o ? { kind: 'next', port: 'found', output: { found: true, ...o.ref } } : { kind: 'next', port: 'not_found', output: { found: false } }
    } catch (e) {
      return { kind: 'next', port: 'not_found', output: { found: false, error: errText(e) } }
    }
  },
}
