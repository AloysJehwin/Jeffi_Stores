#!/usr/bin/env node
// Component anchors for the admin and controller top-bar searches: every titled card or section and every labelled
// field that a MARKERS component renders, with its page route, the tab ids around it and its i18n label key. It walks
// each page's JSX (TypeScript AST) into the components the page renders, so a new FormField or Card is searchable and
// gets its own #c= link with no registration. lib/admin/search/components.ts turns the index into search entries.
// Where no kit component reaches, mark the element by hand: data-anchor="section" (or "field") with
// data-anchor-label={t('key')} (and data-anchor-hint for extra search words).
//   node infra/scripts/component-anchors.mjs          regenerate the indexes
//   node infra/scripts/component-anchors.mjs --check  exit 1 when a committed index is stale
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const CORE = 'infra/shared/store-core/src'
const KIT = `${CORE}/components/admin/kit`

// file -> export -> [label prop, kind, hint prop]. Each of these marks itself with data-anchor (components/admin/anchors).
export const MARKERS = {
  [`${KIT}/form.tsx`]: { FormSection: ['title', 'section', 'description'], FormField: ['label', 'field', 'hint'] },
  [`${KIT}/card.tsx`]: { Card: ['title', 'section', 'hint'] },
  [`${KIT}/core.tsx`]: { Section: ['title', 'section'] },
  [`${KIT}/charts.tsx`]: { ChartCard: ['title', 'section', 'hint'] },
  [`${CORE}/components/admin/CollapsibleSection.tsx`]: { default: ['title', 'section'] },
  [`${CORE}/components/admin/dashboard/DashCard.tsx`]: { DashCard: ['title', 'section', 'hint'] },
  [`${CORE}/components/admin/site-controls/controls.tsx`]: {
    SectionCard: ['title', 'section', 'description'],
    TextControl: ['label', 'field', 'hint'],
    TextAreaControl: ['label', 'field', 'hint'],
    NumberControl: ['label', 'field', 'hint'],
    ToggleControl: ['label', 'field', 'hint'],
    SelectControl: ['label', 'field', 'hint'],
    KeyboardShortcutControl: ['label', 'field'],
  },
  'controller-service/src/components/admin/ecom/detail/SettingRow.tsx': { default: ['title', 'field', 'hint'] },
  'controller-service/src/app/(ecom)/ecom/dashboard/_components/Card.tsx': { Card: ['title', 'section'] },
}

const CONTROLLER_ALIAS = { '@/': CORE, '@controller/': 'controller-service/src' }
// base: the URL the folder is served at (the controller and ecom hosts strip their folder).
const APPS = [
  { name: 'admin', dir: 'admin-service/src/app/(admin)/admin', base: '/admin', alias: { '@/': CORE, '@admin/': 'admin-service/src' } },
  { name: 'controller', dir: 'controller-service/src/app/(controller)/controller', base: '', alias: CONTROLLER_ALIAS },
  { name: 'ecom', dir: 'controller-service/src/app/(ecom)/ecom/dashboard', base: '/dashboard', alias: CONTROLLER_ALIAS },
]
export const OUTPUTS = {
  [`${CORE}/lib/admin/search/anchors.json`]: ['admin'],
  'controller-service/src/lib/search/anchors.json': ['controller', 'ecom'],
}

const TRY = ['', '.tsx', '.ts', '/index.tsx', '/index.ts']
const MAX_DEPTH = 12
// Names a tab switch reads (tab, activeTab, view, ?channel= …).
const TABBY = /(^|[a-z])tab$|^(tab|view|section|active|current|selected|pane|panel|mode|step|channel)$/i
// What a dialog, menu or popover holds is not on the page until it opens: not walked.
const OVERLAY = /(Dialog|Modal|Popover|Drawer|Sheet|Menu|Overlay|Tour|Picker|Popup)$/
// Trailing key segments that say nothing about which part it is.
const GENERIC = new Set(['title', 'label', 'heading', 'header', 'name', 'text'])

const abs = rel => path.join(rootDir, rel)
const relOf = file => path.relative(rootDir, file).split(path.sep).join('/')

