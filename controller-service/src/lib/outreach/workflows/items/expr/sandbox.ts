// The QuickJS sandbox behind expressions and the Code node: no I/O, memory and time capped. One per node run; dispose()
// frees it. Data comes in through host functions (ExprHost.data), dates through the Luxon bridge.

import { newQuickJSWASMModuleFromVariant, shouldInterruptAfterDeadline, type QuickJSContext, type QuickJSHandle, type QuickJSRuntime, type QuickJSWASMModule } from 'quickjs-emscripten-core'
import variant from '@jitl/quickjs-singlefile-cjs-release-sync'
import jmespath from 'jmespath'
import { LuxonBridge } from './luxon-bridge'
import { PRELUDE } from './prelude'

export interface ExprHost {
  /** Answers the sandbox's data requests (item, input, paired, nodeItems, static...); throws with a message on a bad request. */
  data(kind: string, args: any): unknown
  /** The workflow's time zone ($now, DateTime). */
  zone: string
  /** md5, sha1, sha256, sha512... of a text; absent in the browser. */
  hash?(algo: string, text: string, encoding: string): string
}

/** n8n static data handed to a Code run: the workflow's ('global') and this node's. */
export type StaticDataSet = { global?: Record<string, unknown>; node?: Record<string, unknown> }

export class SandboxError extends Error {
  constructor(message: string, readonly kind: 'syntax' | 'runtime' | 'timeout' | 'memory' = 'runtime') {
    super(message)
    this.name = 'SandboxError'
  }
}

let mod: Promise<QuickJSWASMModule> | null = null
export const quickjs = (): Promise<QuickJSWASMModule> => (mod ??= newQuickJSWASMModuleFromVariant(variant as never))

const b64 = {
  enc(s: string): string {
    const g = globalThis as { Buffer?: { from(s: string, e?: string): { toString(e: string): string } } }
    if (g.Buffer) return g.Buffer.from(s, 'utf8').toString('base64')
    return btoa(String.fromCharCode(...new TextEncoder().encode(s)))
  },
  dec(s: string): string {
    const g = globalThis as { Buffer?: { from(s: string, e?: string): { toString(e: string): string } } }
    if (g.Buffer) return g.Buffer.from(s, 'base64').toString('utf8')
    return new TextDecoder().decode(Uint8Array.from(atob(s), c => c.charCodeAt(0)))
  },
}

const reviveNumbers = (_k: string, v: unknown) => (v === '__NaN__' ? NaN : v === '__Inf__' ? Infinity : v === '__-Inf__' ? -Infinity : v)

export class Sandbox {
  private logs: string[] = []
  private disposed = false
  private constructor(private rt: QuickJSRuntime, private vm: QuickJSContext) {}

  static async create(host: ExprHost, opts: { memoryMb?: number } = {}): Promise<Sandbox> {
    return Sandbox.createWith(await quickjs(), host, opts)
  }

  /** Synchronous once the WASM module is loaded (await quickjs() first). */
  static createWith(q: QuickJSWASMModule, host: ExprHost, opts: { memoryMb?: number } = {}): Sandbox {
    const rt = q.newRuntime()
    rt.setMemoryLimit((opts.memoryMb ?? 64) * 1024 * 1024)
    rt.setMaxStackSize(1024 * 1024)
    const vm = rt.newContext()
    const box = new Sandbox(rt, vm)
    const lux = new LuxonBridge(host.zone)
    const fn = (name: string, impl: (...a: string[]) => string) => {
      const h = vm.newFunction(name, (...args: QuickJSHandle[]) => vm.newString(impl(...args.map(a => (vm.typeof(a) === 'undefined' ? '' : String(vm.dump(a)))))))
      vm.setProp(vm.global, name, h)
      h.dispose()
    }
    const wrap = (f: () => unknown) => {
      try {
        const v = f()
        return JSON.stringify(v === undefined ? {} : { v })
      } catch (e) {
        return JSON.stringify({ e: (e as Error)?.message ?? String(e) })
      }
    }
    fn('__hd', (kind, args) => wrap(() => host.data(kind, args ? JSON.parse(args) : null)))
    fn('__hl', req => lux.handle(req))
    fn('__hj', (obj, expr) => wrap(() => jmespath.search(JSON.parse(obj), expr)))
    fn('__hh', (algo, text, enc) => {
      if (algo === 'base64encode') return b64.enc(text)
      if (algo === 'base64decode') return b64.dec(text)
      if (!host.hash) throw new Error('hash() is not available here')
      return host.hash(algo, text, enc || 'hex')
    })
    fn('__hn', (num, locale, opts) => {
      try {
        return new Intl.NumberFormat(locale || undefined, JSON.parse(opts || '{}')).format(Number(num))
      } catch {
        return String(num)
      }
    })
    fn('__hlog', line => {
      if (box.logs.length < 500) box.logs.push(line.slice(0, 10_000))
      return ''
    })
    box.exec(PRELUDE, 5000)
    return box
  }

