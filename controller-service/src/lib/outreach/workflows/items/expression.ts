// Evaluates n8n expressions for one node run: '={{ js }}' and '=text {{ js }} text'. The sandbox is made on first use and
// freed by dispose(); one per node run.

import type { QuickJSWASMModule } from 'quickjs-emscripten-core'
import { ExpressionError } from './errors'
import { exprData, type ExprScope } from './expr/data'
import { Sandbox, SandboxError, quickjs, type StaticDataSet } from './expr/sandbox'
import { expressionBody, segments, singleCode } from './expr/segments'

export type { ExprScope } from './expr/data'

/** Text for a value inside a mixed template: objects as JSON, null and undefined as nothing. */
export const asText = (v: unknown): string => (v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v))

/** True when any string in the value is an expression. */
export function hasExpression(v: unknown): boolean {
  if (typeof v === 'string') return v.startsWith('=')
  if (Array.isArray(v)) return v.some(hasExpression)
  if (v && typeof v === 'object') return Object.values(v).some(hasExpression)
  return false
}

export class Evaluator {
  private box: Sandbox | null = null
  constructor(private q: QuickJSWASMModule, private scope: ExprScope, private opts: { zone: string; hash?: (algo: string, text: string, enc: string) => string; memoryMb?: number }) {}

  static async create(scope: ExprScope, opts: { zone: string; hash?: (algo: string, text: string, enc: string) => string; memoryMb?: number }): Promise<Evaluator> {
    return new Evaluator(await quickjs(), scope, opts)
  }

  private sandbox(): Sandbox {
    return (this.box ??= Sandbox.createWith(this.q, { data: exprData(this.scope), zone: this.opts.zone, hash: this.opts.hash }, { memoryMb: this.opts.memoryMb }))
  }

  /** One expression string; a string without '=' comes back unchanged. */
  expression(value: string, itemIndex = 0, extra?: Record<string, unknown>, parameter?: string): unknown {
    const body = expressionBody(value)
    if (body === null) return value
    const segs = segments(body)
    try {
      const one = singleCode(segs)
      if (one !== null) return one === '' ? undefined : this.sandbox().evaluate(one, itemIndex, extra)
      let out = ''
      for (const s of segs) out += s.kind === 'text' ? s.text : s.code === '' ? '' : asText(this.sandbox().evaluate(s.code, itemIndex, extra))
      return out
    } catch (e) {
      if (e instanceof SandboxError) throw new ExpressionError(e.message, { parameter, itemIndex })
      throw e
    }
  }

  /** A parameter value with every expression inside it evaluated (objects and arrays deep). */
  value(v: unknown, itemIndex = 0, extra?: Record<string, unknown>, parameter?: string): unknown {
    if (typeof v === 'string') return v.startsWith('=') ? this.expression(v, itemIndex, extra, parameter) : v
    if (Array.isArray(v)) return v.map((x, i) => this.value(x, itemIndex, extra, parameter ? `${parameter}[${i}]` : undefined))
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, this.value(x, itemIndex, extra, parameter ? `${parameter}.${k}` : k)]))
    return v
  }

  /** The Code node. */
  runCode(src: string, mode: 'all' | 'each', timeoutMs?: number, continueOnFail = false, statics?: StaticDataSet): { items: unknown[]; logs: string[]; statics?: StaticDataSet } {
    try {
      return this.sandbox().runCode(src, mode, timeoutMs, continueOnFail, statics)
    } catch (e) {
      if (e instanceof SandboxError) {
        const err = new ExpressionError(e.message, { description: e.kind === 'syntax' ? 'The code has a syntax error' : undefined })
        const kept = (e as { statics?: StaticDataSet }).statics
        if (kept) (err as { statics?: StaticDataSet }).statics = kept
        throw err
      }
      throw e
    }
  }

  /** Points the same sandbox at another set of inputs (a node that runs several times). */
  rescope(patch: Partial<ExprScope>): void {
    Object.assign(this.scope, patch)
  }

  dispose(): void {
    this.box?.dispose()
    this.box = null
  }
}
