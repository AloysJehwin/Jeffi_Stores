#!/usr/bin/env node
// Every SQL statement the code sends must be one Postgres accepts. Each is parsed (PREPARE), an upsert also planned
// (EXPLAIN), never run: a mocked query notices neither a column that doesn't exist, nor a parameter used as two types, nor
// an ON CONFLICT that no unique index matches.
//
//   DATABASE_URL=postgresql://localhost:5432/jeffi_test node infra/scripts/check-sql.mjs [--list]
//
// The database needs the current schema (infra/scripts/setup-test-db.sh). Of a statement put together at run time only the known
// parts are looked at: parameters used as two types, columns written that don't exist, an ON CONFLICT without its index, a
// filter glued to the word before it.
// --list names those statements.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import pg from 'pg'

// Functions whose first argument is SQL.
const SENDERS = new Set(['query', 'queryOne', 'queryMany', 'queryCount', 'q', 'one', 'run', 'rows', 'sql'])
const SQL = /^\s*(?:--[^\n]*\n\s*)*(?:INSERT\s+INTO|UPDATE\s+[\w."]+|SELECT\b|DELETE\s+FROM|WITH\s+(?:RECURSIVE\s+)?\w+)/i

// file: why Postgres can't know it here
const KNOWN = {
  'controller-service/src/lib/infrastructure/db-logins.ts': 'db_login_sessions() comes with the roles (infra/deploy/k8s/db/app-roles.sql)',
  'messaging-service/src/templates.ts': 'message_templates exists only in databases older than templates v2',
}

const root = process.cwd()
const files = execFileSync('git', ['ls-files', ':(glob)*-service/src/**/*.ts', ':(glob)*-service/src/**/*.tsx', ':(glob)infra/shared/*/src/**/*.ts', ':(glob)infra/shared/*/src/**/*.tsx'], { maxBuffer: 1e8 })
  .toString()
  .split('\n')
  .filter(f => f && !KNOWN[f] && existsSync(f))

const sources = new Map()
const load = f => {
  if (!sources.has(f)) sources.set(f, ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS))
  return sources.get(f)
}

// Per file: its constants (a name declared twice, reassignable or a parameter counts as unknown) and what it imports.
const scopes = new Map()
function scope(f) {
  if (scopes.has(f)) return scopes.get(f)
  const own = new Map()
  const imported = new Map()
  scopes.set(f, { own, imported })
  const visit = n => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) own.set(n.name.text, own.has(n.name.text) || !(n.parent.flags & ts.NodeFlags.Const) ? null : (n.initializer ?? null))
    if (ts.isParameter(n) && ts.isIdentifier(n.name)) own.set(n.name.text, null)
    if (ts.isFunctionDeclaration(n) && n.name) own.set(n.name.text, own.has(n.name.text) ? null : n)
    if (ts.isImportDeclaration(n) && n.importClause?.namedBindings && ts.isNamedImports(n.importClause.namedBindings))
      for (const e of n.importClause.namedBindings.elements) imported.set(e.name.text, [n.moduleSpecifier.text, (e.propertyName ?? e.name).text])
    ts.forEachChild(n, visit)
  }
  visit(load(f))
  return scopes.get(f)
}

function fileOf(from, spec) {
  const at = spec.startsWith('@/')
    ? [`infra/shared/store-core/src/${spec.slice(2)}`, `${from.split('/')[0]}/src/${spec.slice(2)}`]
    : spec.startsWith('@controller/')
      ? [`controller-service/src/${spec.slice(12)}`]
      : spec.startsWith('@jeffi/')
        ? [`infra/shared/${spec.slice(7)}`, `infra/shared/${spec.slice(7)}/src/index`]
        : spec.startsWith('.')
          ? [path.posix.join(path.posix.dirname(from), spec.replace(/\.js$/, ''))]
          : []
  for (const b of at) for (const e of ['.ts', '.tsx', '/index.ts', '']) if (existsSync(b + e) && statSync(b + e).isFile()) return b + e
  return null
}

