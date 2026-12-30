'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Blocks, ClipboardCheck, Loader2, MousePointer2, RefreshCw, Sparkles, Wand2 } from 'lucide-react'
import { insertBlock, normalizeTheme, updateBlock, type Block, type PageDoc, type PageKey, type PageRef, type SiteAudience, type ThemeTokens } from '@jeffi/site-blocks'
import { api } from '@/components/admin/kit/core'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { siteRegistry } from '@/lib/site/blocks'
import { UTILITY_SPECS } from '@/lib/site/studio/utility'
import { blockText } from './BlockList'

// Example asks, by id; the chosen one is typed into the box in the admin's language.
const PAGE_IDEAS = ['page.festive', 'page.premium', 'page.bestSellers']
const BLOCK_IDEAS = ['block.punchier', 'block.festive', 'block.carousel']
type Finding = { severity: 'error' | 'warn'; message: string; fixable: boolean }
const NEW_BLOCK_IDEAS = ['newBlock.categoryTiles', 'newBlock.bestSellers', 'newBlock.reviewsCountdown']

// The pages the AI Site Studio designs (lib/site/studio/plan.ts), so "Design this page again" is offered on them.
const STUDIO_PAGES: Record<SiteAudience, PageKey[]> = {
  store: ['announcement', 'header', 'home', 'products', 'category', 'brand', 'search', 'product', 'cart', 'checkout', 'about', 'contact', 'categories', 'brands', 'footer', 'card', ...UTILITY_SPECS.map(s => s.page)],
  business: ['home', 'catalog'],
}
const studioDesigns = (ref: Pick<PageRef, 'audience' | 'surface' | 'page'>) => ref.surface !== 'app' && STUDIO_PAGES[ref.audience].includes(ref.page)

/** A page being designed again by the AI on the server (SiteBuilderEditor runs it; its result lands in the draft). */
export type PageRedo = { key: string; label: string; status: 'running' | 'done' | 'failed'; message?: string }

/**
 * Ask the AI to build this page, or to correct the block picked with the arrow tool (it also gets what was pointed at).
 * The proposal is applied as an ordinary edit: Undo reverts it, and nothing is live until publish.
 */
