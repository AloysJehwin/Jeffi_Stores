import jsonata from 'jsonata'
import { FUNCTIONS } from './functions'
import { hasExpression } from './scan'

// {{= expression }}: JSONata over $input, $json, $trigger, $vars, $nodes, $env, $run, $recipient, $lead and $contact, plus our functions. No host objects, no
// secrets (the scope is rebuilt from those names), a time box, a depth limit and a size cap. Browser-safe.

export { hasExpression, wholeExpression, collectExpressions, scan } from './scan'
export type { Seg, FoundExpression } from './scan'

export const EXPR_LIMITS = { timeoutMs: 20, depth: 250, sequence: 10000, resultBytes: 65536, sourceChars: 2000 } as const

export const SCOPE_NAMES = ['input', 'json', 'trigger', 'vars', 'nodes', 'env', 'run', 'recipient', 'lead', 'contact'] as const

export class ExprError extends Error {
  constructor(
    message: string,
    readonly code: 'syntax' | 'timeout' | 'depth' | 'too_large' | 'runtime' = 'runtime',
  ) {
    super(message)
  }
}

/** True when the text holds at least one `{{= }}`. */
export const isExpression = (text: unknown): boolean => typeof text === 'string' && hasExpression(text)

const BUILTINS = new Set(
  ('sum count max min average string substring substringBefore substringAfter lowercase uppercase length trim pad match contains replace split join ' +
    'formatNumber formatBase formatInteger parseInteger number floor ceil round abs sqrt power random boolean not map zip filter single reduce sift keys ' +
    'lookup append exists spread merge reverse each error assert type sort shuffle distinct base64encode base64decode encodeUrlComponent encodeUrl ' +
    'decodeUrlComponent decodeUrl toMillis fromMillis clone now millis').split(' '),
)
const KNOWN = new Set<string>([...SCOPE_NAMES, ...BUILTINS, ...Object.keys(FUNCTIONS)])

type Node = Record<string, any>

const cache = new Map<string, jsonata.Expression>()

function compile(source: string): jsonata.Expression {
  if (source.length > EXPR_LIMITS.sourceChars) throw new ExprError(`The expression is longer than ${EXPR_LIMITS.sourceChars} characters`, 'syntax')
  const hit = cache.get(source)
  if (hit) return hit
  let e: jsonata.Expression
  try {
    e = jsonata(source, { timeout: EXPR_LIMITS.timeoutMs, stack: EXPR_LIMITS.depth, sequence: EXPR_LIMITS.sequence })
  } catch (err) {
    const x = err as { message?: string; position?: number }
    throw new ExprError(`${x.message ?? 'Syntax error'}${x.position != null ? ` (at ${x.position})` : ''}`, 'syntax')
  }
  for (const [name, fn] of Object.entries(FUNCTIONS)) e.registerFunction(name, fn)
  // $eval would parse text into a fresh expression; no.
  e.registerFunction('eval', () => {
    throw new Error('$eval is not available')
  })
  if (cache.size >= 200) cache.delete(cache.keys().next().value as string)
  cache.set(source, e)
  return e
}

function fail(err: unknown): never {
  if (err instanceof ExprError) throw err
  const x = err as { code?: string; message?: string }
  if (x?.code === 'D1012') throw new ExprError(`Took longer than ${EXPR_LIMITS.timeoutMs} ms`, 'timeout')
  if (x?.code === 'D1011') throw new ExprError('Nested too deep', 'depth')
  throw new ExprError(x?.message ?? String(err), 'runtime')
}

/**
 * Evaluates one expression. The scope is read for the SCOPE_NAMES only. Returns a plain JSON
 * value (undefined for "nothing"); throws ExprError. The limits are JSONata's own guardrails, checked at every step of the
 * (async) evaluation: they stop runaway recursion and long chains between steps, not a single slow built-in call.
 */
export async function evaluate(expression: string, scope: unknown): Promise<unknown> {
  const e = compile(expression)
  const s = (scope && typeof scope === 'object' ? scope : {}) as Record<string, unknown>
  const bindings: Record<string, unknown> = {}
  for (const k of SCOPE_NAMES) bindings[k] = s[k]
  let result: unknown
  try {
    result = await e.evaluate(undefined, bindings)
  } catch (err) {
    fail(err)
  }
  if (result === undefined) return undefined
  const r = result as { _jsonata_function?: boolean; _jsonata_lambda?: boolean } | null
  if (typeof result === 'function' || r?._jsonata_function || r?._jsonata_lambda) throw new ExprError('The expression gives a function, not a value', 'runtime')
  let text: string | undefined
  try {
    text = JSON.stringify(result)
  } catch {
    throw new ExprError('The result cannot be shown as data', 'runtime')
  }
  if (text === undefined) return undefined
  if (text.length > EXPR_LIMITS.resultBytes) throw new ExprError(`The result is larger than ${EXPR_LIMITS.resultBytes / 1024} KB`, 'too_large')
  return JSON.parse(text)
}

export interface ExpressionCheck {
  ok: boolean
  /** Syntax or size problem. */
  error?: string
  /** `$names` that are neither in scope, a function, nor bound inside the expression. */
  unknown: string[]
  /** What it reads, in `{{path}}` form: `nodes.orders.items`, `contact.phone`. */
  paths: string[]
}

/** Parses without running: syntax errors, unknown names and the paths read. */
export function checkExpression(source: string): ExpressionCheck {
  let ast: Node
  try {
    ast = compile(source).ast() as Node
  } catch (err) {
    return { ok: false, error: err instanceof ExprError ? err.message : String(err), unknown: [], paths: [] }
  }
  const bound = new Set<string>()
  const used = new Set<string>()
  const paths = new Set<string>()
  const SCOPE = new Set<string>(SCOPE_NAMES)
  const kids = (n: Node, skip?: string) => {
    for (const [k, v] of Object.entries(n)) if (k !== skip) walk(v)
  }
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) return n.forEach(walk)
    if (!n || typeof n !== 'object') return
    const node = n as Node
    if (node.type === 'lambda') for (const a of node.arguments ?? []) if (a?.type === 'variable') bound.add(a.value)
    if (node.type === 'bind' && node.lhs?.type === 'variable') bound.add(node.lhs.value)
    if (node.type === 'variable') {
      if (node.value) used.add(node.value)
      if (SCOPE.has(node.value)) paths.add(node.value)
      return
    }
    if (node.type === 'path' && node.steps?.[0]?.type === 'variable') {
      const head = node.steps[0].value as string
      used.add(head)
      if (SCOPE.has(head)) {
        const parts = [head]
        let i = 1
        for (; i < node.steps.length && node.steps[i].type === 'name'; i++) {
          parts.push(node.steps[i].value)
          if (node.steps[i].stages || node.steps[i].predicate) {
            i++
            break
          }
        }
        paths.add(parts.join('.'))
      }
      for (const st of node.steps.slice(1)) kids(st, 'value')
      return
    }
    kids(node)
  }
  walk(ast)
  const unknown = [...used].filter(v => v && v !== '$' && !KNOWN.has(v) && !bound.has(v)).map(v => `$${v}`)
  return { ok: true, unknown, paths: [...paths] }
}

/** The paths an expression reads, as `{{path}}` would name them; none when it does not parse. */
export const expressionPaths = (source: string): string[] => checkExpression(source).paths
