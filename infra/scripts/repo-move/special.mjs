// Files whose paths depend on where they sit in a JSON document: tsconfig, the npm lockfile, package.json and the
// export's repo list. Each is rewritten by key, so a value like "esnext" or a package name is never taken for a path.
import { DIR_RE, P, dirOf, fixRelative, mapPath, norm } from './paths.mjs'

// Calls visit(value, keys) for each string value of a JSON (with comments) text; a returned string replaces it.
export function scanJson(text, visit) {
  const stack = []
  const out = []
  let last = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i)
      if (end < 0) break
      i = end
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2) + 1
    } else if (c === '"') {
      let j = i + 1
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1
      const value = JSON.parse(text.slice(i, j + 1))
      let k = j + 1
      while (/\s/.test(text[k] ?? '')) k++
      const top = stack.at(-1)
      if (top?.type === 'obj' && text[k] === ':') top.key = value
      else {
        const rep = visit(value, stack.map(s => (s.type === 'obj' ? s.key : '[]')))
        if (rep != null && rep !== value) {
          out.push(text.slice(last, i), JSON.stringify(rep))
          last = j + 1
        }
      }
      i = j
    } else if (c === '{') stack.push({ type: 'obj', key: null })
    else if (c === '[') stack.push({ type: 'arr' })
    else if (c === '}' || c === ']') stack.pop()
  }
  out.push(text.slice(last))
  return out.join('')
}

const TS_DIRS = new Set(['baseUrl', 'rootDir', 'outDir', 'declarationDir', 'tsBuildInfoFile'])
const TS_LISTS = new Set(['rootDirs', 'typeRoots'])

// tsconfig: every path is relative to the file, except `paths`, which follow baseUrl when the file sets one.
export function tsconfig(text, f, ctx) {
  let baseUrl = null
  scanJson(text, (v, keys) => {
    if (keys.join('.') === 'compilerOptions.baseUrl') baseUrl = v
  })
  const fix = (v, opts) => {
    const out = fixRelative(v, f.old, f.new, ctx, opts)
    if (out) ctx.log.push({ file: f.old, rule: 'tsconfig', from: v, to: out })
    return out
  }
  const newBaseUrl = baseUrl == null ? null : fix(baseUrl) ?? baseUrl
  const bases = baseUrl == null ? {} : { oldBase: norm(P.join(dirOf(f.old), baseUrl)), newBase: norm(P.join(dirOf(f.new), newBaseUrl)) }
  return scanJson(text, (v, keys) => {
    const [k0, k1, k2] = keys
    if (k0 === 'extends') return v.startsWith('.') ? fix(v) : null
    if (['include', 'exclude', 'files'].includes(k0)) return fix(v)
    if (k0 === 'references' && keys.at(-1) === 'path') return fix(v)
    if (k0 !== 'compilerOptions') return null
    if (keys.length === 2 && TS_DIRS.has(k1)) return k1 === 'baseUrl' ? newBaseUrl : fix(v)
    if (TS_LISTS.has(k1)) return fix(v)
    if (k1 === 'paths' && k2 !== undefined) return fix(v, bases)
    return null
  })
}

const movedRoot = new RegExp(`^(file:)?((?:${DIR_RE})(?:/.*)?)$`)
const mapValue = v => {
  const m = v.match(movedRoot)
  return m ? (m[1] ?? '') + mapPath(m[2]) : v
}

// package-lock.json: workspace entries are keyed by their folder, and link or file: dependencies name it.
export function lockfile(text, f, ctx) {
  const lock = JSON.parse(text)
  if (!lock.packages) return text
  const packages = {}
  for (const [key, entry] of Object.entries(lock.packages)) {
    const next = key.startsWith('node_modules/') ? key : mapValue(key)
    const e = { ...entry }
    if (typeof e.resolved === 'string' && (e.link || e.resolved.startsWith('file:'))) e.resolved = mapValue(e.resolved)
    if (Array.isArray(e.workspaces)) e.workspaces = e.workspaces.map(mapValue)
    for (const deps of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      if (e[deps] && key === '') e[deps] = Object.fromEntries(Object.entries(e[deps]).map(([n, v]) => [n, mapValue(v)]))
    }
    if (next !== key) ctx.log.push({ file: f.old, rule: 'lockfile', from: key, to: next })
    packages[next] = e
  }
  return `${JSON.stringify({ ...lock, packages }, null, 2)}\n`
}

// A service's package.json: its scripts run in its own folder, so ./ and ../ paths are relative to it.
export function packageJson(text, f, ctx) {
  return scanJson(text, (v, keys) => {
    if (keys[0] === 'scripts') {
      return v.replace(/(^|[\s=])((?:\.\.?\/)+[^\s"'&|;)]*)/g, (m, pre, tok) => {
        const out = fixRelative(tok, f.old, f.new, ctx)
        if (!out) return m
        ctx.log.push({ file: f.old, rule: 'pkg-script', from: tok, to: out })
        return pre + out
      })
    }
    if (keys.join('.') === 'repository.directory') {
      const moved = mapPath(v)
      if (moved !== v) ctx.log.push({ file: f.old, rule: 'pkg', from: v, to: moved })
      return moved === v ? null : moved
    }
    if (!/^\.\.?\//.test(v)) return null
    const out = fixRelative(v, f.old, f.new, ctx, { needExisting: true })
    if (out) ctx.log.push({ file: f.old, rule: 'pkg', from: v, to: out })
    return out
  })
}

// The export's repo list: where each repo lives upstream, the root files the workspace repo takes, and the style
// guide every repo gets. Other paths inside a repo (exclude, a repo's managed, retired) are the org's and stay;
// check commands run in the assembled tree, laid out as upstream.
export function reposJson(text, f, ctx, runFix) {
  return scanJson(text, (v, keys) => {
    const leaf = keys.at(-1) === '[]' ? keys.at(-2) : keys.at(-1)
    if (keys[0] !== 'repos' && keys[0] !== 'planned' && keys[0] !== 'managed') return null
    if (keys[0] === 'managed' || leaf === 'path' || leaf === 'include') {
      // Already there in the new layout (the root tsconfig.json, added after the move).
      if (keys[0] !== 'managed' && ctx.newTree.has(v.replace(/\/$/, ''))) return null
      const out = v && mapPath(v.replace(/\/$/, '')) + (v.endsWith('/') ? '/' : '')
      if (out && out !== v) ctx.log.push({ file: f.old, rule: 'repos', from: v, to: out })
      return out
    }
    if (leaf === 'run') return runFix(v)
    return null
  })
}