  private deadline(ms: number) {
    this.rt.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + ms))
  }

  private errorOf(h: QuickJSHandle): SandboxError {
    const e = this.vm.dump(h) as { name?: string; message?: string } | string
    h.dispose()
    const msg = typeof e === 'string' ? e : e?.message ?? JSON.stringify(e)
    const name = typeof e === 'object' ? e?.name : undefined
    if (/interrupted/i.test(msg) || name === 'InternalError' && /interrupt/i.test(msg)) return new SandboxError('The expression took too long and was stopped', 'timeout')
    if (/out of memory/i.test(msg)) return new SandboxError('The expression used too much memory', 'memory')
    return new SandboxError(name && name !== 'Error' ? `${name}: ${msg}` : msg, name === 'SyntaxError' ? 'syntax' : 'runtime')
  }

  /** Runs code and returns its result as a string (the prelude's serialized form). */
  private exec(code: string, timeoutMs: number): string {
    if (this.disposed) throw new SandboxError('The sandbox was closed')
    this.deadline(timeoutMs)
    const r = this.vm.evalCode(code, 'expression.js')
    if (r.error) throw this.errorOf(r.error)
    const out = this.vm.typeof(r.value) === 'string' ? this.vm.getString(r.value) : ''
    r.value.dispose()
    return out
  }

  private parse(s: string): unknown {
    const o = JSON.parse(s, reviveNumbers) as { u?: 1; v?: unknown }
    return o.u ? undefined : o.v
  }

  /** One `{{ }}` segment for item `itemIndex`. */
  evaluate(code: string, itemIndex: number, extra?: Record<string, unknown>, timeoutMs = 2000): unknown {
    const ex = extra ? JSON.stringify(JSON.stringify(extra)) : 'null'
    return this.parse(this.exec(`__setItem(${itemIndex | 0}, ${ex}); __evalOne(function () { return (${code}\n) })`, timeoutMs))
  }

  /** The Code node: 'all' runs once with $input.all(), 'each' once per item with $json. Returns items as plain JSON. */
  /** `continueOnFail`: in 'each' mode an item that throws becomes { json: { error } } instead of failing the run. */
  runCode(src: string, mode: 'all' | 'each', timeoutMs = 30_000, continueOnFail = false, statics?: StaticDataSet): { items: unknown[]; logs: string[]; statics?: StaticDataSet } {
    if (this.disposed) throw new SandboxError('The sandbox was closed')
    this.logs = []
    this.deadline(timeoutMs)
    try {
      return this.runCodeInner(src, mode, continueOnFail, statics)
    } catch (e) {
      // Static data changed before the code threw is kept, as in n8n (the object is shared, not copied).
      if (statics && e && typeof e === 'object') {
        try {
          const last = this.parse(this.exec('__lastStatics()', 1000)) as StaticDataSet | null
          if (last) (e as { statics?: StaticDataSet }).statics = last
        } catch { /* the sandbox may be unusable after a timeout */ }
      }
      throw e
    }
  }

  private runCodeInner(src: string, mode: 'all' | 'each', continueOnFail: boolean, statics?: StaticDataSet): { items: unknown[]; logs: string[]; statics?: StaticDataSet } {
    const r = this.vm.evalCode(`__setItem(0, null); __runCode(${JSON.stringify(src)}, ${JSON.stringify(mode)}, ${continueOnFail ? 'true' : 'false'}, ${statics ? JSON.stringify(statics) : 'null'})`, 'code.js')
    if (r.error) throw this.errorOf(r.error)
    const promise = r.value
    try {
      for (let i = 0; i < 1_000_000; i++) {
        const jobs = this.rt.executePendingJobs()
        if (jobs.error) throw this.errorOf(jobs.error)
        if (jobs.value === 0) break
      }
      const state = this.vm.getPromiseState(promise)
      if (state.type === 'pending') throw new SandboxError('The code awaited something that never finished')
      if (state.type === 'rejected') throw this.errorOf(state.error)
      const out = this.vm.typeof(state.value) === 'string' ? this.vm.getString(state.value) : '{"v":[]}'
      if (!state.notAPromise) state.value.dispose()
      const res = (this.parse(out) as { items?: unknown[]; statics?: StaticDataSet | null } | null) ?? {}
      return { items: res.items ?? [], logs: this.logs, ...(res.statics ? { statics: res.statics } : {}) }
    } finally {
      promise.dispose()
    }
  }

  get consoleLogs(): string[] {
    return this.logs
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    try {
      this.vm.dispose()
      this.rt.dispose()
    } catch {
      /* a leaked handle shows up in tests, not in runs */
    }
  }
}
