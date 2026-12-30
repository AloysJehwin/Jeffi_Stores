// Rewrites the paths one file names, for the layout in layout.mjs. Each pass handles one way of writing a path;
// what a pass cannot settle is logged (ctx.log) for review, never guessed.
import { DIR_RE, FILE_RE, NAMES, P, cdHere, dirOf, esc, fixFromService, fixRelative, fixRoot, isKubectlName, literal, mapPath, norm, probe } from './paths.mjs'
import { ROOT_DIRS, spread } from './layout.mjs'
import { lockfile, packageJson, reposJson, tsconfig } from './special.mjs'
import { ROOT_VARS, protectedToken } from './patches.mjs'

const UPSTREAM = 'AloysJehwin\\/Jeffi_Stores'
export const BOUND = String.raw`(?:^|(?<=[\s'"\`(\[{=:,;>|!*<^])|(?<=:\([a-z,]+\))|(?<=\\[nrt]))`
export const TOKEN = String.raw`(?:\.\/)?(?:(?:${DIR_RE})\/[A-Za-z0-9_.@\-\/*{}\[\]()$+~,]*|(?:${FILE_RE})(?![\w.-]))`
const ROOT_NAMES = ['REPO', 'ROOT', 'REPO_ROOT', 'ROOT_DIR', 'GITHUB_WORKSPACE', 'root', 'repo', 'repoRoot', 'rootDir']
const ANCHOR = ['__dirname', 'import.meta.dirname']

export const isTest = f => /(^|\/)(tests?|integration-tests|__tests__)\//.test(f) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(f)

export function kindOf(file) {
  const base = P.basename(file)
  if (base === 'package-lock.json') return file === 'package-lock.json' ? 'lock' : 'none'
  if (/^[jt]sconfig.*\.json$/.test(base)) return 'tsconfig'
  if (file === 'infra/oss/repos.json') return 'repos'
  if (base === '.gitignore') return file.includes('/') ? 'none' : 'ignore'
  if (base === '.dockerignore' || base.endsWith('.Dockerfile.dockerignore') || base === 'CODEOWNERS') return 'ignore'
  if (/^playwright.*\.config\.ts$/.test(base)) return 'relconfig'
  if (/^vitest.*\.config\.ts$/.test(base) && file.startsWith('infra/') && !file.includes('/', 6)) return 'rootconfig'
  if (base === 'package.json') return file === 'package.json' ? 'text' : 'pkg'
  if (/\.(md|mdx|html?)$/.test(base)) return 'markdown'
  if (/\.([cm]?[jt]sx?)$/.test(base)) return 'code'
  if (/\.(sh|bash)$/.test(base) || /^[^.]+$/.test(base) && file.includes('/bin/')) return 'shell'
  if (/\.py$/.test(base)) return 'python'
  if (/Dockerfile/.test(base)) return 'docker'
  if (/\.(json|jsonc)$/.test(base)) return 'json'
  if (/\.(png|jpe?g|gif|webp|ico|svg|pdf|woff2?|ttf|otf|mp[34]|webm|zip|tgz|gz|wasm|bin|db|sqlite)$/i.test(base)) return 'none'
  return 'text'
}

// Replace each match whose new spelling differs; the change is logged.
function sub(text, re, fn, ctx, file, rule) {
  return text.replace(re, (...args) => {
    const out = fn(...args)
    if (out == null || out === args[0]) return args[0]
    ctx.log.push({ file, rule, from: args[0], to: out })
    return out
  })
}

export const trimToken = t => {
  // A path as a markdown link's text ends at its bracket, [docs/X.md](...); one of a brace glob's choices at its comma
  // or brace, {packages/x,admin-service}/src.
  let s = t.includes('](') ? t.slice(0, t.indexOf('](')) : t
  for (let i = 0, depth = 0; i < s.length; i++) {
    if (s[i] === '{') depth++
    else if (s[i] === '}' && depth) depth--
    else if ((s[i] === ',' || s[i] === '}') && !depth) { s = s.slice(0, i); break }
  }
  for (;;) {
    const last = s.at(-1)
    const count = ch => s.split(ch).length - 1
    if ('.,:;'.includes(last)) s = s.slice(0, -1)
    else if (last === ')' && count('(') < count(')')) s = s.slice(0, -1)
    else if (last === '}' && count('{') < count('}')) s = s.slice(0, -1)
    else if (last === ']' && count('[') < count(']')) s = s.slice(0, -1)
    else return s
  }
}