export default function AiPanel({
  doc,
  pageRef,
  block,
  pointed,
  picking,
  onPickMode,
  onApply,
  theme,
  onThemeChange,
  draftId,
  redo,
  onRedo,
}: {
  doc: PageDoc
  pageRef: Pick<PageRef, 'audience' | 'surface' | 'page'>
  block: Block | undefined
  pointed: string | null
  picking: boolean
  onPickMode: () => void
  onApply: (doc: PageDoc, summary: string) => void
  theme?: ThemeTokens | null
  onThemeChange?: (t: ThemeTokens) => void
  /** The draft open: an AI redesign's own brief and direction guide its section changes. */
  draftId?: string | null
  redo?: PageRedo | null
  /** Designs this page again with the AI Site Studio's writer (offered on the pages it designs). */
  onRedo?: () => void
}) {
  const t = useTranslations('admin.core')
  const canWrite = useCanWrite('settings:write')
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState<'block' | 'page' | 'new' | null>(null)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [checking, setChecking] = useState(false)
  const [check, setCheck] = useState<{ findings: Finding[]; fixedNote?: string } | null>(null)
  const label = block ? blockText(t, block.type, 'name') : null
  const composed = block?.type === 'composed'
  const canCompose = !!siteRegistry.get('composed')?.pages?.includes(pageRef.page as never)
  const redoHere = redo?.key === `${pageRef.audience}:${pageRef.page}` ? redo : null

  // A new custom block from the store's own data, after the selected block; or the selected custom block changed.
  async function compose() {
    if (!canWrite) return
    setBusy('new')
    setResult(null)
    const { ok, data } = await api<{ label?: string; summary?: string; tree?: unknown; error?: string }>('/api/admin/site-builder/ai/compose', {
      method: 'POST',
      json: { page: pageRef.page, prompt, ...(composed && block ? { current: { label: block.props.label, tree: block.props.tree }, hint: pointed } : {}) },
    })
    setBusy(null)
    if (!ok || !data.tree) return setResult({ ok: false, text: data.error || t('siteBuilder.ai.buildBlockFailed') })
    const props = { label: data.label ?? 'Custom block', tree: data.tree }
    let next: PageDoc
    if (composed && block) next = updateBlock(doc, block.id, { props })
    else {
      const at = block && doc.order.includes(block.id) ? doc.order.indexOf(block.id) + 1 : doc.order.length
      next = insertBlock(doc, { id: crypto.randomUUID(), type: 'composed', v: 1, props }, at)
    }
    onApply(next, data.summary ?? t('siteBuilder.ai.done'))
    setResult({ ok: true, text: t('siteBuilder.ai.reverts', { summary: data.summary ?? t('siteBuilder.ai.done') }) })
  }

  // A code section is changed the AI Site Studio way (its code rewritten), not field by field.
  async function correctCode(b: Block) {
    setBusy('block')
    setResult(null)
    const { ok, data } = await api<{ source?: string; summary?: string; error?: string }>('/api/admin/site-builder/ai/code', {
      method: 'POST',
      json: { ref: { audience: pageRef.audience, page: pageRef.page }, block: { id: b.id, label: String(b.props.label ?? ''), source: String(b.props.source ?? '') }, instruction: prompt, hint: pointed, draftId },
    })
    setBusy(null)
    if (!ok || !data.source) return setResult({ ok: false, text: data.error || t('siteBuilder.aiChangeFailed') })
    onApply(updateBlock(doc, b.id, { props: { ...b.props, source: data.source } }), data.summary ?? t('siteBuilder.ai.done'))
    setResult({ ok: true, text: t('siteBuilder.code.changed', { summary: data.summary ?? t('siteBuilder.ai.done') }) })
  }

  async function run(mode: 'block' | 'page') {
    if (!canWrite) return
    if (mode === 'block' && composed) return compose()
    if (mode === 'block' && block?.type === 'code_section') return correctCode(block)
    setBusy(mode)
    setResult(null)
    const { ok, data } = await api<{ doc?: PageDoc; summary?: string; error?: string }>('/api/admin/site-builder/ai', {
      method: 'POST',
      json: { ref: pageRef, doc, prompt, ...(mode === 'block' && block ? { blockId: block.id, hint: pointed } : {}) },
    })
    setBusy(null)
    if (!ok || !data.doc) return setResult({ ok: false, text: data.error || t('siteBuilder.aiChangeFailed') })
    onApply(data.doc, data.summary ?? t('siteBuilder.ai.done'))
    setResult({ ok: true, text: t('siteBuilder.ai.reverts', { summary: data.summary ?? t('siteBuilder.ai.done') }) })
  }

  // The critique pass on this page: what customers would see as broken or empty; "Fix" applies what can be fixed.
  async function critique(fix: boolean) {
    setChecking(true)
    const { ok, data } = await api<{ findings?: Finding[]; fixed?: number; doc?: PageDoc | null; theme?: ThemeTokens | null; error?: string }>('/api/admin/site-builder/critique', {
      method: 'POST',
      json: { ref: pageRef, doc, theme, fix },
    })
    setChecking(false)
    if (!ok) return setCheck({ findings: [], fixedNote: data.error || t('siteBuilder.ai.check.failed') })
    if (fix && data.doc) onApply(data.doc, t('siteBuilder.ai.check.fixed', { count: data.fixed ?? 0 }))
    if (fix && data.theme && onThemeChange) onThemeChange(normalizeTheme(data.theme))
    setCheck({ findings: data.findings ?? [], fixedNote: fix ? t('siteBuilder.ai.check.fixedNote', { count: data.fixed ?? 0 }) : undefined })
  }

  const fixable = check?.findings.filter(f => f.fixable).length ?? 0

  return (
    <div className="space-y-3">
      {onRedo && studioDesigns(pageRef) && (
        <div className="rounded-lg border border-border-default p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-foreground">{t('siteBuilder.ai.redo.title')}</p>
            <button
              type="button"
              disabled={!canWrite || redo?.status === 'running'}
              onClick={onRedo}
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-accent-500 px-2 py-1 max-md:min-h-control text-xs font-medium text-white disabled:opacity-50"
            >
              {redoHere?.status === 'running' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              {redoHere?.status === 'running' ? t('siteBuilder.ai.redo.designing') : t('siteBuilder.ai.redo.button')}
            </button>
          </div>
          {redoHere?.status === 'running' ? (
            <p className="text-xs text-foreground-muted">{t('siteBuilder.ai.redo.running')}</p>
          ) : redo?.status === 'running' ? (
            <p className="text-xs text-foreground-muted">{t('siteBuilder.ai.redo.otherRunning', { page: redo.label })}</p>
          ) : redoHere?.status === 'done' ? (
            <p className="text-xs text-foreground-secondary [overflow-wrap:anywhere]">{redoHere.message ? t('siteBuilder.ai.redo.doneWithMessage', { message: redoHere.message }) : t('siteBuilder.ai.redo.done')}</p>
          ) : redoHere?.status === 'failed' ? (
            <p className="text-xs text-red-600 [overflow-wrap:anywhere]">{redoHere.message || t('siteBuilder.ai.redo.failed')}</p>
          ) : (
            <p className="text-xs text-foreground-muted">{t('siteBuilder.ai.redo.idle')}</p>
          )}
        </div>
      )}
      <div className="rounded-lg border border-border-default p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-foreground">{t('siteBuilder.ai.check.title')}</p>
          <div className="flex gap-1.5">
            {fixable > 0 && canWrite && (
              <button type="button" disabled={checking} onClick={() => critique(true)} className="inline-flex items-center gap-1 rounded-md border border-transparent bg-accent-500 px-2 py-1 max-md:min-h-control text-xs font-medium text-white disabled:opacity-50">
                {t('siteBuilder.ai.check.fix', { count: fixable })}
              </button>
            )}
            <button type="button" disabled={checking} onClick={() => critique(false)} className="inline-flex items-center gap-1 rounded-md border border-border-default px-2 py-1 max-md:min-h-control text-xs text-foreground-secondary disabled:opacity-50">
              <ClipboardCheck className="w-3.5 h-3.5" /> {checking ? t('siteBuilder.ai.check.checking') : check ? t('siteBuilder.ai.check.again') : t('siteBuilder.ai.check.run')}
            </button>
          </div>
        </div>
        {!check && <p className="text-xs text-foreground-muted">{t('siteBuilder.ai.check.intro')}</p>}
        {check && check.findings.length === 0 && <p className="text-xs text-foreground-secondary">{t('siteBuilder.ai.check.clean')}</p>}
        {check?.findings.map((f, i) => (
          <p key={i} className="flex gap-1.5 text-xs text-foreground-secondary">
            <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${f.severity === 'error' ? 'bg-red-500' : 'bg-amber-500'}`} />
            <span>
              {f.fixable ? f.message : t('siteBuilder.ai.check.needsYou', { message: f.message })}
            </span>
          </p>
        ))}
        {check?.fixedNote && <p className="text-xs text-foreground-muted">{check.fixedNote}</p>}
      </div>
      <div className="rounded-lg border border-border-default p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-foreground">{block ? t('siteBuilder.ai.target', { name: label ?? '' }) : t('siteBuilder.ai.targetPage')}</p>
          <button
            type="button"
            onClick={onPickMode}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 max-md:min-h-control text-xs ${picking ? 'border border-transparent bg-accent-500 text-white' : 'border border-border-default text-foreground-secondary'}`}
            title={t('siteBuilder.ai.arrowTitle')}
          >
            <MousePointer2 className="w-3.5 h-3.5" /> {picking ? t('siteBuilder.ai.arrowOn') : t('siteBuilder.ai.arrowOff')}
          </button>
        </div>
        {block && pointed && <p className="text-xs text-foreground-muted truncate" title={pointed}>{t('siteBuilder.code.pointedAt', { pointed })}</p>}
        {!block && <p className="text-xs text-foreground-muted">{t('siteBuilder.ai.arrowHint')}</p>}
      </div>
      <textarea
        className="w-full min-h-24 rounded-lg border border-border-secondary bg-surface px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
        placeholder={block ? t('siteBuilder.ai.promptBlock', { name: label ?? '' }) : t('siteBuilder.ai.promptPage')}
        value={prompt}
        maxLength={2000}
        onChange={e => setPrompt(e.target.value)}
      />
      <div className="flex flex-wrap gap-1.5">
        {/* i18n-keys: admin.core.siteBuilder.ai.ideas.* */}
        {(block ? BLOCK_IDEAS : canCompose ? [...PAGE_IDEAS.slice(0, 1), ...NEW_BLOCK_IDEAS] : PAGE_IDEAS).map(id => t(`siteBuilder.ai.ideas.${id}`)).map(i => (
          <button key={i} type="button" onClick={() => setPrompt(i)} className="rounded-full border border-border-default px-2.5 py-1 text-[11px] text-foreground-secondary hover:border-accent-500 max-md:relative max-md:hit-44">
            {i}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {block && (
          <button type="button" disabled={!canWrite || !!busy || prompt.trim().length < 3} onClick={() => run('block')} className="inline-flex items-center gap-1.5 px-3 h-control text-sm font-medium rounded-lg bg-accent-500 text-white disabled:opacity-50">
            <Wand2 className="w-4 h-4" /> {busy === 'block' || (composed && busy === 'new') ? t('siteBuilder.ai.correcting') : t('siteBuilder.ai.correct', { name: label ?? '' })}
          </button>
        )}
        {canCompose && !composed && (
          <button type="button" disabled={!canWrite || !!busy || prompt.trim().length < 3} onClick={compose} className="inline-flex items-center gap-1.5 px-3 h-control whitespace-nowrap text-sm font-medium rounded-lg border border-border-default text-foreground disabled:opacity-50" title={t('siteBuilder.ai.newBlockTitle')}>
            <Blocks className="w-4 h-4" /> {busy === 'new' ? t('siteBuilder.ai.building') : t('siteBuilder.ai.newBlock')}
          </button>
        )}
        <button type="button" disabled={!canWrite || !!busy || prompt.trim().length < 3} onClick={() => run('page')} className={`inline-flex items-center gap-1.5 px-3 h-control text-sm font-medium rounded-lg disabled:opacity-50 ${block ? 'border border-border-default text-foreground' : 'bg-accent-500 text-white'}`}>
          <Sparkles className="w-4 h-4" /> {busy === 'page' ? t('siteBuilder.ai.building') : t('siteBuilder.ai.buildPage')}
        </button>
      </div>
      {result && <p className={`text-xs [overflow-wrap:anywhere] ${result.ok ? 'text-foreground-secondary' : 'text-red-600'}`}>{result.text}</p>}
    </div>
  )
}
