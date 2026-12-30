'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Copy, Monitor, Move, Plus, Redo2, Rocket, Smartphone, Tablet, Trash2, Undo2, Wand2, X } from 'lucide-react'
import { DEFAULT_THEME, insertBlock, isTagNode, moveBlock, removeBlock, updateBlock, type Block, type CodeNode } from '@jeffi/site-blocks'
import { DesignError, findNode, freshId, treeIds, type Breakpoint, type DesignOp } from '@jeffi/site-blocks/design'
import { classOps, setPanelValue, type PanelProp } from '@/lib/site/code/classes'
import Select from '@/components/ui/Select'
import type { SiteEditorHost } from './host'
import Inspector from './Inspector'
import Layers from './Layers'
import FreePanel from './FreePanel'
import MultiPanel from './MultiPanel'
import SlidePanel from './SlidePanel'
import { makeSlideOps, slideAspectOps, unslideOps } from './slide-ops'
import { SLIDE_TEMPLATES, slideSectionProps, type SlideTemplateId } from '@/lib/site/code/slide-templates'
import AiBox from './AiBox'
import CritiquePanel from './CritiquePanel'
import { critiqueTrees, type TreeFinding } from '@/lib/site/code/tree-critique'
import { isConvertible } from '@/lib/site/convertible'
import { arrangeOps, canFree, layerAt, placeOps, placedWider, restackOps, rotateOps, shiftOps, unplaceOps } from './free-ops'
import type { FreeRect } from '@/lib/site/code/free'
import { alignRects, distributeRects, movedRects, type AlignKind, type DistributeAxis } from '@/lib/site/code/arrange'
import { allFree, canUngroup, groupOps, groupable, ungroupOps, type Box } from './group-ops'
import { copyNodes, pasteOps, readClip, writeClip } from './clipboard'
import { mergeRich } from '@/components/visitor/site/editor/rich-convert'
import { hasLocked, insertPlace, litProp, nodeWords, newNode, newSectionTree, parentOf, shownNodeName, type NewKind } from './nodes'
import StylePanel, { BREAKPOINT_NAME } from './StylePanel'
import { addCredit, adoptSaved, canRedo, canUndo, createEditor, currentTrees, docToSave, editDoc, editSection, endGestures, liveTree, redo, undo, type EditorState, type Shown } from './state'

// The visual site editor (infra/docs/plans/SITE_EDITOR_PLAN.md, phase 2): the real page on a canvas (an iframe with a
// preview token, where components/visitor/site/editor/SiteEditorBridge selects and edits in place), the page's
// sections on the left, the selected element on the right. Every change is a design operation recorded in one
// history (state.ts) and autosaved through the host; the server compiles what it saves, so the canvas reloads only
// for changes it can't show by itself.

const P = 'site-editor:'
const CODE_SECTION = 'code_section'
const SAVE_AFTER_MS = 800
/** The canvas per breakpoint (Tailwind's base, md and lg). */
const WIDTH: Partial<Record<Breakpoint, number>> = { base: 390, md: 768, lg: 1280 }
const BREAKPOINTS = [
  ['base', Smartphone],
  ['md', Tablet],
  ['lg', Monitor],
] as const

/** The page check's screen sizes: the page loaded hidden at each width, what runs past it reported by the bridge. */
const SIZES = BREAKPOINTS.map(([b]) => b)
type SizeHit = { bp: Breakpoint; block: string; id: string | null }

/** `id` is the primary element; `more` the rest of a multiple selection, in the same section. */
type Selection = { block: string; id: string | null; more?: string[]; /** The place a content picture fills there. */ pic?: string } | null
const selIds = (s: Selection) => (s?.id ? [s.id, ...(s.more ?? [])] : [])
/** The canvas's answer to `measure`: the element's box in % of its frame, the frame's node id and height in px. */
type Measured = { rect: Required<FreeRect> | null; frame: string | null; frameHeight: number | null }
type Status = { kind: 'idle' | 'pending' | 'saving' | 'saved' } | { kind: 'error'; message: string }

// Errors that arrive in English from the plain modules and the memoized save, shown by these keys; others as they are.
// i18n-keys: ui.siteEditor.errors.*
const ERROR_KEYS = new Map([
  ['Could not save', 'couldNotSave'],
  ['Select an element to copy', 'selectToCopy'],
  ['This part can only appear once on the page', 'partOnce'],
  ['Nothing copied yet', 'nothingCopied'],
  ['Select where to paste', 'selectWhere'],
  ['Select an element beside where it should go', 'selectBesideIt'],
  ['This part shows store data from where it was copied: paste it inside the same list', 'dataFromElsewhere'],
  ['Select two or more elements to group', 'groupTwo'],
  ['Group elements that sit in the same place of the page', 'groupSamePlace'],
  ['Group elements that sit next to each other in the layers', 'groupAdjacent'],
  ['Show those layers on the canvas first', 'showLayersCanvas'],
  ["That can't be ungrouped", 'cantUngroup'],
  ["Reset the group's rotation before ungrouping it", 'resetRotation'],
  ['Show that group on the canvas first', 'showGroup'],
  ['That section has no tree to edit', 'noTree'],
])