function find(f, name, depth = 0) {
  if (depth > 8) return null
  const { own, imported } = scope(f)
  if (own.has(name)) return own.get(name) ? [f, own.get(name)] : null
  if (imported.has(name)) {
    const g = fileOf(f, imported.get(name)[0])
    return g ? find(g, imported.get(name)[1], depth + 1) : null
  }
  for (const st of load(f).statements)
    if (depth && ts.isExportDeclaration(st) && st.moduleSpecifier) {
      const g = fileOf(f, st.moduleSpecifier.text)
      const r = g && find(g, name, depth + 1)
      if (r) return r
    }
  return null
}

const bare = n => (n && (ts.isAsExpression(n) || ts.isParenthesizedExpression(n) || ts.isSatisfiesExpression(n) || ts.isNonNullExpression(n)) ? bare(n.expression) : n)
const NUMBERED = /^\[\.\.\.Array\((\d+)\)\]\.map\(\(_, i\) => `\$\$\{i \+ 1\}`\)\.join\('(.*)'\)$/
const returned = fn => (ts.isArrowFunction(fn) && !ts.isBlock(fn.body) ? fn.body : fn.body?.statements?.length === 1 && ts.isReturnStatement(fn.body.statements[0]) ? fn.body.statements[0].expression : null)

// The text an expression always gives, or null. `side` picks the branch of a condition only known at run time, `fill`
// stands for a part of a template that isn't known.
function text(f, node, how, env = null, depth = 0) {
  const n = bare(node)
  if (!n || depth > 16) return null
  if (ts.isStringLiteralLike(n) || ts.isNumericLiteral(n)) return n.text
  if (ts.isTemplateExpression(n)) {
    let out = n.head.text
    for (const part of n.templateSpans) {
      const v = text(f, part.expression, how, env, depth + 1) ?? how.fill
      if (v == null) return null
      out += v + part.literal.text
    }
    return out
  }
  if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const a = text(f, n.left, how, env, depth + 1)
    const b = text(f, n.right, how, env, depth + 1)
    return a == null || b == null ? null : a + b
  }
  if (ts.isConditionalExpression(n)) {
    const known = ts.isIdentifier(n.condition) && env?.has(n.condition.text)
    return text(f, (known ? env.get(n.condition.text) : how.side) ? n.whenTrue : n.whenFalse, how, env, depth + 1)
  }
  if (ts.isIdentifier(n)) {
    if (env?.has(n.text)) return env.get(n.text) ?? null
    const r = find(f, n.text)
    return r ? text(r[0], r[1], how, null, depth + 1) : null
  }
  const numbered = NUMBERED.exec(n.getText())
  if (numbered) return Array.from({ length: Number(numbered[1]) }, (_, i) => `$${i + 1}`).join(numbered[2])
  if (!ts.isCallExpression(n)) return null
  if (ts.isIdentifier(n.expression)) {
    const r = find(f, n.expression.text)
    const fn = r && bare(r[1])
    const body = fn && (ts.isArrowFunction(fn) || ts.isFunctionDeclaration(fn)) && returned(fn)
    if (!body) return null
    const args = n.arguments.map(a => text(f, a, how, env, depth + 1))
    if (args.some(a => a == null)) return null
    return text(r[0], body, how, new Map(fn.parameters.map((p, i) => [p.name.getText(), args[i] ?? (p.initializer ? text(r[0], p.initializer, how, null, depth + 1) : '')])), depth + 1)
  }
  if (ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'join') {
    const list = bare(n.expression.expression)
    const r = ts.isIdentifier(list) ? find(f, list.text) : [f, list]
    const items = r && bare(r[1])
    if (!items || !ts.isArrayLiteralExpression(items)) return null
    // A list that is added to later isn't known.
    if (ts.isIdentifier(list) && load(r[0]).text.includes(`${list.text}.push(`)) return null
    const parts = items.elements.map(e => text(r[0], e, how, env, depth + 1))
    return parts.some(p => p == null) ? null : parts.join(text(f, n.arguments[0], how, env, depth + 1) ?? ',')
  }
  return null
}