// English catalogs, flattened: 'admin.core.siteControls.orders.title' -> text.
function loadEnglish() {
  const dir = abs('infra/shared/i18n/messages/en')
  const out = new Map()
  const namespaces = []
  const flat = (prefix, node) => {
    for (const [k, v] of Object.entries(node)) {
      const key = `${prefix}.${k}`
      if (typeof v === 'string') out.set(key, v)
      else if (v && typeof v === 'object') flat(key, v)
    }
  }
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    const ns = f.slice(0, -5)
    namespaces.push(ns)
    flat(ns, JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))
  }
  return { messages: out, namespaces: namespaces.sort((a, b) => b.length - a.length) }
}

function walkPages(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) {
      // Dynamic segments are no search destination; _private folders are not routes.
      if (!e.name.includes('[') && !e.name.startsWith('_')) walkPages(p, out)
    } else if (e.name === 'page.tsx') out.push(p)
  }
  return out
}

function routeOf(app, file) {
  const parts = path.relative(abs(app.dir), path.dirname(file)).split(path.sep).filter(s => s && !/^\(.*\)$/.test(s))
  return `${app.base}/${parts.join('/')}`.replace(/\/+$/, '') || '/'
}

export function computeAnchors(root = rootDir) {
  const { messages, namespaces } = loadEnglish()
  const asts = new Map()
  const infos = new Map()

  const sourceOf = file => {
    if (!asts.has(file)) {
      const text = fs.readFileSync(file, 'utf8')
      asts.set(file, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS))
    }
    return asts.get(file)
  }

  const resolveSpec = (app, from, spec) => {
    let base
    if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec)
    else {
      const k = Object.keys(app.alias).find(p => spec.startsWith(p))
      if (!k) return null
      base = path.join(root, app.alias[k], spec.slice(k.length))
    }
    for (const t of TRY) {
      const c = base + t
      try {
        if (fs.statSync(c).isFile() && /\.tsx?$/.test(c) && !/\.(test|spec)\.tsx?$/.test(c)) return c
      } catch {
        /* next candidate */
      }
    }
    return null
  }

  const strText = n => (n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : null)
  const propName = n => (n.name && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name)) ? n.name.text : null)

  // The namespace of `useTranslations('ns')` / `await getTranslations('ns' | { namespace })`; '' for the root; null if not one.
  const translatorNs = init => {
    let e = init
    while (e && (ts.isAwaitExpression(e) || ts.isParenthesizedExpression(e))) e = e.expression
    if (!e || !ts.isCallExpression(e)) return null
    const callee = ts.isIdentifier(e.expression) ? e.expression.text : ts.isPropertyAccessExpression(e.expression) ? e.expression.name.text : ''
    if (callee !== 'useTranslations' && callee !== 'getTranslations') return null
    const a = e.arguments[0]
    if (!a) return ''
    const lit = strText(a)
    if (lit != null) return lit
    if (ts.isObjectLiteralExpression(a)) {
      const ns = a.properties.find(p => ts.isPropertyAssignment(p) && propName(p) === 'namespace')
      return ns ? strText(ns.initializer) : ''
    }
    return null
  }

  const isScope = n => ts.isSourceFile(n) || ts.isFunctionLike(n)

  function fileInfo(app, file) {
    const cacheKey = `${app.name}:${file}`
    if (infos.has(cacheKey)) return infos.get(cacheKey)
    const sf = sourceOf(file)
    const info = { file, sf, imports: new Map(), decls: new Map(), named: new Map(), stars: [], translators: new Map() }
    infos.set(cacheKey, info)

    const lazyTarget = init => {
      // dynamic(() => import('./X')) / lazy(...), optionally .then(m => m.Named)
      if (!init || !ts.isCallExpression(init)) return null
      const callee = ts.isIdentifier(init.expression) ? init.expression.text : ''
      if (callee !== 'dynamic' && callee !== 'lazy') return null
      let found = null
      const visit = n => {
        if (found) return
        if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
          const spec = strText(n.arguments[0])
          const target = spec && resolveSpec(app, file, spec)
          if (!target) return
          let name = 'default'
          const then = n.parent && ts.isPropertyAccessExpression(n.parent) && n.parent.name.text === 'then' ? n.parent.parent : null
          if (then && ts.isCallExpression(then) && then.arguments[0] && ts.isArrowFunction(then.arguments[0])) {
            const body = then.arguments[0].body
            if (ts.isPropertyAccessExpression(body)) name = body.name.text
          }
          found = { file: target, name }
          return
        }
        ts.forEachChild(n, visit)
      }
      visit(init)
      return found
    }

    for (const st of sf.statements) {
      if (ts.isImportDeclaration(st)) {
        const spec = strText(st.moduleSpecifier)
        const target = spec && resolveSpec(app, file, spec)
        const clause = st.importClause
        if (!target || !clause || clause.isTypeOnly) continue
        if (clause.name) info.imports.set(clause.name.text, { file: target, name: 'default' })
        const nb = clause.namedBindings
        if (nb && ts.isNamedImports(nb)) {
          for (const el of nb.elements) info.imports.set(el.name.text, { file: target, name: (el.propertyName || el.name).text })
        }
      } else if (ts.isExportDeclaration(st)) {
        const spec = st.moduleSpecifier && strText(st.moduleSpecifier)
        const target = spec ? resolveSpec(app, file, spec) : null
        if (spec && !target) continue
        if (!st.exportClause) {
          if (target) info.stars.push(target)
        } else if (ts.isNamedExports(st.exportClause)) {
          for (const el of st.exportClause.elements) {
            const from = (el.propertyName || el.name).text
            info.named.set(el.name.text, target ? { file: target, name: from } : { local: from })
          }
        }
      } else if (ts.isFunctionDeclaration(st) && st.body) {
        const isDefault = st.modifiers?.some(m => m.kind === ts.SyntaxKind.DefaultKeyword)
        if (st.name) info.decls.set(st.name.text, st)
        if (isDefault) info.decls.set('default', st)
      } else if (ts.isClassDeclaration(st) && st.name) {
        info.decls.set(st.name.text, st)
      } else if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations) {
          if (!ts.isIdentifier(d.name) || !d.initializer) continue
          const lazy = lazyTarget(d.initializer)
          if (lazy) info.imports.set(d.name.text, lazy)
          else info.decls.set(d.name.text, d.initializer)
        }
      } else if (ts.isExportAssignment(st) && !st.isExportEquals) {
        const e = st.expression
        if (ts.isIdentifier(e)) info.named.set('default', { local: e.text })
        else info.decls.set('default', e)
      }
    }

    const visit = n => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
        const ns = translatorNs(n.initializer)
        if (ns != null) {
          let scope = n.parent
          while (scope && !isScope(scope)) scope = scope.parent
          if (!info.translators.has(scope)) info.translators.set(scope, new Map())
          info.translators.get(scope).set(n.name.text, ns)
        }
      }
      ts.forEachChild(n, visit)
    }
    visit(sf)
    return info
  }

  // Where an export is declared, following re-exports and barrels.
  function resolveExport(app, file, name, seen = new Set()) {
    const k = `${file}#${name}`
    if (seen.has(k)) return null
    seen.add(k)
    const info = fileInfo(app, file)
    if (info.decls.has(name)) return { file, name }
    const n = info.named.get(name)
    if (n) {
      if (n.file) return resolveExport(app, n.file, n.name, seen)
      if (info.decls.has(n.local)) return { file, name: n.local }
      const imp = info.imports.get(n.local)
      return imp ? resolveExport(app, imp.file, imp.name, seen) : null
    }
    if (name !== 'default') {
      for (const star of info.stars) {
        const r = resolveExport(app, star, name, seen)
        if (r) return r
      }
    }
    return null
  }

  const translatorAt = (info, name, node) => {
    for (let n = node; n; n = n.parent) {
      const ns = info.translators.get(n)?.get(name)
      if (ns != null) return ns
    }
    return null
  }

  // { key } for t('literal') with a plain English message, { text } for a string literal; null otherwise.
  function labelRef(info, expr) {
    let e = expr
    while (e && (ts.isParenthesizedExpression(e) || ts.isJsxExpression(e))) e = e.expression
    if (!e) return null
    const lit = strText(e)
    if (lit != null) {
      const text = lit.trim()
      return text && !/[{}]/.test(text) ? { text } : null
    }
    if (ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.arguments.length === 1) {
      const key0 = strText(e.arguments[0])
      if (key0 == null) return null
      const ns = translatorAt(info, e.expression.text, e)
      if (ns == null) return null
      const key = ns ? `${ns}.${key0}` : key0
      const msg = messages.get(key)
      // Messages with arguments or markup render differently per call; they are no stable anchor.
      if (typeof msg !== 'string' || !msg.trim() || /[{}<]/.test(msg)) return null
      return { key }
    }
    return null
  }

  // A title worded by the store's country (india ? t('a') : t('b')) is two labels, each marked with whose it is;
  // lib/admin/search/anchors.ts keeps the store's. Other conditions pick between parts that may not be on the page.
  function labelRefs(info, expr) {
    let e = expr
    while (e && (ts.isParenthesizedExpression(e) || ts.isJsxExpression(e))) e = e.expression
    const country = e && ts.isConditionalExpression(e) && /^(!?)[\w.?]*\b(?:is)?india$/i.exec(e.condition.getText())
    if (country) {
      const sides = country[1] ? [e.whenFalse, e.whenTrue] : [e.whenTrue, e.whenFalse]
      return sides.flatMap((side, i) => labelRefs(info, side).map(ref => ({ ...ref, store: i ? 'abroad' : 'india' })))
    }
    const ref = labelRef(info, e)
    return ref ? [ref] : []
  }

  const attr = (el, name) => {
    for (const p of el.attributes.properties) {
      if (ts.isJsxAttribute(p) && ts.isIdentifier(p.name) && p.name.text === name) return p.initializer ?? null
    }
    return undefined
  }

  const tagOf = el => (ts.isIdentifier(el.tagName) && /^[A-Z]/.test(el.tagName.text) ? el.tagName.text : null)

  function targetOf(app, info, tag) {
    if (info.decls.has(tag)) return { file: info.file, name: tag }
    const imp = info.imports.get(tag)
    return imp ? resolveExport(app, imp.file, imp.name) : null
  }

  const markerOf = target => (target ? MARKERS[relOf(target.file)]?.[target.name] ?? null : null)

  // A hand-marked element: <div data-anchor="section" data-anchor-label={t('key')}>.
  const handKind = el => {
    const kind = strText(attr(el, 'data-anchor'))
    return (kind === 'section' || kind === 'field') && attr(el, 'data-anchor-label') ? kind : null
  }

  // The tab id a condition selects: tab === 'x', 'x' === view, sp.get('tab') === 'x'.
  function tabOfCondition(e) {
    while (e && ts.isParenthesizedExpression(e)) e = e.expression
    if (!e || !ts.isBinaryExpression(e)) return null
    const op = e.operatorToken.kind
    if (op === ts.SyntaxKind.AmpersandAmpersandToken || op === ts.SyntaxKind.BarBarToken) return tabOfCondition(e.left) ?? tabOfCondition(e.right)
    if (op !== ts.SyntaxKind.EqualsEqualsEqualsToken && op !== ts.SyntaxKind.EqualsEqualsToken) return null
    const tabby = x => {
      while (x && (ts.isParenthesizedExpression(x) || ts.isNonNullExpression(x) || ts.isAsExpression(x))) x = x.expression
      if (!x) return false
      if (ts.isIdentifier(x)) return TABBY.test(x.text)
      if (ts.isPropertyAccessExpression(x)) return TABBY.test(x.name.text)
      if (ts.isCallExpression(x) && ts.isPropertyAccessExpression(x.expression) && x.expression.name.text === 'get') return TABBY.test(strText(x.arguments[0]) ?? '')
      return false
    }
    const l = strText(e.left)
    const r = strText(e.right)
    if (r != null && tabby(e.left)) return r
    if (l != null && tabby(e.right)) return l
    return null
  }

  // Tabs (outermost first) and the nearest enclosing section, from the element's ancestors inside `stop`.
  function localContext(app, info, el, stop) {
    const tabs = []
    let section
    let child = el
    for (let n = el.parent; n && n !== stop; child = n, n = n.parent) {
      let tab = null
      if (ts.isPropertyAssignment(n) && ts.isObjectLiteralExpression(n.parent) && propName(n) !== 'id') {
        const id = n.parent.properties.find(p => ts.isPropertyAssignment(p) && propName(p) === 'id')
        tab = id ? strText(id.initializer) : null
      } else if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && n.right === child) {
        tab = tabOfCondition(n.left)
      } else if (ts.isConditionalExpression(n) && n.whenTrue === child) {
        tab = tabOfCondition(n.condition)
      } else if (ts.isIfStatement(n) && n.thenStatement === child) {
        tab = tabOfCondition(n.expression)
      } else if (ts.isCaseClause(n)) {
        const sw = n.parent.parent
        if (ts.isSwitchStatement(sw)) {
          const disc = sw.expression
          const name = ts.isIdentifier(disc) ? disc.text : ts.isPropertyAccessExpression(disc) ? disc.name.text : ''
          if (TABBY.test(name)) tab = strText(n.expression)
        }
      } else if (ts.isJsxElement(n) && OVERLAY.test(tagOf(n.openingElement) ?? '')) {
        return null
      } else if (ts.isJsxElement(n) && section === undefined) {
        if (handKind(n.openingElement) === 'section') section = labelRefs(info, attr(n.openingElement, 'data-anchor-label'))[0]
        const target = !section && tagOf(n.openingElement) && targetOf(app, info, tagOf(n.openingElement))
        const m = markerOf(target)
        if (m && m[1] === 'section') section = labelRefs(info, attr(n.openingElement, m[0]))[0]
      }
      if (tab) tabs.unshift(tab)
    }
    return { tabs, section }
  }

  const found = []

  function scanDecl(app, file, name, ctx, visited) {
    const vk = `${file}#${name}#${ctx.tabs.join('/')}#${JSON.stringify(ctx.section ?? null)}`
    if (visited.has(vk) || ctx.depth > MAX_DEPTH) return
    visited.add(vk)
    const info = fileInfo(app, file)
    const decl = info.decls.get(name)
    if (!decl) return
    const visit = n => {
      if (ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) {
        const hand = handKind(n)
        const handAt = hand && localContext(app, info, ts.isJsxOpeningElement(n) ? n.parent : n, decl)
        if (handAt) {
          const hint = labelRef(info, attr(n, 'data-anchor-hint'))
          const tabs = [...ctx.tabs, ...handAt.tabs]
          for (const ref of labelRefs(info, attr(n, 'data-anchor-label'))) found.push({ app: app.name, page: ctx.page, ref, kind: hand, tabs, section: hand === 'field' ? handAt.section ?? ctx.section : undefined, hint: hint?.key })
        }
        const tag = tagOf(n)
        const target = tag && !OVERLAY.test(tag) && targetOf(app, info, tag)
        const local = target && !OVERLAY.test(target.name) && localContext(app, info, ts.isJsxOpeningElement(n) ? n.parent : n, decl)
        if (local) {
          const tabs = [...ctx.tabs, ...local.tabs]
          const section = local.section ?? ctx.section
          const m = markerOf(target)
          if (m) {
            const hint = m[2] ? labelRef(info, attr(n, m[2])) : null
            for (const ref of labelRefs(info, attr(n, m[0]))) found.push({ app: app.name, page: ctx.page, ref, kind: m[1], tabs, section: m[1] === 'field' ? section : undefined, hint: hint?.key })
          } else if (!(target.file === file && target.name === name)) {
            scanDecl(app, target.file, target.name, { page: ctx.page, tabs, section, depth: ctx.depth + 1 }, visited)
          }
        }
      }
      ts.forEachChild(n, visit)
    }
    visit(decl)
  }

  for (const app of APPS) {
    for (const file of walkPages(path.join(root, app.dir)).sort()) {
      const page = routeOf(app, file)
      const target = resolveExport(app, file, 'default')
      if (target) scanDecl(app, target.file, target.name, { page, tabs: [], section: undefined, depth: 0 }, new Set())
    }
  }

  return buildIds(found, messages, namespaces)
}