// In code a slash before a parenthesis ends a regex (/its database/), not a folder; a folder in brackets, (oss/), is one.
export function inRegex(kind, text, at, raw, tok) {
  if (!/^(code|rootconfig|relconfig)$/.test(kind) || !/\/[()]/.test(raw)) return false
  return !(text[at - 1] === '(' && raw.slice(tok.length).startsWith(')'))
}

// Paths from the root. With `strict`, a path below a moved name must exist or sit in a folder that does (a test's
// made-up file with an extension counts): a web route or a name in prose is never taken for a folder. Everywhere, an
// unanchored `deploy/coredns` that names nothing, or `deploy/$d`, is a kubectl resource or prose, not a path.
export function rootPass(text, f, ctx, { vars = [], strict = false } = {}) {
  const names = [...ROOT_NAMES, ...vars].join('|')
  const anchors = String.raw`\$\{?(?:${names})\}?"?\/|\$\{(?:${names}|process\.cwd\(\))\}\/|(?<![\w.$-])\/app\/`
  const re = new RegExp(`(${BOUND}|${anchors})(${TOKEN})`, 'gm')
  return text.replace(re, (m, pre, raw, offset) => {
    if (/\]\($|(?:href|src)="$/.test(text.slice(Math.max(0, offset - 6), offset))) return m
    const tok = trimToken(raw)
    const lead = tok.startsWith('./') ? './' : ''
    const body = tok.slice(lead.length)
    if (!pre && !lead && isKubectlName(text, offset)) {
      ctx.log.push({ file: f.old, rule: 'not-a-path', from: body })
      return m
    }
    if (!body || protectedToken(f.old, body) || /\/[()]/.test(body)) return m
    if (inRegex(kindOf(f.new), text, offset + pre.length, raw, tok)) return m
    const look = literal(body).replace(/\/$/, '')
    // After `cd <folder> &&` on the line, a path that folder has is its own (cd messaging-service && … scripts/x).
    const cd = !pre && cdHere(text, offset)
    if (cd && ctx.oldTree.has(P.join(cd, look.split('/')[0]))) {
      ctx.log.push({ file: f.old, rule: 'after-cd', from: body })
      return m
    }
    // A regex in a shell or YAML string escapes the extension's dot: docs/CODE_STYLE\.md$.
    const ext = tok === raw && /^\\\.([A-Za-z0-9]+)\b/.exec(text.slice(offset + m.length, offset + m.length + 12))?.[1]
    if (ext && probe(ctx.oldTree, `${look}.${ext}`)) {
      const out = fixRoot(`${body}.${ext}`, f.old, ctx, { anchored: Boolean(pre) })
      if (!out?.endsWith(`.${ext}`)) return m
      ctx.log.push({ file: f.old, rule: 'root', from: body, to: out })
      return pre + lead + out.slice(0, -ext.length - 1)
    }
    if (!pre && !lead && look === body && /^[^/]+\/[^/.]+$/.test(body) && !probe(ctx.oldTree, body)) {
      ctx.log.push({ file: f.old, rule: 'not-a-path', from: body })
      return m
    }
    if (strict && look.includes('/') && !probe(ctx.oldTree, look)) {
      const dir = P.dirname(look)
      const fixture = isTest(f.old) && kindOf(f.new) === 'code' && /\.\w+$/.test(P.basename(look))
      if (!(dir.includes('/') && ctx.oldTree.has(dir)) && !fixture) {
        ctx.log.push({ file: f.old, rule: 'skipped', from: body })
        return m
      }
    }
    const out = fixRoot(body, f.old, ctx, { anchored: Boolean(pre) })
    if (!out) return m
    ctx.log.push({ file: f.old, rule: 'root', from: body, to: out })
    return pre + lead + out + raw.slice(tok.length)
  })
}

/** A path or a name as a regex writes it. */
const escaped = s => s.replace(/[\\./]/g, '\\$&')

// Regex literals in code: /^packages\/store-core\// and the like.
function regexPass(text, f, ctx) {
  const re = new RegExp(String.raw`(?<=[\^(|]|\(\?:|(?<![\\\w])\/)((?:${DIR_RE})\\\/(?:[A-Za-z0-9_\-]+(?:\\\.[A-Za-z0-9_\-]+)*\\\/)*)`, 'g')
  return sub(text, re, m => {
    const plain = m.replace(/\\\//g, '/').replace(/\\\./g, '.')
    if (protectedToken(f.old, plain)) return null
    const out = fixRoot(plain, f.old, ctx, { anchored: true })
    return out && escaped(out)
  }, ctx, f.old, 'regex')
}

// import/require/mock specifiers and new URL(…, import.meta.url): relative to the file, always.
function importPass(text, f, ctx) {
  const re = /(\bfrom\s*|\bimport\s*\(?\s*|\brequire(?:\.resolve)?\s*\(\s*|\bvi\.(?:mock|doMock|importActual|unmock)\s*\(\s*|\bimport\s+)(['"])(\.{1,2}(?:\/[^'"]*)?)\2/g
  text = sub(text, re, (m, head, q, spec) => {
    const target = norm(P.join(dirOf(f.old), spec))
    if (target && !target.startsWith('..') && !probe(ctx.oldTree, target)) {
      ctx.log.push({ file: f.old, rule: 'unverified', from: spec }); return null }
    const out = fixRelative(spec, f.old, f.new, ctx)
    return out && `${head}${q}${out.startsWith('.') ? out : `./${out}`}${q}`
  }, ctx, f.old, 'import')
  const url = /(new URL\(\s*)(['"`])([^'"`$]*)\2(\s*,\s*import\.meta\.url)/g
  return sub(text, url, (m, head, q, spec, tail) => {
    const out = fixRelative(spec || '.', f.old, f.new, ctx)
    return out && `${head}${q}${out}${q}${tail}`
  }, ctx, f.old, 'url')
}

// The file's own folder spelled out in place: path.dirname(fileURLToPath(import.meta.url)), or of its URL's pathname.
const HERE_SRC = String.raw`(?:path\.)?dirname\(\s*(?:fileURLToPath\(\s*import\.meta\.url\s*\)|__filename|new URL\(\s*import\.meta\.url\s*\)\.pathname)\s*\)`
const HERE_EXPR = new RegExp(`^${HERE_SRC}$`)

// Names that hold the file's folder, and names that hold the repo root (a resolve from the file's folder that
// lands on it), as declared in the file.
function anchorsOf(text, f) {
  const here = new Set(ANCHOR)
  const roots = new Set()
  const dirDecl = new RegExp(String.raw`(?:const|let|var)\s+(\w+)\s*=\s*(?:${HERE_SRC}|fileURLToPath\(\s*new URL\(\s*['"]\.\/?['"]\s*,\s*import\.meta\.url\s*\)\s*\)|import\.meta\.dirname)`, 'g')
  for (const m of text.matchAll(dirDecl)) here.add(m[1])
  const anchor = [...[...here].map(escaped), HERE_SRC].join('|')
  const up = new RegExp(String.raw`(?:const|let|var)\s+(\w+)\s*=\s*(?:path\.)?(?:resolve|join)\(\s*(?:${anchor})((?:\s*,\s*(['"])(?:\.\.\/?)+\3)+)\s*\)`, 'g')
  for (const m of text.matchAll(up)) {
    const rel = [...m[2].matchAll(/(['"])((?:\.\.\/?)+)\1/g)].map(x => x[2]).join('/')
    if (norm(P.join(dirOf(f.old), rel)) === '') roots.add(m[1])
  }
  const url = /(?:const|let|var)\s+(\w+)\s*=\s*fileURLToPath\(\s*new URL\(\s*(['"])((?:\.\.\/?)+)\2\s*,\s*import\.meta\.url\s*\)\s*\)/g
  for (const m of text.matchAll(url)) if (norm(P.join(dirOf(f.old), m[3])) === '') roots.add(m[1])
  for (const m of text.matchAll(/(?:const|let|var)\s+(\w+)\s*=\s*(?:process\.cwd\(\)|repoRoot\(\))/g)) roots.add(m[1])
  return { here, roots }
}

// Arguments of a call starting at `i` (after the open paren), split at top-level commas.
function splitArgs(text, i) {
  const args = []
  let depth = 0
  let quote = null
  let s = i
  for (let j = i; j < text.length && j < i + 2000; j++) {
    const c = text[j]
    if (quote) {
      if (c === '\\') j++
      else if (c === quote) quote = null
      continue
    }
    if (c === '"' || c === "'" || c === '`') quote = c
    else if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) {
      if (depth === 0) {
        args.push({ text: text.slice(s, j), start: s, end: j })
        return args
      }
      depth--
    } else if (c === ',' && depth === 0) {
      args.push({ text: text.slice(s, j), start: s, end: j })
      s = j + 1
    }
  }
  return null
}


// path.join(<base>, 'a', 'b') and friends: a root base takes root paths, the file's folder takes relative ones,
// and a call that starts with a plain string is read from the root. Only the run of plain strings is rewritten.
function joinPass(text, f, ctx, { here, roots }) {
  const head = /(?:\bpath\.(?:posix\.)?(?:join|resolve)|(?<![\w.])(?:join|resolve)|\brepoPath)\(/g
  let out = ''
  let last = 0
  for (const m of text.matchAll(head)) {
    const args = splitArgs(text, m.index + m[0].length)
    if (!args) continue
    const base = args[0]?.text.trim()
    let from = 0
    let mode = null
    if (m[0].startsWith('repoPath')) mode = 'root'
    else if (ROOT_NAMES.includes(base) || roots.has(base) || /^(?:process\.cwd|repoRoot)\(\)$/.test(base)) [mode, from] = ['root', 1]
    else if (here.has(base) || HERE_EXPR.test(base)) [mode, from] = ['rel', 1]
    else if (/^(['"])[^'"]*\1$/.test(base) && /^path\.join|^join/.test(m[0])) mode = 'root'
    if (!mode) continue
    const run = []
    for (let i = from; i < args.length && /^\s*(['"])[^'"$`]*\1\s*$/.test(args[i].text); i++) run.push(args[i])
    if (!run.length || run[0].start < last) continue
    const q = run[0].text.trim()[0]
    const vals = run.map(a => a.text.trim().slice(1, -1))
    const joined = vals.join('/')
    let moved = null
    if (mode === 'root') {
      const ups = vals.findIndex(v => v !== '..')
      const rest = vals.slice(Math.max(ups, 0)).join('/')
      if (ups < 0 || !NAMES.includes(rest.split('/')[0]) || protectedToken(f.old, rest, { rooted: from === 1 })) continue
      moved = [...vals.slice(0, ups), mapPath(norm(rest))].join('/')
      if (ups > 0) ctx.log.push({ file: f.old, rule: 'join-cwd-up', from: joined, to: moved })
    } else {
      const fixed = fixRelative(joined, f.old, f.new, ctx)
      moved = fixed && (run.length > 1 ? fixed.replace(/^\.\//, '') : fixed)
    }
    if (!moved || moved === joined) continue
    const parts = run.length === 1 ? [moved] : moved.split('/').filter(Boolean)
    const lead = run[0].text.slice(0, run[0].text.length - run[0].text.trimStart().length)
    ctx.log.push({ file: f.old, rule: mode === 'root' ? 'join-root' : 'join-rel', from: joined, to: moved })
    out += text.slice(last, run[0].start) + lead + parts.map(s => `${q}${s}${q}`).join(', ')
    last = run.at(-1).end
  }
  return out + text.slice(last)
}

// Quoted ./ and ../ paths that are not imports: relative to the file when the target exists.
function relPass(text, f, ctx) {
  const re = /(['"`])(\.{1,2}\/(?:\.\.\/)*[\w@.][^'"`$\s]*)\1/g
  return sub(text, re, (m, q, spec) => {
    const out = fixRelative(spec, f.old, f.new, ctx, { needExisting: true })
    return out && `${q}${out}${q}`
  }, ctx, f.old, 'relative')
}

// ../ paths read from a service's own folder, wherever they stand (fixFromService).
export const SERVICE_SRC = String.raw`(?<=[\s'"\`=(\[,:])((?:\.\.\/){1,2})((?:${DIR_RE})\/[^\s'"\`)\]},;|&]*)`
function servicePass(text, f, ctx, opts) {
  return sub(text, new RegExp(SERVICE_SRC, 'g'), (m, ups, raw) => {
    const tok = trimToken(raw)
    if (protectedToken(f.old, tok)) return null
    const out = fixFromService(ups + tok, f.old, ctx, opts)
    return out && out + raw.slice(tok.length)
  }, ctx, f.old, 'from-service')
}

// Shell: $(dirname "$0")/x and names set from it. A name set to the root takes root paths.
function shellPass(text, f, ctx) {
  const self = String.raw`\$\(dirname "?\$\{?(?:0|BASH_SOURCE(?:\[0\])?)\}?"?\)`
  const assign = new RegExp(String.raw`^\s*(?:local\s+|readonly\s+|export\s+)?(\w+)="?\$\((?:cd\s+"?${self}(\/[^"\s)]*)?"?\s*&&\s*pwd(?:\s+-P)?|${self})\)`, 'gm')
  const roots = []
  const named = []
  for (const m of text.matchAll(assign)) {
    const oldDir = norm(P.join(dirOf(f.old), m[2] ? m[2].slice(1) : '.'))
    if (oldDir === '') roots.push(m[1])
    else named.push({ name: m[1], oldDir, newDir: mapPath(oldDir) })
  }
  text = sub(text, new RegExp(`(${self})\\/([^\\s"'\`)|;&]+)`, 'g'), (m, h, rel) => {
    const out = fixRelative(rel, f.old, f.new, ctx)
    return out && `${h}/${out.replace(/^\.\//, '')}`
  }, ctx, f.old, 'shell')
  for (const { name, oldDir, newDir } of named) {
    const use = new RegExp(String.raw`(\$\{?${name}\}?"?\/)([^\s"'\`)|;&]+)`, 'g')
    text = sub(text, use, (u, h, rel) => {
      const target = norm(P.join(oldDir, literal(rel)))
      if (target.startsWith('..') || !NAMES.includes(target.split('/')[0]) && mapPath(target) === target) return null
      const out = fixRelative(rel, `${oldDir}/-`, `${newDir}/-`, ctx)
      return out ? `${h}${out.replace(/^\.\//, '')}` : null
    }, ctx, f.old, 'shell-var')
  }
  return { text, roots }
}

// Markdown and HTML links: relative to the file, or to the root when they start with /.
function linkPass(text, f, ctx) {
  const fix = target => {
    if (/^[a-z][a-z0-9+.-]*:|^#|^\/\//i.test(target)) return null
    const [, p, hash = ''] = target.match(/^([^#?]*)(.*)$/)
    if (!p) return null
    if (p.startsWith('/')) {
      const out = fixRoot(p.slice(1), f.old, ctx, { anchored: true })
      return out && `/${out}${hash}`
    }
    const out = fixRelative(p, f.old, f.new, ctx, { needExisting: true })
    return out && out + hash
  }
  text = sub(text, /(\]\()([^)\s]+)(\))/g, (m, a, t, b) => { const o = fix(t); return o && a + o + b }, ctx, f.old, 'link')
  return sub(text, /(\b(?:href|src)=")([^"]+)(")/g, (m, a, t, b) => { const o = fix(t); return o && a + o + b }, ctx, f.old, 'link')
}

// Links to this repository on GitHub.
function urlPass(text, f, ctx) {
  const re = new RegExp(String.raw`((?:github\.com\/${UPSTREAM}\/(?:blob|tree|edit|raw)|raw\.githubusercontent\.com\/${UPSTREAM})\/[^/\s)'"\`]+\/)([^\s)'"\`#?]+)`, 'g')
  return sub(text, re, (m, h, p) => {
    if (!NAMES.includes(p.split('/')[0])) return null
    return h + mapPath(p.replace(/\/$/, '')) + (p.endsWith('/') ? '/' : '')
  }, ctx, f.old, 'github-url')
}

// .gitignore, .dockerignore, CODEOWNERS: one pattern per line, from the root. A whole folder that splits gets a line
// for every part (with the same owners).
function ignorePass(text, f, ctx) {
  return sub(text, /^(\s*!?\/?)([^\s#][^\s]*)(.*)$/gm, (m, pre, pat, rest) => {
    const lit = literal(pat)
    const head = lit.replace(/\/$/, '')
    if (!NAMES.includes(head.split('/')[0]) || !pat.includes('/') && !pre.includes('/') && !NAMES.includes(pat)) return null
    const parts = pat === lit && ROOT_DIRS.includes(head) ? spread(head) : []
    const tail = (lit.endsWith('/') ? '/' : '') + pat.slice(lit.length) + rest
    return (parts.length > 1 ? parts : [mapPath(head)]).map(d => pre + d + tail).join('\n')
  }, ctx, f.old, 'ignore')
}

// Dockerfile COPY/ADD arguments are bare folder names as often as paths.
function dockerPass(text, f, ctx) {
  return sub(text, /^(\s*(?:COPY|ADD)\s+)(.+)$/gm, (m, head, rest) => {
    let changed = false
    const parts = rest.split(/(\s+)/).map(p => {
      const mm = p.match(/^(\.\/|\/app\/)?([^\s]+)$/)
      if (!p.trim() || p.startsWith('--') || !mm || !NAMES.includes(mm[2].split('/')[0])) return p
      const moved = mapPath(mm[2].replace(/\/$/, '')) + (mm[2].endsWith('/') ? '/' : '')
      if (moved === mm[2]) return p
      changed = true
      return (mm[1] ?? '') + moved
    })
    return changed ? head + parts.join('') : null
  }, ctx, f.old, 'docker')
}

// Moved folders named alone where a path is meant: npm's --prefix, a pathspec's magic (':(exclude)docs'), the
// pathspecs after a git command's --, and Python's ROOT / "packages" / ….
const BARE_RE = ROOT_DIRS.map(esc).join('|')
export const BARE = {
  prefix: new RegExp(String.raw`(--prefix(?:[ =]|['"],\s*['"]))(${BARE_RE})(?=[\s'"\`;)&|,}]|$)`, 'gm'),
  magic: new RegExp(String.raw`(:\([a-z,]+\)|:[!^])(${BARE_RE})(?=[\s'"\`)]|$)`, 'gm'),
  gitList: /(\bgit\b[^\n|;&]*?\s--[ \t]+)([^\n|;&)"`]*)/g,
  pyJoin: new RegExp(String.raw`\b(${ROOT_NAMES.join('|')})((?:[ \t]*\/[ \t]*(['"])[^'"\n]*\3)+)`, 'g'),
}
const cdBefore = (all, offset) => /\bcd\s/.test(all.slice(all.lastIndexOf('\n', offset) + 1, offset))
const pyParts = chain => [...chain.matchAll(/([ \t]*\/[ \t]*)(['"])([^'"\n]*)\2/g)]

function barePass(text, f, ctx, { lists = false } = {}) {
  text = sub(text, BARE.prefix, (m, head, name) => head + mapPath(name), ctx, f.old, 'bare-prefix')
  text = sub(text, BARE.magic, (m, head, name) => head + mapPath(name), ctx, f.old, 'bare-pathspec')
  if (!lists) return text
  return sub(text, BARE.gitList, (m, head, list, offset, all) => {
    const words = list.trim().split(/\s+/)
    if (cdBefore(all, offset) || !words.some(w => ROOT_DIRS.includes(w))) return null
    const made = new Set()
    const out = words.flatMap(w => (ROOT_DIRS.includes(w) ? spread(w).map(d => (made.add(d), d)) : [w]))
    const kept = [...new Set(out)].filter(w => !made.has(w) || !out.some(o => w.startsWith(`${o}/`)))
    // No list at all would mean the whole tree.
    if (!kept.length) return null
    return head + list.match(/^\s*/)[0] + kept.join(' ') + list.match(/\s*$/)[0]
  }, ctx, f.old, 'bare-list')
}

function pyJoinPass(text, f, ctx) {
  return sub(text, BARE.pyJoin, (m, base, chain) => {
    const parts = pyParts(chain)
    const joined = parts.map(p => p[3]).join('/')
    if (!ROOT_DIRS.includes(parts[0][3]) || protectedToken(f.old, joined) || !probe(ctx.oldTree, joined)) return null
    const [, sep, q] = parts[0]
    return base + mapPath(joined).split('/').map(s => `${sep}${q}${s}${q}`).join('')
  }, ctx, f.old, 'py-join')
}

// What barePass and pyJoinPass would still change: for the check.
export function bareHits(text, kind) {
  const hits = []
  for (const re of [BARE.prefix, BARE.magic]) for (const m of text.matchAll(re)) hits.push({ index: m.index + m[1].length, token: m[2] })
  if (kind === 'shell' || kind === 'text') {
    for (const m of text.matchAll(BARE.gitList)) {
      const w = m[2].trim().split(/\s+/).find(x => ROOT_DIRS.includes(x))
      if (w && !cdBefore(text, m.index)) hits.push({ index: m.index, token: w })
    }
  }
  if (kind === 'python') {
    for (const m of text.matchAll(BARE.pyJoin)) {
      const parts = pyParts(m[2])
      if (ROOT_DIRS.includes(parts[0][3])) hits.push({ index: m.index, token: parts.map(p => p[3]).join('/') })
    }
  }
  return hits
}

// Tools that find their config at the root by themselves now need infra/'s, unless the line moved into a folder.
const TOOLS = [
  [/\b((?:npx\s+|node_modules\/\.bin\/)?tsc\s+--noEmit)(?![^\n"'`]*(?:\s-p\s|--project\b))/g, ' -p infra/tsconfig.json'],
  [/\b((?:npx\s+)?vitest(?:\s+run)?)(?=\s+--(?:project|merge-reports)\b)(?![^\n"'`]*(?:--config\b|\s-c\s))/g, ' --config infra/vitest.config.ts'],
]
export function toolsPass(text, f, ctx) {
  for (const [re, add] of TOOLS) {
    text = sub(text, re, (m, cmd, offset, all) => {
      if (/\bcd\s/.test(all.slice(all.lastIndexOf('\n', offset) + 1, offset))) return null
      return cmd + add
    }, ctx, f.old, 'tool-config')
  }
  return text
}

// Unquoted ./ and ../ paths in prose, as in a comment: relative to the file when the target exists.
function bareRelPass(text, f, ctx) {
  return sub(text, /(^|[\s(])(\.{1,2}\/[^\s)'"`,;]+)/g, (m, pre, spec) => {
    const tok = trimToken(spec)
    const out = fixRelative(tok, f.old, f.new, ctx, { needExisting: true })
    return out && pre + out + spec.slice(tok.length)
  }, ctx, f.old, 'relative')
}

// Comment lines of a config whose other lines follow their own rules: prose, read from the root.
const COMMENTS = { hash: /^[ \t]*#.*$/gm, slash: /^[ \t]*(?:\/\/|\/\*|\*).*$/gm }
function commentPass(text, f, ctx, style) {
  return text.replace(COMMENTS[style], line => bareRelPass(rootPass(line, f, ctx, { strict: true }), f, ctx))
}

export function rewriteText(f, text, ctx) {
  const kind = kindOf(f.new)
  const t0 = text
  const code = () => {
    const a = anchorsOf(text, f)
    text = joinPass(importPass(text, f, ctx), f, ctx, a)
    return a
  }
  switch (kind) {
    case 'lock': text = lockfile(text, f, ctx); break
    case 'tsconfig': text = commentPass(tsconfig(text, f, ctx), f, ctx, 'slash'); break
    case 'repos': text = reposJson(text, f, ctx, v => barePass(toolsPass(servicePass(rootPass(v, f, ctx), f, ctx, { base: '' }), f, ctx), f, ctx)); break
    case 'pkg': text = packageJson(text, f, ctx); break
    case 'ignore': text = commentPass(ignorePass(text, f, ctx), f, ctx, 'hash'); break
    case 'relconfig': code(); text = commentPass(servicePass(relPass(text, f, ctx), f, ctx), f, ctx, 'slash'); break
    case 'rootconfig': {
      const a = code()
      text = rootPass(regexPass(servicePass(text, f, ctx), f, ctx), f, ctx, { vars: [...a.roots] })
      break
    }
    case 'code': {
      const a = code()
      text = rootPass(regexPass(servicePass(relPass(text, f, ctx), f, ctx), f, ctx), f, ctx, { vars: [...a.roots], strict: true })
      text = barePass(urlPass(text, f, ctx), f, ctx)
      break
    }
    case 'shell': {
      const r = shellPass(text, f, ctx)
      text = toolsPass(urlPass(rootPass(servicePass(r.text, f, ctx), f, ctx, { vars: [...r.roots, ...(ROOT_VARS[f.old] ?? [])] }), f, ctx), f, ctx)
      text = barePass(text, f, ctx, { lists: true })
      break
    }
    case 'python': text = urlPass(rootPass(pyJoinPass(text, f, ctx), f, ctx, { strict: true }), f, ctx); break
    case 'docker': text = commentPass(rootPass(dockerPass(text, f, ctx), f, ctx), f, ctx, 'hash'); break
    case 'markdown': text = barePass(urlPass(rootPass(linkPass(text, f, ctx), f, ctx, { strict: true }), f, ctx), f, ctx); break
    case 'json': text = urlPass(rootPass(servicePass(text, f, ctx), f, ctx, { strict: true }), f, ctx); break
    case 'text': text = barePass(toolsPass(urlPass(rootPass(servicePass(text, f, ctx), f, ctx), f, ctx), f, ctx), f, ctx, { lists: true }); break
    default: break
  }
  return { text, changed: text !== t0, kind }
}