const starts = n => {
  const b = bare(n)
  return ts.isTemplateExpression(b) ? b.head.text : ts.isStringLiteralLike(b) ? b.text : ''
}

const both = (f, n, fill) => new Set([true, false].map(side => text(f, n, { side, fill })))
// A filter's `WHERE …` (buildWhere) glued to the word before it: `FROM brands b${w.where}`. No list with a filter opens then.
const glued = n => {
  if (!ts.isTemplateExpression(n)) return null
  const before = [n.head.text, ...n.templateSpans.map(p => p.literal.text)]
  const at = n.templateSpans.findIndex((p, i) => /\w$/.test(before[i]) && ts.isPropertyAccessExpression(p.expression) && p.expression.name.text === 'where')
  return at < 0 ? null : `a space is missing before \${${n.templateSpans[at].expression.getText()}}`
}
async function refusal(db, s) {
  const refused = await db.query(`PREPARE checked AS ${s.replace(/;\s*$/, '')}`).then(() => null, e => e)
  if (refused) return refused
  let unplanned = null
  if (/\bON\s+CONFLICT\b/i.test(s)) {
    const { rows } = await db.query(`SELECT cardinality(parameter_types) AS n FROM pg_prepared_statements WHERE name = 'checked'`)
    const args = rows[0].n ? `(${Array(rows[0].n).fill('NULL').join(', ')})` : ''
    unplanned = await db.query(`EXPLAIN EXECUTE checked${args}`).then(() => null, e => e)
  }
  await db.query('DEALLOCATE checked')
  return unplanned
}

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? 'postgresql://localhost:5432/jeffi_test')
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('check-sql only runs against a database on this computer')
  const db = new pg.Client({ connectionString: url.href })
  await db.connect()
  // Planned without its values, so nothing in a statement is worked out.
  await db.query('SET plan_cache_mode = force_generic_plan')
  const bad = []
  const open = []
  let fine = 0
  for (const f of files) {
    const src = load(f)
    const visit = async n => {
      if (ts.isCallExpression(n) && n.arguments.length) {
        const callee = ts.isIdentifier(n.expression) ? n.expression.text : ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : ''
        if (SENDERS.has(callee)) {
          const at = `${f}:${src.getLineAndCharacterOfPosition(n.arguments[0].getStart()).line + 1}`
          const said = both(f, n.arguments[0], null)
          for (const s of said) {
            if (s == null || !SQL.test(s)) continue
            const e = await refusal(db, s)
            if (e) bad.push(`${at}  ${e.message}`)
            else fine++
          }
          if (said.has(null) && SQL.test(starts(n.arguments[0]))) {
            open.push(at)
            const slip = glued(n.arguments[0])
            if (slip) bad.push(`${at}  ${slip}`)
            const tries = []
            for (const fill of ['NULL', '', 'TRUE']) for (const s of both(f, n.arguments[0], fill)) if (s != null) tries.push(await refusal(db, s))
            const sure = tries.filter(e => e && (e.code === '42P08' || e.code === '42P10' || (e.code === '42703' && /of relation/.test(e.message))))
            if (sure.length && !tries.includes(null)) bad.push(`${at}  ${sure[0].message}`)
          }
        }
      }
      const inner = []
      ts.forEachChild(n, c => void inner.push(c))
      for (const c of inner) await visit(c)
    }
    await visit(src)
  }
  await db.end()
  if (process.argv.includes('--list')) console.log(open.join('\n'))
  console.log(`check-sql: ${fine} statements accepted, ${open.length} put together at run time (known parts only), ${bad.length} refused`)
  if (!bad.length) return
  console.error(bad.map(b => `  ${b}`).join('\n'))
  console.error('A parameter used twice needs its type: `status = $2, … CASE WHEN $2::varchar = …`.')
  process.exitCode = 1
}

await main()