export default function SiteEditor({ host }: { host: SiteEditorHost }) {
  // i18n-keys: ui.siteEditor.breakpoints.*
  // i18n-keys: ui.siteEditor.slideTemplates.*
  const t = useTranslations('ui.siteEditor')
  const tc = useTranslations('common')
  const [state, setState] = useState<EditorState | null>(null)
  const [failed, setFailed] = useState(false)
  const [sel, setSel] = useState<Selection>(null)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [frameKey, setFrameKey] = useState(0)
  const [scale, setScale] = useState(1)
  const [bp, setBp] = useState<Breakpoint>('lg')
  const width = WIDTH[bp] ?? 1280
  const frame = useRef<HTMLIFrameElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const hostRef = useRef(host)
  hostRef.current = host
  // The latest state and selection, for message handlers and chained saves (updated before React re-renders).
  const latest = useRef<{ state: EditorState | null; sel: Selection }>({ state, sel })
  latest.current.sel = sel
  const saved = useRef<{ rev: number; reloadAt: number | null; chain: Promise<void> }>({ rev: 0, reloadAt: null, chain: Promise.resolve() })
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const scrollY = useRef(0)
  const seq = useRef({ n: 0, sent: new Map<number, number>() })
  const measures = useRef({ n: 0, wait: new Map<number, (m: Measured | null) => void>() })
  const [aiBusy, setAiBusy] = useState(false)
  /** What a screen reader hears (a polite live region). */
  const [announce, setAnnounce] = useState('')
  const [checking, setChecking] = useState(false)
  const [converting, setConverting] = useState(false)
  /** Counts selections, so field edits join one undo step only within one visit to a block. */
  const fieldsRun = useRef(0)
  /** Elements an AI change touched, lit up on the canvas once it reloads. */
  const flash = useRef<{ block: string; ids: string[] } | null>(null)
  const [sizes, setSizes] = useState<{ run: number; rev: number; running: boolean; found: SizeHit[] | null; missing: Breakpoint[] }>({ run: 0, rev: -1, running: false, found: null, missing: [] })
  const sizeFrames = useRef<(HTMLIFrameElement | null)[]>([])
  const sizeRun = useRef<{ run: number; got: Map<Breakpoint, SizeHit[]>; timer?: ReturnType<typeof setTimeout> }>({ run: 0, got: new Map() })

  useEffect(() => {
    let stop = false
    hostRef.current.load().then(doc => {
      if (stop) return
      if (!doc) return setFailed(true)
      const s = createEditor(doc)
      latest.current.state = s
      setState(s)
    })
    return () => {
      stop = true
    }
  }, [])

  const post = useCallback((m: Record<string, unknown>) => frame.current?.contentWindow?.postMessage({ ...m, type: P + m.type }, '*'), [])
  const requestReload = () => (saved.current.reloadAt = latest.current.state?.rev ?? 0)
  const applyOnCanvas = (block: string, ops: DesignOp[]) => {
    const n = ++seq.current.n
    seq.current.sent.set(n, ops.length)
    post({ type: 'apply', block, ops, seq: n })
  }

  /** A new state from the latest one; a DesignError shows in the toolbar and changes nothing. */
  const update = useCallback((fn: (s: EditorState) => EditorState): EditorState | null => {
    const s = latest.current.state
    if (!s) return null
    try {
      const next = fn(s)
      if (next !== s) {
        latest.current.state = next
        setState(next)
      }
      return next
    } catch (e) {
      if (!(e instanceof DesignError)) throw e
      setStatus({ kind: 'error', message: e.message })
      return null
    }
  }, [])

  // ── Saving ─────────────────────────────────────────────────────────────────────────────────────
  const saveOnce = useCallback(async () => {
    const s0 = latest.current.state
    if (!s0 || s0.rev === saved.current.rev) return
    setStatus({ kind: 'saving' })
    const sent = currentTrees(s0)
    const rev = s0.rev
    const r = await hostRef.current.save(docToSave(s0)).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : 'Could not save' }))
    if (!r.ok) return setStatus({ kind: 'error', message: r.error })
    saved.current.rev = rev
    const cur = latest.current.state ?? s0
    const next = adoptSaved(cur, sent, r.doc)
    let reload = saved.current.reloadAt !== null && saved.current.reloadAt <= rev
    if (next !== cur) {
      latest.current.state = next
      setState(next)
      reload = true
    }
    if (reload) {
      saved.current.reloadAt = null
      setFrameKey(k => k + 1)
    }
    setStatus({ kind: latest.current.state?.rev === rev ? 'saved' : 'pending' })
  }, [])
  const flush = useCallback(() => (saved.current.chain = saved.current.chain.then(saveOnce)), [saveOnce])

  useEffect(() => {
    if (!state || state.rev === saved.current.rev) return
    setStatus(s => (s.kind === 'saving' ? s : { kind: 'pending' }))
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), SAVE_AFTER_MS)
  }, [state, flush])
  // The content the page draws changed (a Showcase's pictures): what waits is saved, then the canvas draws again.
  const dataSeen = useRef(host.dataVersion)
  useEffect(() => {
    if (dataSeen.current === host.dataVersion) return
    dataSeen.current = host.dataVersion
    clearTimeout(timer.current)
    void flush().then(() => setFrameKey(k => k + 1))
  }, [host.dataVersion, flush])
  // Leaving (another page picked, the host closing it): a change still waiting goes out.
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      clearTimeout(sizeRun.current.timer)
      const s = latest.current.state
      if (!s || s.rev === saved.current.rev) return
      void saved.current.chain.then(() => (s.rev !== saved.current.rev ? hostRef.current.save(docToSave(s)) : undefined)).catch(() => {})
    },
    []
  )

  const flushNow = async () => {
    clearTimeout(timer.current)
    await flush()
  }

  // ── Editing ────────────────────────────────────────────────────────────────────────────────────
  const edit = (block: string, ops: DesignOp[], gesture?: string): boolean => {
    if (!update(s => editSection(s, block, ops, gesture))) return false
    applyOnCanvas(block, ops)
    return true
  }
  const treeAt = (block: string) => liveTree(latest.current.state, block)
  const tell = (message: string) => setAnnounce(message)
  // Errors show in the status line, itself a live region, so they aren't announced twice.
  const say = (message: string) => setStatus({ kind: 'error', message })
  /** The selection's elements that are still in the tree (undo may have taken some). */
  const liveIds = (at: NonNullable<Selection>) => {
    const tree = treeAt(at.block)
    return tree ? selIds(at).filter(id => findNode(tree, id)) : []
  }

  // ── Elements and sections: add, duplicate, delete (parts the page needs stay; design.ts refuses them too) ──
  const addNode = (block: string, kind: NewKind) => {
    const tree = treeAt(block)
    const place = tree && insertPlace(tree, latest.current.sel?.block === block ? latest.current.sel.id : null)
    if (!tree || !place) return say(t('errors.selectBeside'))
    const id = freshId(treeIds(tree))
    if (!edit(block, [{ op: 'insert', parent: place.parent, index: place.index, node: newNode(kind, id) }])) return
    requestReload()
    select(block, id)
  }
  const duplicateNode = (block: string, id: string) => {
    const tree = treeAt(block)
    const node = tree && findNode(tree, id)?.node
    if (!tree || !node) return
    const as = isTagNode(node) ? freshId(treeIds(tree)) : undefined
    if (!edit(block, [{ op: 'duplicate', id, ...(as ? { as } : {}) }])) return
    requestReload()
    if (as) select(block, as)
  }
  const deleteNode = (block: string, id: string) => {
    const tree = treeAt(block)
    if (!tree || id === tree.id) return
    const up = parentOf(tree, id)?.parent.id ?? tree.id ?? null
    if (!edit(block, [{ op: 'remove', id }])) return
    requestReload()
    select(block, up)
  }
  const sectionLocked = (id: string) => {
    const tree = treeAt(id)
    return tree ? hasLocked(tree) : !!hostRef.current.blockLocked?.(latest.current.state?.doc.blocks[id]?.type ?? '')
  }
  const changePage = (fn: (s: EditorState) => EditorState, then?: () => void) => {
    if (!update(fn)) return
    requestReload()
    then?.()
  }
  const addSection = () => {
    const doc = latest.current.state?.doc
    if (!doc) return
    const at = latest.current.sel ? doc.order.indexOf(latest.current.sel.block) + 1 || doc.order.length : doc.order.length
    const id = crypto.randomUUID()
    const v = Object.values(doc.blocks).find(b => b.type === CODE_SECTION)?.v ?? 1
    const tree = newSectionTree()
    changePage(
      s => editDoc(s, d => insertBlock(d, { id, type: CODE_SECTION, v, props: { label: 'New section', source: '', tree, compiled: null } }, at)),
      () => select(id, tree.id ?? null)
    )
  }
  /** A starter slide (lib/site/code/slide-templates.ts) as a new code section after the selected one. */
  const addSlide = (template: SlideTemplateId) => {
    const doc = latest.current.state?.doc
    if (!doc) return
    const at = latest.current.sel ? doc.order.indexOf(latest.current.sel.block) + 1 || doc.order.length : doc.order.length
    const id = crypto.randomUUID()
    const v = Object.values(doc.blocks).find(b => b.type === CODE_SECTION)?.v ?? 1
    const { label: name, tree } = slideSectionProps(template)
    changePage(
      s => editDoc(s, d => insertBlock(d, { id, type: CODE_SECTION, v, props: { label: name, source: '', tree, compiled: null } }, at)),
      () => select(id, tree.id ?? null)
    )
  }
  /** The section as a slide, its shape, or back in the flow; the reload after the save draws the new classes. */
  const slideEdit = (block: string, ops: DesignOp[]) => {
    if (!ops.length) return say(t('errors.nothingToChange'))
    if (edit(block, ops)) requestReload()
  }
  const duplicateSection = (id: string) => {
    if (sectionLocked(id)) return say(t('errors.onlyOnce'))
    const copy = crypto.randomUUID()
    changePage(
      s =>
        editDoc(s, d => {
          const b = d.blocks[id]
          const tree = liveTree(s, id)
          const name = typeof b.props.label === 'string' && b.props.label ? b.props.label : 'Section'
          const props = tree ? { ...structuredClone(b.props), label: `${name} (copy)`.slice(0, 80), tree: structuredClone(tree), source: '' } : structuredClone(b.props)
          return insertBlock(d, { ...structuredClone(b), id: copy, children: undefined, props }, d.order.indexOf(id) + 1)
        }),
      () => select(copy, treeAt(copy)?.id ?? null)
    )
  }
  const deleteSection = (id: string) => {
    const doc = latest.current.state?.doc
    if (!doc) return
    if (sectionLocked(id)) return say(t('errors.needsSection'))
    if (doc.order.length <= 1) return say(t('errors.keepOne'))
    changePage(
      s => editDoc(s, d => removeBlock(d, id)),
      () => setSel(null)
    )
  }
  /** A classic block's fields from the host's form: typing in one block stays one undo step until something else changes. */
  const classicFields = (id: string, next: Block) => {
    const cur = latest.current.state?.doc.blocks[id]
    if (!hostRef.current.canWrite || !cur || cur.type !== next.type || treeAt(id)) return
    changePage(s => editDoc(s, d => updateBlock(d, id, { props: next.props, visibility: next.visibility }), `fields:${id}:${fieldsRun.current}`))
  }
  /** A classic content block rewritten as a code section in its place (one undoable step), then selected. */
  const convertSection = async (id: string) => {
    const convert = hostRef.current.convertBlock
    if (!convert || converting) return
    setConverting(true)
    try {
      // The block as saved is what is converted (a Showcase converts its saved page).
      await flushNow()
      const b = latest.current.state?.doc.blocks[id]
      if (!b) return
      const r = await convert(b).catch(() => ({ ok: false as const, error: t('errors.couldNotConvert') }))
      if (!r.ok) return say(r.error)
      const now = latest.current.state?.doc.blocks[id]
      if (now?.type !== b.type) return
      const { type, v, props, visibility } = r.block
      changePage(
        s => editDoc(s, d => updateBlock(d, id, { type, v, props, visibility })),
        () => select(id, treeAt(id)?.id ?? null)
      )
    } finally {
      setConverting(false)
    }
  }
  const show = (shown: Shown) => {
    if (shown === 'reload') requestReload()
    else if (shown) applyOnCanvas(shown.block, shown.ops)
  }
  const step = (dir: 'undo' | 'redo') => {
    const s = latest.current.state
    if (!s || !hostRef.current.canWrite) return
    const r = dir === 'undo' ? undo(s) : redo(s)
    if (r.state === s) return
    latest.current.state = r.state
    setState(r.state)
    show(r.shown)
  }
  /** A style property at the breakpoint being edited, as per-breakpoint class operations. New classes need the
   * section's CSS compiled again, so the canvas reloads after the save. */
  // ── AI ──
  /** The section changed as asked, focused on the selection, as one undoable step; what it touched lights up. */
  const changeWithAi = async (block: string, id: string | null, instruction: string) => {
    const ask = hostRef.current.changeWithAi
    if (!ask || aiBusy) return
    setAiBusy(true)
    try {
      // The saved section is what the AI changes (a Showcase charges and saves on the server).
      await flushNow()
      const tree = treeAt(block)
      const b = latest.current.state?.doc.blocks[block]
      if (!tree || !b) return
      const r = await ask({ block, label: (typeof b.props.label === 'string' && b.props.label) || 'Section', tree, ids: id ? [id] : [], instruction })
      if (!r.ok) return say(r.error)
      if (!update(s => editSection(s, block, [{ op: 'replace', tree: r.tree }]))) return
      flash.current = { block, ids: r.changed }
      requestReload()
      setStatus({ kind: 'pending' })
    } finally {
      setAiBusy(false)
    }
  }

  /** A cheap action's words written into the element, as one step. */
  const elementText = async (block: string, fieldId: string, text: string, action: 'rewrite' | 'shorten' | 'translate', language?: string) => {
    const ask = hostRef.current.elementAi
    if (!ask || aiBusy) return
    setAiBusy(true)
    try {
      const r = await ask({ kind: 'text', action, text, language, context: label(block) })
      if (!r.ok) return say(r.error)
      if (r.text) edit(block, [{ op: 'text', id: fieldId, value: r.text }])
    } finally {
      setAiBusy(false)
    }
  }
  /** Puts a picture in an image slot: its description when it had none, a stock photo's credit kept. */
  const setPicture = (block: string, id: string, url: string, more: { alt?: string | null; credit?: unknown } = {}) => {
    const tree = treeAt(block)
    const node = tree && findNode(tree, id)?.node
    if (!node) return
    const ops: DesignOp[] = [{ op: 'attr', id, name: 'src', value: url }]
    if (more.alt && litProp(node, 'alt') === '') ops.push({ op: 'attr', id, name: 'alt', value: more.alt.slice(0, 200) })
    if (edit(block, ops) && more.credit) update(s => addCredit(s, url, more.credit))
  }
  /** A picture for an image slot (its shape, what it shows), its description when it had none, its credit kept. */
  const elementPicture = async (block: string, id: string) => {
    const ask = hostRef.current.elementAi
    const tree = treeAt(block)
    const node = tree && findNode(tree, id)?.node
    if (!ask || aiBusy || !tree || !node) return
    const alt = litProp(node, 'alt') ?? ''
    setAiBusy(true)
    try {
      const r = await ask({ kind: 'picture', subject: alt || nodeWords(tree, 80) || label(block), aspect: litProp(node, 'aspect') })
      if (!r.ok) return say(r.error)
      if (!r.url) return
      setPicture(block, id, r.url, r)
    } finally {
      setAiBusy(false)
    }
  }

  // ── Screen sizes (the page check): the saved page loaded hidden at Phone, Tablet and Desktop widths ──
  const finishSizes = (run: number) => {
    if (sizeRun.current.run !== run) return
    clearTimeout(sizeRun.current.timer)
    const got = sizeRun.current.got
    setSizes(s => ({ ...s, running: false, found: SIZES.flatMap(bp => got.get(bp) ?? []), missing: SIZES.filter(bp => !got.has(bp)) }))
  }
  const checkSizes = async () => {
    if (!hostRef.current.previewUrl || sizes.running) return
    await flushNow()
    const run = sizeRun.current.run + 1
    clearTimeout(sizeRun.current.timer)
    sizeRun.current = { run, got: new Map(), timer: setTimeout(() => finishSizes(run), 60_000) }
    setSizes({ run, rev: latest.current.state?.rev ?? 0, running: true, found: null, missing: [] })
  }
  const sizeHandler = useRef<(i: number, m: Record<string, unknown>) => void>(() => {})
  sizeHandler.current = (i, m) => {
    const kind = String(m.type).slice(P.length)
    const { run } = sizeRun.current
    const bp = SIZES[i]
    if (kind === 'ready') sizeFrames.current[i]?.contentWindow?.postMessage({ type: `${P}overflow`, req: run }, '*')
    else if (kind === 'overflowed' && m.req === run && Array.isArray(m.items)) {
      const blocks = latest.current.state?.doc.blocks ?? {}
      const hits = (m.items as { block?: unknown; id?: unknown }[]).filter(x => typeof x.block === 'string' && blocks[x.block])
      sizeRun.current.got.set(bp, hits.map(x => ({ bp, block: x.block as string, id: typeof x.id === 'string' ? x.id : null })))
      if (sizeRun.current.got.size === SIZES.length) finishSizes(run)
    }
  }

  // ── Free layers ──
  /** An element's box in % of its frame, as the canvas measures it. */
  const measure = (block: string, id: string) =>
    new Promise<Measured | null>(resolve => {
      const req = ++measures.current.n
      const done = (m: Measured | null) => (measures.current.wait.delete(req), resolve(m))
      measures.current.wait.set(req, done)
      post({ type: 'measure', block, id, req })
      setTimeout(() => done(null), 2000)
    })
  /** In the flow at this breakpoint: placed where it sits now, on top of the section's other layers. Placed: back. */
  const toggleFree = async (block: string, id: string) => {
    const tree = treeAt(block)
    if (!tree || !canFree(tree, id)) return
    if (layerAt(tree, id, bp)) {
      if (edit(block, unplaceOps(tree, id, bp))) post({ type: 'place', block, id, rect: null })
      return requestReload()
    }
    const m = await measure(block, id)
    if (!m?.rect) return say(t('errors.showElementFirst'))
    const rect: FreeRect = { left: Math.round(m.rect.left), top: Math.round(m.rect.top), width: Math.round(m.rect.width) }
    const now = treeAt(block)
    if (!now || !update(s => editSection(s, block, placeOps(now, id, bp, rect, { frame: m.frame, frameHeight: m.frameHeight })))) return
    post({ type: 'place', block, id, rect, frame: m.frame, frameMinHeight: m.frameHeight })
    requestReload()
    select(block, id)
  }
  /** A free layer's new place, typed or dragged (`shown`: the canvas already shows it). */
  const placeLayer = (block: string, id: string, rect: FreeRect, shown = false) => {
    const tree = treeAt(block)
    if (!tree) return
    const ops = placeOps(tree, id, bp, rect)
    if (!ops.length || !update(s => editSection(s, block, ops))) return
    if (!shown) post({ type: 'place', block, id, rect })
    requestReload()
  }
  const restackLayer = (block: string, id: string, dir: 'front' | 'back' | 'forward' | 'backward') => {
    const tree = treeAt(block)
    if (!tree) return
    if (edit(block, restackOps(tree, id, bp, dir))) requestReload()
  }

  const style = (block: string, id: string, prop: PanelProp, value: string | null) => {
    const node = findNode(liveTree(latest.current.state, block) ?? { t: 'frag', children: [] }, id)?.node
    if (!node || !isTagNode(node)) return
    const cls = node.props.className
    const before = cls && cls.k === 'lit' && typeof cls.v === 'string' ? cls.v : ''
    const ops = classOps(id, before, setPanelValue(before, bp, prop, value))
    if (!ops.length) return
    edit(block, ops)
    requestReload()
  }
  const select = (block: string, id: string | null, more?: string[]) => {
    setSel({ block, id, ...(more?.length ? { more } : {}) })
    post({ type: 'select', block, id, more })
  }
  /** A click on the canvas or a layers row; `additive` (shift) adds the element to the selection, or takes it out. */
  const pick = (block: string, id: string | null, additive = false) => {
    const cur = latest.current.sel
    const tree = treeAt(block)
    if (!additive || !id || !tree || !cur || cur.block !== block || !cur.id || id === tree.id) return select(block, id)
    const ids = selIds(cur)
    if (ids.includes(id)) {
      const rest = ids.filter(x => x !== id)
      return rest.length ? select(block, rest[0], rest.slice(1)) : undefined
    }
    // An element and one inside it can't be selected together.
    const inside = (a: string, b: string) => !!findNode(findNode(tree, a)?.node ?? tree, b)
    if (ids.some(x => x === tree.id || inside(x, id) || inside(id, x))) return select(block, id)
    select(block, ids[0], [...ids.slice(1), id])
    tell(t('announce.selected', { count: ids.length + 1 }))
  }

  // ── Several elements: align, group, copy and paste, keys ──
  const frameOfAll = async (block: string, ids: string[]) => {
    const ms = await Promise.all(ids.map(id => measure(block, id)))
    const fail = (msg: string) => {
      say(msg)
      return null
    }
    if (ms.some(m => !m?.rect)) return fail(t('errors.showLayersFirst'))
    if (new Set(ms.map(m => m!.frame)).size > 1) return fail(t('errors.differentFrames'))
    return ms.map(m => m!.rect!)
  }
  /** Layers placed in the section, drawn at their new rects at once (the reload after the save draws the classes). */
  const showPlaced = (block: string, ids: string[]) => {
    const tree = treeAt(block)
    for (const id of ids) {
      const layer = tree && layerAt(tree, id, bp)
      if (layer) post({ type: 'place', block, id, rect: layer.rect })
    }
  }
  const rotateLayer = (block: string, id: string, deg: number) => {
    const tree = treeAt(block)
    const ops = tree ? rotateOps(tree, id, bp, deg) : []
    if (!ops.length || !update(s => editSection(s, block, ops))) return
    post({ type: 'rotate', block, id, deg })
    requestReload()
    tell(deg ? t('announce.rotated', { degrees: String(deg) }) : t('announce.rotationReset'))
  }
  /** Free layers lined up (to the frame for one, to the selection's bounds for several) or spread evenly. */
  const arrange = async (kind: AlignKind | null, axis?: DistributeAxis) => {
    const at = latest.current.sel
    const tree = at && treeAt(at.block)
    if (!at || !tree || !hostRef.current.canWrite) return
    const ids = liveIds(at)
    if (!ids.length || !ids.every(id => layerAt(tree, id, bp))) return say(t('errors.alignFreeOnly'))
    const rects = await frameOfAll(at.block, ids)
    if (!rects) return
    const before = ids.map((id, i) => ({ id, ...rects[i] }))
    const after = axis ? distributeRects(before, axis) : alignRects(before, kind!)
    const now = treeAt(at.block)
    const ops = now ? arrangeOps(now, bp, movedRects(before, after)) : []
    if (!ops.length || !update(s => editSection(s, at.block, ops))) return tell(t('announce.inPlace'))
    showPlaced(at.block, ids)
    requestReload()
    tell(axis ? t('announce.distributed', { count: ids.length }) : t('announce.aligned', { count: ids.length }))
  }
  const groupSelection = async () => {
    const at = latest.current.sel
    const tree = at && treeAt(at.block)
    if (!at || !tree || !hostRef.current.canWrite) return
    const g = groupable(tree, liveIds(at))
    if ('error' in g) return say(g.error)
    let boxes: Map<string, Box> | null = null
    if (allFree(tree, g.ids, bp)) {
      const rects = await frameOfAll(at.block, g.ids)
      if (!rects) return
      boxes = new Map(g.ids.map((id, i) => [id, rects[i]]))
    }
    const now = treeAt(at.block)
    const ops = now && groupOps(now, g.ids, bp, boxes)
    if (!ops) return
    if (!Array.isArray(ops)) return say(ops.error)
    const wrap = ops[0]
    if (!edit(at.block, ops)) return
    requestReload()
    if (wrap.op === 'wrap' && wrap.wrapper.id) select(at.block, wrap.wrapper.id)
    tell(t('announce.grouped', { count: g.ids.length }))
  }
  const ungroupSelection = async () => {
    const at = latest.current.sel
    const tree = at?.id ? treeAt(at.block) : null
    if (!at?.id || !tree || !hostRef.current.canWrite) return
    if (!canUngroup(tree, at.id)) return say(t('errors.selectGroup'))
    const node = findNode(tree, at.id)?.node
    let box: Box | null = null
    if (layerAt(tree, at.id, bp)) {
      const m = await measure(at.block, at.id)
      box = m?.rect ?? null
    }
    const now = treeAt(at.block)
    const ops = now && ungroupOps(now, at.id, bp, box)
    if (!ops) return
    if (!Array.isArray(ops)) return say(ops.error)
    const members = node && isTagNode(node) ? node.children.filter(isTagNode).map(c => c.id!) : []
    if (!edit(at.block, ops)) return
    requestReload()
    if (members.length) select(at.block, members[0], members.slice(1))
    tell(t('announce.ungrouped'))
  }
  const copySelection = (cut: boolean) => {
    const at = latest.current.sel
    const tree = at && treeAt(at.block)
    if (!at || !tree) return
    const r = copyNodes(tree, liveIds(at))
    if ('error' in r) return say(r.error)
    if (!cut) {
      writeClip(r.nodes)
      return tell(r.nodes.length > 1 ? t('announce.copiedMany', { count: r.nodes.length }) : t('announce.copied'))
    }
    if (!hostRef.current.canWrite) return
    const up = parentOf(tree, r.nodes[0].id!)?.parent.id ?? tree.id ?? null
    if (!edit(at.block, r.nodes.map(n => ({ op: 'remove' as const, id: n.id! })))) return
    writeClip(r.nodes)
    requestReload()
    select(at.block, up)
    tell(t('announce.cut'))
  }
  const pasteSelection = () => {
    const at = latest.current.sel
    const state0 = latest.current.state
    if (!state0 || !hostRef.current.canWrite) return
    const block = at?.block ?? state0.doc.order.find(id => liveTree(state0, id))
    const tree = block ? treeAt(block) : null
    if (!block || !tree) return say(t('errors.selectSectionToPaste'))
    const clip = readClip()
    if (!clip) return say(t('errors.nothingCopied'))
    const ids = at && at.block === block ? liveIds(at) : []
    // After the last of the selected, in tree order.
    const last = treeIds(tree).filter(x => ids.includes(x)).pop() ?? null
    const r = pasteOps(tree, clip, last)
    if ('error' in r) return say(r.error)
    if (!edit(block, r.ops)) return
    requestReload()
    select(block, r.ids[0], r.ids.slice(1))
    tell(r.ids.length > 1 ? t('announce.pastedMany', { count: r.ids.length }) : t('announce.pasted'))
  }
  const duplicateSelection = () => {
    const at = latest.current.sel
    const tree = at && treeAt(at.block)
    if (!at || !tree || !hostRef.current.canWrite) return
    const ids = liveIds(at).filter(id => id !== tree.id)
    if (ids.length === 1) return duplicateNode(at.block, ids[0])
    const used: string[] = []
    const ops: DesignOp[] = ids.map(id => {
      const as = freshId([...treeIds(tree), ...used])
      used.push(as)
      return { op: 'duplicate', id, as }
    })
    if (!ops.length || !edit(at.block, ops)) return
    requestReload()
    select(at.block, used[0], used.slice(1))
    tell(t('announce.duplicated', { count: ids.length }))
  }
  const deleteSelection = () => {
    const at = latest.current.sel
    const tree = at && treeAt(at.block)
    if (!at || !tree || !hostRef.current.canWrite) return
    const ids = liveIds(at).filter(id => id !== tree.id)
    if (ids.length <= 1) return at.id ? deleteNode(at.block, at.id) : undefined
    const up = parentOf(tree, ids[0])?.parent.id ?? tree.id ?? null
    if (!edit(at.block, ids.map(id => ({ op: 'remove' as const, id })))) return
    requestReload()
    select(at.block, up)
    tell(t('announce.deleted', { count: ids.length }))
  }
  /** The keyboard on the selection's free layers: moved by `dx`, `dy` percent, or resized. */
  const shiftSelection = (dx: number, dy: number, resize: boolean) => {
    const at = latest.current.sel
    const tree = at && treeAt(at.block)
    if (!at || !tree || !hostRef.current.canWrite) return
    const ids = liveIds(at)
    const ops = shiftOps(tree, bp, ids, dx, dy, resize)
    if (!ops.length || !update(s => editSection(s, at.block, ops))) return
    showPlaced(at.block, ids)
    requestReload()
    tell(resize ? t('announce.resized') : t('announce.moved'))
  }

  // ── The canvas ─────────────────────────────────────────────────────────────────────────────────
  const handlers = useRef<(m: Record<string, unknown>) => void>(() => {})
  handlers.current = m => {
    const kind = String(m.type).slice(P.length)
    if (kind === 'ready') {
      post({ type: 'mode', on: true, write: hostRef.current.canWrite })
      const at = latest.current.sel
      if (at) post({ type: 'select', block: at.block, id: at.id })
      if (scrollY.current) post({ type: 'scroll-to', y: scrollY.current })
      if (flash.current) {
        post({ type: 'flash', ...flash.current })
        flash.current = null
      }
    } else if (kind === 'select' && typeof m.block === 'string') {
      const id = typeof m.id === 'string' ? m.id : null
      if (m.shift) pick(m.block, id, true)
      else setSel({ block: m.block, id, ...(typeof m.pic === 'string' ? { pic: m.pic } : {}) })
    }
    else if (kind === 'ops' && typeof m.block === 'string' && Array.isArray(m.ops)) {
      // Typed in place: the canvas shows it already. Refused (it changed since), the reload puts the page right.
      // Rich text comes as the new children only: the element's tag, props and marks are the live tree's.
      const ops = m.rich === true ? mergeRich(treeAt(m.block), m.ops as DesignOp[]) : (m.ops as DesignOp[])
      if (!hostRef.current.canWrite || !ops || !update(s => editSection(s, m.block as string, ops))) setFrameKey(k => k + 1)
    } else if (kind === 'applied' && typeof m.seq === 'number') {
      const want = seq.current.sent.get(m.seq)
      seq.current.sent.delete(m.seq)
      if (want !== undefined && (!Array.isArray(m.ops) || m.ops.length < want)) requestReload()
    } else if (kind === 'scroll' && typeof m.y === 'number') scrollY.current = m.y
    else if (kind === 'measured' && typeof m.req === 'number') measures.current.wait.get(m.req)?.(m as unknown as Measured)
    else if (kind === 'placed' && typeof m.block === 'string' && typeof m.id === 'string' && m.rect && typeof m.rect === 'object' && hostRef.current.canWrite) {
      // Dragged on the canvas: its height counts once resized, or when it already had one.
      const r = m.rect as Required<FreeRect>
      const tree = treeAt(m.block)
      const had = tree ? layerAt(tree, m.id, bp)?.rect.height !== undefined : false
      placeLayer(m.block, m.id, { left: r.left, top: r.top, width: r.width, ...(m.sized || had ? { height: r.height } : {}) }, true)
    }
    else if (kind === 'rotated' && typeof m.block === 'string' && typeof m.id === 'string' && typeof m.deg === 'number' && hostRef.current.canWrite) rotateLayer(m.block, m.id, m.deg)
    else if (kind === 'key') {
      if (m.action === 'undo' || m.action === 'redo') step(m.action)
      if (m.action === 'escape') {
        setSel(null)
        post({ type: 'select', block: null })
      }
      if (m.action === 'group') void groupSelection()
      if (m.action === 'ungroup') void ungroupSelection()
      if (m.action === 'copy') copySelection(false)
      if (m.action === 'cut') copySelection(true)
      if (m.action === 'paste') pasteSelection()
      if (m.action === 'duplicate') duplicateSelection()
      if ((m.action === 'nudge' || m.action === 'resize') && typeof m.dx === 'number' && typeof m.dy === 'number') shiftSelection(m.dx, m.dy, m.action === 'resize')
      const at = latest.current.sel
      if (m.action === 'delete' && at && hostRef.current.canWrite) {
        if (at.id) deleteSelection()
        // A classic block is one piece: Delete takes it whole (undoable), unless the page needs it.
        else if (!treeAt(at.block)) deleteSection(at.block)
      }
    }
  }
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (typeof e.data?.type !== 'string' || !e.data.type.startsWith(P)) return
      const sized = sizeFrames.current.findIndex(f => !!f && e.source === f.contentWindow)
      if (sized >= 0) return sizeHandler.current(sized, e.data)
      if (!frame.current || e.source !== frame.current.contentWindow) return
      handlers.current(e.data)
    }
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t?.closest('input, textarea, select, [contenteditable]')) return
      const mod = e.metaKey || e.ctrlKey
      if (!mod && (e.key === 'Delete' || e.key === 'Backspace') && t?.closest('[data-site-editor]') && !t.closest('[role="combobox"]')) {
        e.preventDefault()
        return handlers.current({ type: `${P}key`, action: 'delete' })
      }
      // Arrow keys with nothing focused move the selection's free layers (alt resizes), as on the canvas.
      const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
      if (!mod && arrow && t === document.body && latest.current.sel?.id) {
        e.preventDefault()
        const k = e.shiftKey ? 5 : 1
        return handlers.current({ type: `${P}key`, action: e.altKey ? 'resize' : 'nudge', dx: arrow[0] * k, dy: arrow[1] * k })
      }
      if (!mod) return
      const k = e.key.toLowerCase()
      if (k === 'z' || k === 'y') {
        e.preventDefault()
        handlers.current({ type: `${P}key`, action: k === 'y' || e.shiftKey ? 'redo' : 'undo' })
        return
      }
      // Copy and cut leave a text selection alone.
      const action = k === 'g' ? (e.shiftKey ? 'ungroup' : 'group') : k === 'd' ? 'duplicate' : k === 'v' ? 'paste' : (k === 'c' || k === 'x') && !window.getSelection()?.toString() ? (k === 'c' ? 'copy' : 'cut') : null
      if (action && latest.current.sel?.id) {
        e.preventDefault()
        handlers.current({ type: `${P}key`, action })
      }
    }
    window.addEventListener('message', onMessage)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('message', onMessage)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  useEffect(() => {
    fieldsRun.current++
  }, [sel?.block, sel?.id])

  const ready = !!state
  const trees = useMemo(() => (state ? currentTrees(state) : {}), [state])
  // The page checked in reading order (contrast, lengths, picture descriptions, headings, free layers).
  const findings = useMemo(() => {
    if (!state) return []
    const name = (id: string) => String(state.doc.blocks[id]?.props?.label || 'Section')
    return critiqueTrees(state.doc.order.filter(id => trees[id]).map(id => ({ block: id, label: name(id), tree: trees[id] })), host.theme ?? DEFAULT_THEME)
  }, [state, trees, host.theme])
  const fixFinding = (f: TreeFinding) => {
    if (!f.fix) return
    if ('shorten' in f.fix) return void elementText(f.block, f.fix.shorten.fieldId, f.fix.shorten.text, 'shorten')
    if (edit(f.block, f.fix.ops)) requestReload()
  }
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setScale(Math.min(1, el.clientWidth / width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ready, width])

  // ── Render ─────────────────────────────────────────────────────────────────────────────────────
  if (failed) return <p className="rounded-xl border border-border-default bg-surface-elevated p-5 text-sm text-foreground-muted">{t('loadFailed')}</p>
  if (!state) return <p className="rounded-xl border border-border-default bg-surface-elevated p-5 text-sm text-foreground-muted">{t('opening')}</p>

  const { doc } = state
  const block = sel ? doc.blocks[sel.block] : undefined
  const tree = sel ? liveTree(state, sel.block) : null
  const label = (id: string) => {
    const b = doc.blocks[id]
    return (typeof b?.props?.label === 'string' && b.props.label) || hostRef.current.blockLabel?.(b?.type ?? '') || b?.type || t('blockFallback')
  }
  const iconBtn = 'p-1.5 rounded-md border border-border-default text-foreground-muted hover:text-foreground disabled:opacity-40'
  const smallBtn = 'inline-flex items-center gap-1 rounded-md border border-border-default px-2 h-7 max-md:h-control text-xs text-foreground-secondary hover:text-foreground disabled:opacity-40'
  const errorText = (message: string) => (ERROR_KEYS.has(message) ? t(`errors.${ERROR_KEYS.get(message)}`) : message)
  const statusText = status.kind === 'pending' ? t('status.unsaved') : status.kind === 'saving' ? t('status.saving') : status.kind === 'saved' ? t('status.saved') : status.kind === 'error' ? errorText(status.message) : ''
  const screenName = (b: Breakpoint) => t(`breakpoints.${b}`)
  const busy = status.kind === 'pending' || status.kind === 'saving'

  return (
    <div className="space-y-3" data-site-editor="">
      <div role="status" aria-live="polite" className="sr-only">
        {announce}
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border-default bg-surface-elevated p-2">
        <p className="px-1 text-sm font-semibold text-foreground">{host.title}</p>
        <span className="rounded-full bg-accent-50 px-2 py-0.5 text-[11px] font-medium text-accent-600">{t('toolbar.betaBadge')}</span>
        <div className="flex gap-1">
          <button type="button" className={iconBtn} disabled={!host.canWrite || !canUndo(state)} onClick={() => step('undo')} aria-label={t('toolbar.undo')} title={t('toolbar.undoHint')}>
            <Undo2 className="w-4 h-4" />
          </button>
          <button type="button" className={iconBtn} disabled={!host.canWrite || !canRedo(state)} onClick={() => step('redo')} aria-label={t('toolbar.redo')} title={t('toolbar.redoHint')}>
            <Redo2 className="w-4 h-4" />
          </button>
        </div>
        <div className="flex w-fit gap-0.5 rounded-lg border border-border-default p-0.5" role="group" aria-label={t('toolbar.screenSize')}>
          {BREAKPOINTS.map(([b, Icon]) => (
            <button
              key={b}
              type="button"
              onClick={() => setBp(b)}
              aria-pressed={bp === b}
              title={t('toolbar.screenSizeHint', { screen: screenName(b), width: String(WIDTH[b]) })}
              className={`inline-flex items-center gap-1 rounded-md px-2 h-7 max-md:h-control text-xs font-medium ${bp === b ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:text-foreground'}`}
            >
              <Icon className="h-3.5 w-3.5" /> {screenName(b)}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setChecking(c => !c)}
          aria-pressed={checking}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 h-control text-xs font-medium ${checking ? 'border-accent-500 text-accent-600' : 'border-border-default text-foreground-secondary hover:text-foreground'}`}
        >
          {t('toolbar.checkPage')}{findings.length ? ` · ${findings.length}` : ''}
        </button>
        <span role="status" className={`text-xs ${status.kind === 'error' ? 'text-red-600' : 'text-foreground-muted'}`}>
          {statusText}
        </span>
        <div className="ms-auto flex gap-2">
          {host.onClose && (
            <button
              type="button"
              onClick={async () => (await flushNow(), hostRef.current.onClose?.())}
              className="inline-flex items-center gap-1.5 px-3 h-9 max-md:h-control text-sm rounded-lg border border-border-default text-foreground-secondary"
            >
              <X className="w-4 h-4" /> {host.closeLabel ?? tc('actions.close')}
            </button>
          )}
          {host.publish && host.canWrite && (
            <button
              type="button"
              disabled={busy || status.kind === 'error'}
              title={busy ? t('toolbar.savingLast') : undefined}
              onClick={async () => (await flushNow(), await hostRef.current.publish?.())}
              className="inline-flex items-center gap-1.5 px-3 h-9 max-md:h-control text-sm font-medium rounded-lg bg-accent-500 text-white disabled:opacity-50"
            >
              <Rocket className="w-4 h-4" /> {t('toolbar.publish')}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[240px_minmax(0,1fr)_320px] gap-3 items-start xl:items-stretch xl:h-[calc(100dvh-8.5rem)] xl:min-h-[34rem]">
        <aside className="rounded-xl border border-border-default bg-surface-elevated p-3 space-y-1 min-w-0 xl:min-h-0 xl:overflow-y-auto [scrollbar-width:thin]">
          <p className="pb-1 text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('layers.title')}</p>
          <Layers
            doc={doc}
            trees={trees}
            sel={sel}
            canWrite={host.canWrite}
            label={label}
            locked={sectionLocked}
            onSelect={pick}
            onMoveSection={(id, to) => {
              if (update(s => editDoc(s, d => moveBlock(d, id, to)))) requestReload()
            }}
            onMoveNode={(id, node, parent, index) => {
              edit(id, [{ op: 'move', id: node, parent, index }])
              requestReload()
            }}
            freeState={(block, id) => {
              const tree = trees[block]
              return !tree || !canFree(tree, id) ? null : layerAt(tree, id, bp) ? 'free' : placedWider(tree, id, bp) ? 'wider' : 'flow'
            }}
            onToggleFree={(block, id) => void toggleFree(block, id)}
            rotation={(block, id) => (trees[block] ? (layerAt(trees[block], id, bp)?.rotate ?? 0) : 0)}
          />
        </aside>

        <div ref={box} className="relative min-w-0 overflow-hidden rounded-xl border border-border-default bg-surface-secondary xl:min-h-0">
          {host.previewUrl ? (
            <div className="flex h-[760px] justify-center overflow-hidden xl:h-full">
              <iframe
                key={frameKey}
                ref={frame}
                title={t('canvas.title')}
                src={host.previewUrl}
                style={{ flexShrink: 0, width, height: `${100 / scale}%`, transform: `scale(${scale})`, transformOrigin: 'top center', border: 0, background: 'white' }}
              />
            </div>
          ) : (
            <p className="p-6 text-sm text-foreground-muted">{t('canvas.loading')}</p>
          )}
          {sizes.running && host.previewUrl && (
            <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden opacity-0">
              {SIZES.map((b, i) => (
                <iframe
                  key={`${sizes.run}:${b}`}
                  ref={el => {
                    sizeFrames.current[i] = el
                  }}
                  src={host.previewUrl!}
                  title={t('canvas.checkTitle', { screen: screenName(b) })}
                  tabIndex={-1}
                  style={{ position: 'absolute', left: 0, top: 0, width: WIDTH[b], height: 900, border: 0 }}
                />
              ))}
            </div>
          )}
        </div>

        <aside className="rounded-xl border border-border-default bg-surface-elevated p-3 space-y-4 min-w-0 xl:min-h-0 xl:overflow-y-auto [scrollbar-width:thin]">
          {checking && (
            <div className="space-y-2 border-b border-border-default pb-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('toolbar.checkPage')}</p>
              <CritiquePanel
                findings={findings}
                canWrite={host.canWrite}
                canShorten={!!host.elementAi}
                busy={aiBusy}
                onShow={f => select(f.block, f.id)}
                onFix={fixFinding}
                sizes={
                  host.previewUrl
                    ? {
                        running: sizes.running,
                        stale: sizes.found !== null && sizes.rev !== state.rev,
                        missing: sizes.missing.map(b => BREAKPOINT_NAME[b]),
                        found:
                          sizes.found?.map((h, i) => {
                            const inTree = trees[h.block]
                            const node = h.id && inTree ? findNode(inTree, h.id)?.node : null
                            return {
                              key: `${h.bp}:${h.block}:${h.id ?? ''}:${i}`,
                              what: node && h.id !== inTree?.id ? t('sizes.nodeInSection', { node: shownNodeName(t, node), section: label(h.block) }) : `"${label(h.block)}"`,
                              screen: `${screenName(h.bp)} (${WIDTH[h.bp]}px)`,
                              show: () => (setBp(h.bp), select(h.block, h.id)),
                            }
                          }) ?? null,
                        run: () => void checkSizes(),
                      }
                    : undefined
                }
              />
            </div>
          )}
          {block && host.canWrite && (
            <div className="space-y-2 border-b border-border-default pb-3">
              <p className="truncate text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('section.heading', { name: label(block.id) })}</p>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className={smallBtn} onClick={addSection}>
                  <Plus className="h-3.5 w-3.5" /> {t('section.addAfter')}
                </button>
                <Select<SlideTemplateId | ''>
                  value=""
                  placeholder={t('section.addSlide')}
                  aria-label={t('section.addSlideAfter')}
                  triggerClassName={smallBtn}
                  options={SLIDE_TEMPLATES.filter(s => host.storeData || s.id !== 'product').map(s => ({
                    value: s.id,
                    label: t(`slideTemplates.${s.id}.label`),
                    hint: t(`slideTemplates.${s.id}.description`),
                  }))}
                  onChange={id => id && addSlide(id)}
                />
                <button type="button" className={smallBtn} aria-label={t('section.duplicate')} disabled={sectionLocked(block.id)} onClick={() => duplicateSection(block.id)}>
                  <Copy className="h-3.5 w-3.5" /> {t('actions.duplicate')}
                </button>
                <button type="button" className={smallBtn} aria-label={t('section.delete')} disabled={sectionLocked(block.id) || doc.order.length <= 1} onClick={() => deleteSection(block.id)}>
                  <Trash2 className="h-3.5 w-3.5" /> {tc('actions.delete')}
                </button>
              </div>
              {!tree && host.convertBlock && isConvertible(block.type) && (
                <button type="button" className={smallBtn} disabled={converting || busy} onClick={() => void convertSection(block.id)}>
                  <Wand2 className="h-3.5 w-3.5" /> {converting ? t('section.converting') : t('section.convert')}
                </button>
              )}
            </div>
          )}
          {sel && tree && host.changeWithAi && host.canWrite && (
            <AiBox
              key={`ai:${sel.block}:${sel.id ?? ''}`}
              target={sel.id && sel.id !== tree.id ? shownNodeName(t, findNode(tree, sel.id)?.node ?? tree) : t('ai.thisSection')}
              note={host.aiNote}
              busy={aiBusy}
              onAsk={instruction => void changeWithAi(sel.block, sel.id, instruction)}
            />
          )}
          {sel && tree && sel.id && sel.more?.length ? (
            <MultiPanel
              count={selIds(sel).length}
              canWrite={host.canWrite}
              free={selIds(sel).every(id => layerAt(tree, id, bp))}
              onGroup={() => void groupSelection()}
              onDuplicate={duplicateSelection}
              onDelete={deleteSelection}
              onCopy={() => copySelection(false)}
              onCut={() => copySelection(true)}
              onPaste={readClip() ? pasteSelection : undefined}
              onAlign={kind => void arrange(kind)}
              onDistribute={axis => void arrange(null, axis)}
            />
          ) : sel && tree && sel.id ? (
            <Inspector
              key={`inspector:${sel.block}:${sel.id}`}
              tree={tree}
              id={sel.id}
              canWrite={host.canWrite}
              onSelect={id => select(sel.block, id)}
              onText={(id, value) => edit(sel.block, [{ op: 'text', id, value }], `text:${id}`)}
              onDone={() => update(endGestures)}
              onAttr={(id, name, value) => edit(sel.block, [{ op: 'attr', id, name, value }])}
              onAdd={kind => addNode(sel.block, kind)}
              onDuplicate={() => duplicateNode(sel.block, sel.id!)}
              onDelete={() => deleteNode(sel.block, sel.id!)}
              onCopy={() => copySelection(false)}
              onCut={() => copySelection(true)}
              onPaste={readClip() ? pasteSelection : undefined}
              onUngroup={canUngroup(tree, sel.id) ? () => void ungroupSelection() : undefined}
              renderImagePicker={host.renderImagePicker}
              onPicture={(id, url, more) => setPicture(sel.block, id, url, more)}
              dataPicture={sel.pic && host.canWrite ? host.renderDataPicture?.(sel.pic) : undefined}
              ai={
                host.elementAi
                  ? {
                      busy: aiBusy,
                      text: (fieldId, current, action, language) => void elementText(sel.block, fieldId, current, action, language),
                      picture: () => void elementPicture(sel.block, sel.id!),
                    }
                  : undefined
              }
            >
              {layerAt(tree, sel.id, bp) && (
                <FreePanel
                  key={`${bp}:${JSON.stringify(layerAt(tree, sel.id, bp))}`}
                  layer={layerAt(tree, sel.id, bp)!}
                  bp={bp}
                  canWrite={host.canWrite}
                  onRect={rect => placeLayer(sel.block, sel.id!, rect)}
                  onRestack={dir => restackLayer(sel.block, sel.id!, dir)}
                  onFlow={() => void toggleFree(sel.block, sel.id!)}
                  onRotate={deg => rotateLayer(sel.block, sel.id!, deg)}
                  onAlign={kind => void arrange(kind)}
                />
              )}
              {!layerAt(tree, sel.id, bp) && canFree(tree, sel.id) && (
                <div className="space-y-1.5">
                  {placedWider(tree, sel.id, bp) && (
                    <p className="text-[11px] text-foreground-muted">
                      {t('freePlacement.placedWider', { placed: screenName(placedWider(tree, sel.id, bp)!), screen: screenName(bp) })}
                    </p>
                  )}
                  {host.canWrite && (
                    <button type="button" className={smallBtn} onClick={() => void toggleFree(sel.block, sel.id!)} title={t('freePlacement.buttonTitle')}>
                      <Move className="h-3.5 w-3.5" /> {placedWider(tree, sel.id, bp) ? t('freePlacement.placeToo', { screen: screenName(bp) }) : t('freePlacement.title')}
                    </button>
                  )}
                </div>
              )}
              {sel.id === tree.id && tree.t === 'el' && (
                <SlidePanel
                  tree={tree}
                  bp={bp}
                  canWrite={host.canWrite}
                  onAspect={aspect => slideEdit(sel.block, slideAspectOps(tree, aspect))}
                  onFlow={() => slideEdit(sel.block, unslideOps(tree))}
                  onMake={() => slideEdit(sel.block, makeSlideOps(tree))}
                />
              )}
              {styleable(tree, sel.id) !== null && (
                <StylePanel key={bp} className={styleable(tree, sel.id) ?? ''} bp={bp} theme={host.theme} canWrite={host.canWrite} onChange={(prop, value) => style(sel.block, sel.id!, prop, value)} />
              )}
            </Inspector>
          ) : block && !tree ? (
            <div className="space-y-3">
              <p className="text-xs text-foreground-muted">
                {host.renderBlockFields ? t('panel.classicWithFields') : t('panel.classic')}{' '}
                {host.convertBlock && isConvertible(block.type) ? t('panel.convertHint') : t('panel.redesignHint')}
              </p>
              {host.renderBlockFields ? (
                host.renderBlockFields({ block, canWrite: host.canWrite, onChange: next => classicFields(block.id, next) })
              ) : (
                <p className="text-sm font-semibold text-foreground">{label(block.id)}</p>
              )}
            </div>
          ) : block ? (
            <p className="text-sm text-foreground-muted">{t('panel.selectElement')}</p>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-foreground-muted">{t('panel.clickAnything')}</p>
              {host.canWrite && (
                <button type="button" className={smallBtn} onClick={addSection}>
                  <Plus className="h-3.5 w-3.5" /> {t('section.add')}
                </button>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}

/** An element's own classes when the panel can change them (written out, not worked out from data); null otherwise. */
function styleable(tree: CodeNode, id: string): string | null {
  const node = findNode(tree, id)?.node
  if (!node || !isTagNode(node) || node.ro) return null
  const cls = node.props.className
  if (!cls) return ''
  return cls.k === 'lit' && typeof cls.v === 'string' ? cls.v : null
}