const kebab = s =>
  s
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

const refId = ref => ref.key ?? `text:${ref.text}`

// Stable ids: the last two meaningful key segments ('orders-max-cart-products'); the whole key when two labels on
// one page would share them.
function buildIds(found, messages, namespaces) {
  const segments = ref => {
    if (!ref.key) return [ref.text]
    const ns = namespaces.find(n => ref.key.startsWith(`${n}.`))
    const parts = ref.key.slice(ns ? ns.length + 1 : 0).split('.')
    while (parts.length > 1 && GENERIC.has(parts[parts.length - 1])) parts.pop()
    return parts
  }
  const byApp = {}
  const pages = new Map()
  for (const a of found) {
    const k = `${a.app}\n${a.page}`
    if (!pages.has(k)) pages.set(k, [])
    pages.get(k).push(a)
  }
  for (const [k, list] of [...pages].sort(([x], [y]) => (x < y ? -1 : 1))) {
    const [app, page] = k.split('\n')
    const refs = new Map()
    for (const a of list) refs.set(refId(a.ref), a.ref)
    const short = new Map()
    for (const [id, ref] of refs) {
      const s = kebab(segments(ref).slice(-2).join(' ')) || 'part'
      if (!short.has(s)) short.set(s, [])
      short.get(s).push(id)
    }
    const ids = new Map()
    const taken = new Set()
    for (const [s, members] of [...short].sort(([x], [y]) => (x < y ? -1 : 1))) {
      for (const id of members.sort()) {
        let out = members.length === 1 ? s : kebab(segments(refs.get(id)).join(' '))
        for (let i = 2; taken.has(out); i++) out = `${out.replace(/-\d+$/, '')}-${i}`
        taken.add(out)
        ids.set(id, out)
      }
    }
    const seen = new Map()
    for (const a of list) {
      const id = ids.get(refId(a.ref))
      const sectionId = a.section ? ids.get(refId(a.section)) : undefined
      const row = {
        page,
        id,
        kind: a.kind,
        ...(a.ref.key ? { key: a.ref.key } : { text: a.ref.text }),
        ...(a.ref.store ? { store: a.ref.store } : {}),
        ...(a.tabs.length ? { tabs: [...new Set(a.tabs)] } : {}),
        ...(sectionId && sectionId !== id ? { in: sectionId } : {}),
        ...(a.hint ? { hint: a.hint } : {}),
      }
      // The same label twice on a page shares one id: one row, on every tab it shows on (none when one is tab-free).
      const prev = seen.get(id)
      if (prev) {
        if (prev.store !== row.store) delete prev.store
        if (prev.tabs && row.tabs) prev.tabs = [...new Set([...prev.tabs, ...row.tabs])]
        else delete prev.tabs
        continue
      }
      seen.set(id, row)
      ;(byApp[app] ??= []).push(row)
    }
  }
  for (const rows of Object.values(byApp)) {
    rows.sort((x, y) => (x.page !== y.page ? (x.page < y.page ? -1 : 1) : x.id !== y.id ? (x.id < y.id ? -1 : 1) : JSON.stringify(x) < JSON.stringify(y) ? -1 : 1))
  }
  return byApp
}

// One anchor per line keeps the diff readable.
export function serialize(byApp, apps) {
  const body = apps
    .map(app => `  ${JSON.stringify(app)}: [\n${(byApp[app] || []).map(r => `    ${JSON.stringify(r)}`).join(',\n')}\n  ]`)
    .join(',\n')
  return `{\n${body}\n}\n`
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const byApp = computeAnchors()
  const stale = []
  for (const [out, apps] of Object.entries(OUTPUTS)) {
    const fresh = serialize(byApp, apps)
    const file = abs(out)
    if (process.argv.includes('--check')) {
      if ((fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '') !== fresh) stale.push(out)
    } else {
      fs.writeFileSync(file, fresh)
      console.log(`wrote ${out} (${apps.map(a => `${a} ${(byApp[a] || []).length}`).join(', ')})`)
    }
  }
  if (stale.length) {
    console.error(`${stale.join(', ')} stale: run \`node infra/scripts/component-anchors.mjs\` and commit it.`)
    process.exit(1)
  }
  if (process.argv.includes('--check')) console.log('component anchors are up to date')
}
