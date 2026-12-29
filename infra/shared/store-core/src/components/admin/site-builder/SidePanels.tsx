'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { FONT_CHOICES, STYLE_CHOICES, emptyDoc, isPageKey, normalizeTheme, type Block, type BlockCategory, type PageDoc, type PageRef, type SiteTemplate, type ThemeStyle, type ThemeTokens } from '@jeffi/site-blocks'
import { INPUT_CLASS, Select } from '@/components/admin/homepage/editors/fields'
import { isSectionBlock, siteRegistry } from '@/lib/site/blocks'
import { THEME_PACK_PREFIX, THEME_PALETTES, THEME_STYLES, themeIdOf, themeStyle, themeTokens, type ThemeAvailable, type ThemePalette, type ThemeStyleId } from '@/lib/site/themes/catalog'
import { blockText, useLibraryDrag, type NewItem, type Translator } from './BlockList'
import AdminThemeToggle from './AdminThemeToggle'
import { PanelSkeleton, WorkCard } from './SiteBuilderLoading'
import IconButton from '@/components/ui/IconButton'
import { Trash2 } from 'lucide-react'
import { brandContrast } from '@/lib/a11y/contrast'

// The library's groups, in the order shown.
const CATEGORIES: BlockCategory[] = ['structure', 'content', 'commerce', 'interactive', 'page', 'business']

/** A built-in template in the admin's language; the owner's saved ones as written. */
// i18n-keys: admin.core.siteBuilder.builtIn.*
function templateWords(t: Translator, tpl: SiteTemplate) {
  const [kind, id = ''] = tpl.id.split(':')
  const key = `siteBuilder.builtIn.${kind}.${id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())}`
  return {
    name: t.has(`${key}.name`) ? t(`${key}.name`) : tpl.name,
    description: t.has(`${key}.description`) ? t(`${key}.description`) : tpl.description,
  }
}

/** A library entry: a click adds it after the selected block; with `draggable`, it also drags into the block list. */
function Entry({ item, draggable, disabled, onClick, className, children }: { item: NewItem; draggable: boolean; disabled: boolean; onClick: () => void; className: string; children: ReactNode }) {
  const t = useTranslations('admin.core')
  const drag = useLibraryDrag(item, disabled || !draggable)
  // A drag dropped back on the entry is not a click.
  const endedAt = useRef(0)
  useEffect(() => {
    if (!drag.isDragging) endedAt.current = Date.now()
  }, [drag.isDragging])
  return (
    <button
      ref={drag.ref}
      type="button"
      disabled={disabled}
      onClick={() => Date.now() - endedAt.current > 300 && onClick()}
      onPointerDown={drag.onPointerDown}
      className={`${className} ${draggable && !disabled ? 'cursor-grab touch-none' : ''} ${drag.isDragging ? 'opacity-50' : ''}`}
      title={draggable && !disabled ? t('siteBuilder.library.entryTitle') : undefined}
    >
      {children}
    </button>
  )
}

/** Blocks this page can have, grouped; a singleton already on the page or a type outside the plan is disabled. */
export function BlockLibrary({
  pageRef,
  doc,
  planTypes,
  onAdd,
  saved = [],
  onAddSaved,
  onDeleteSaved,
  draggable = false,
}: {
  pageRef: Pick<PageRef, 'audience' | 'surface' | 'page'>
  doc: PageDoc
  planTypes: string[] | null
  onAdd: (type: string) => void
  /** Blocks the owner saved ("My blocks"); offered where their type may go. */
  saved?: SiteTemplate[]
  onAddSaved?: (block: Block) => void
  onDeleteSaved?: (tpl: SiteTemplate) => void
  /** Entries also drag into the editor's block list (inside its DndContext). */
  draggable?: boolean
}) {
  const t = useTranslations('admin.core')
  const [q, setQ] = useState('')
  const used = new Set(Object.values(doc.blocks).map(b => b.type))
  const match = (text: string) => !q || text.toLowerCase().includes(q.toLowerCase())
  // A custom block starts from the AI or from My blocks, not empty.
  const defs = siteRegistry
    .allowedOn(pageRef)
    .filter(d => d.type !== 'composed' && match(`${d.label} ${d.description ?? ''} ${blockText(t, d.type, 'name')} ${blockText(t, d.type, 'description')}`))
  const allowed = new Set(siteRegistry.allowedOn(pageRef).map(d => d.type))
  const mine = saved
    .filter(tpl => tpl.kind === 'block')
    .map(tpl => ({ tpl, block: Object.values(tpl.pages[0]?.doc.blocks ?? {})[0] as Block | undefined }))
    .filter((x): x is { tpl: SiteTemplate; block: Block } => !!x.block && allowed.has(x.block.type) && match(x.tpl.name))
  // i18n-keys: admin.core.siteBuilder.library.categories.*
  const groups = CATEGORIES
    .map(cat => ({ label: t(`siteBuilder.library.categories.${cat}`), defs: defs.filter(d => d.category === cat) }))
    .filter(g => g.defs.length)
  return (
    <div className="space-y-3">
      <input className={INPUT_CLASS} placeholder={t('siteBuilder.library.search')} value={q} onChange={e => setQ(e.target.value)} />
      {mine.length > 0 && onAddSaved && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{t('siteBuilder.library.mine')}</p>
          {mine.map(({ tpl, block }) => (
            <div key={tpl.id} className="flex items-stretch gap-1">
              <Entry
                item={{ kind: 'new', type: block.type, label: tpl.name, saved: block }}
                draggable={draggable}
                disabled={false}
                onClick={() => onAddSaved(block)}
                className="flex-1 min-w-0 text-start rounded-lg border border-border-default px-3 py-2 hover:border-accent-500"
              >
                <span className="block text-sm font-medium text-foreground truncate" title={tpl.name}>{tpl.name}</span>
                <span className="block text-xs text-foreground-muted">{t('siteBuilder.library.savedBlock')}</span>
              </Entry>
              {onDeleteSaved && (
                <button type="button" onClick={() => onDeleteSaved(tpl)} className="px-2 rounded-lg border border-border-default text-xs text-foreground-muted hover:text-red-600" aria-label={t('siteBuilder.library.deleteSaved', { name: tpl.name })}>
                  ×
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {groups.map(g => (
        <div key={g.label} className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{g.label}</p>
          {g.defs.map(d => {
            const why = d.singleton && used.has(d.type) ? t('siteBuilder.library.onPage') : planTypes && isSectionBlock(d.type) && !planTypes.includes(d.type) ? t('siteBuilder.library.notInPlan') : null
            const name = blockText(t, d.type, 'name')
            const description = blockText(t, d.type, 'description')
            return (
              <Entry
                key={d.type}
                item={{ kind: 'new', type: d.type, label: name }}
                draggable={draggable}
                disabled={!!why}
                onClick={() => onAdd(d.type)}
                className="w-full text-start rounded-lg border border-border-default px-3 py-2 hover:border-accent-500 disabled:opacity-50 disabled:hover:border-border-default"
              >
                <span className="block text-sm font-medium text-foreground">{name}</span>
                <span className="block text-xs text-foreground-muted line-clamp-2" title={why ?? description}>{why ?? description}</span>
              </Entry>
            )
          })}
        </div>
      ))}
    </div>
  )
}

// The style tokens; "As built" leaves the token unset, so those pages keep their own look.
const STYLE_FIELDS: (keyof ThemeStyle)[] = ['buttonShape', 'cardStyle', 'inputStyle', 'headingCase', 'headingTracking', 'shadow']

const pick = <T extends string>(label: string, value: T, options: { value: T; label: string }[], onChange: (v: T) => void, disabled: boolean) => (
  <Select label={label} value={value} options={options} disabled={disabled} onChange={v => onChange(v as T)} />
)

/** The store's (or business portal's) colours, fonts and shape; saved into the draft, live on publish. */
export function ThemePanel({ theme, canWrite, onChange }: { theme: ThemeTokens; canWrite: boolean; onChange: (next: ThemeTokens) => void }) {
  const t = useTranslations('admin.core')
  const set = (patch: Partial<ThemeTokens>) => onChange(normalizeTheme({ ...theme, ...patch }))
  // i18n-keys: admin.core.siteBuilder.theme.fontKinds.*
  const fonts = FONT_CHOICES.map(f => ({ value: f.name, label: t('siteBuilder.theme.font', { name: f.name, kind: t(`siteBuilder.theme.fontKinds.${f.kind}`) }) }))
  return (
    // Bottom room so the floating assistant button never covers the admin-theme switch.
    <div className="space-y-3 pb-16">
      {(['primary', 'accent', 'neutral'] as const).map(k => {
        const contrast = k === 'neutral' ? null : brandContrast(theme[k])
        return (
          <div key={k}>
            <label className="flex items-center justify-between gap-3">
              <span className="text-sm text-foreground capitalize">{k === 'neutral' ? t('siteBuilder.theme.darkTone') : k === 'primary' ? t('siteBuilder.theme.brandColour') : t('siteBuilder.theme.accentColour')}</span>
              <span className="flex items-center gap-2">
                <code className="text-xs text-foreground-muted">{theme[k]}</code>
                <input type="color" disabled={!canWrite} value={theme[k]} onChange={e => set({ [k]: e.target.value })} className="h-8 w-10 rounded border border-border-secondary bg-transparent" />
              </span>
            </label>
            {/* WCAG 1.4.3 / 1.4.11: the storefront moves text and borders in this colour to a readable shade (lib/a11y/brand-css.ts). */}
            {contrast && !contrast.passes && (
              <p role="status" className="mt-1 text-xs text-amber-800 dark:text-amber-300">{t('siteBuilder.theme.lowContrast', { ratio: contrast.ratio.toFixed(1) })}</p>
            )}
          </div>
        )
      })}
      {pick(t('siteBuilder.theme.headingFont'), theme.fontDisplay, fonts, v => set({ fontDisplay: v }), !canWrite)}
      {pick(t('siteBuilder.theme.bodyFont'), theme.fontBody, fonts, v => set({ fontBody: v }), !canWrite)}
      {pick(t('siteBuilder.theme.corners'), theme.radius, [{ value: 'none', label: t('siteBuilder.theme.radius.none') }, { value: 'sm', label: t('siteBuilder.theme.radius.sm') }, { value: 'md', label: t('siteBuilder.theme.radius.md') }, { value: 'lg', label: t('siteBuilder.theme.radius.lg') }, { value: 'full', label: t('siteBuilder.theme.radius.full') }], v => set({ radius: v }), !canWrite)}
      {pick(t('siteBuilder.theme.buttons'), theme.buttonStyle, [{ value: 'solid', label: t('siteBuilder.theme.button.solid') }, { value: 'outline', label: t('siteBuilder.theme.button.outline') }, { value: 'pill', label: t('siteBuilder.theme.button.pill') }], v => set({ buttonStyle: v }), !canWrite)}
      {pick(t('siteBuilder.theme.spacing'), theme.density, [{ value: 'compact', label: t('siteBuilder.theme.density.compact') }, { value: 'comfortable', label: t('siteBuilder.theme.density.comfortable') }, { value: 'airy', label: t('siteBuilder.theme.density.airy') }], v => set({ density: v }), !canWrite)}
      <p className="pt-2 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{t('siteBuilder.theme.otherPages')}</p>
      {/* i18n-keys: admin.core.siteBuilder.theme.styleFields.* */}
      {/* i18n-keys: admin.core.siteBuilder.theme.styleOptions.* */}
      {STYLE_FIELDS.map(key => (
        <Select
          key={key}
          label={t(`siteBuilder.theme.styleFields.${key}`)}
          value={theme[key] ?? 'auto'}
          options={[{ value: 'auto', label: t('siteBuilder.theme.asBuilt') }, ...STYLE_CHOICES[key].map(v => ({ value: v, label: t(`siteBuilder.theme.styleOptions.${key}.${v}`) }))]}
          disabled={!canWrite}
          onChange={v => set({ [key]: v === 'auto' ? undefined : v } as Partial<ThemeStyle>)}
        />
      ))}
      <p className="text-xs text-foreground-muted">{t('siteBuilder.theme.appliesNote')}</p>
      <AdminThemeToggle />
    </div>
  )
}

/** A ready-made theme as a site pack: the editor applies it by id (drafts/[id]/pack); its pages here only count them. */
const themePack = (style: ThemeStyleId, p: ThemePalette, keys: string[], words: { name: string; description: string }): SiteTemplate => ({
  id: `${THEME_PACK_PREFIX}${themeIdOf(style, p.id)}`,
  ...words,
  kind: 'site',
  pages: keys.filter(isPageKey).map(page => ({ audience: 'store' as const, surface: 'web' as const, page, doc: emptyDoc() })),
  theme: themeTokens(style, p),
})

/** The ready-made themes (lib/site/themes): every page of a style in the palette picked, into the draft like a site pack. */
function ThemePacks({ themes, canWrite, onApplyPack }: { themes: ThemeAvailable; canWrite: boolean; onApplyPack: (tpl: SiteTemplate) => void }) {
  const t = useTranslations('admin.core')
  const styles = THEME_STYLES.filter(s => themes[s])
  if (!styles.length) return null
  // i18n-keys: admin.core.siteBuilder.uiStyles.*
  const styleWord = (s: ThemeStyleId, part: 'name' | 'blurb') => (t.has(`siteBuilder.uiStyles.${s}.${part}`) ? t(`siteBuilder.uiStyles.${s}.${part}`) : themeStyle(s)[part])
  return (
    <div className="space-y-2">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{t('siteBuilder.templates.readyMade')}</p>
      {styles.map(s => (
        <div key={s} className="rounded-lg border border-border-default p-3 space-y-2">
          <div>
            <p className="text-sm font-medium text-foreground">{styleWord(s, 'name')}</p>
            <p className="text-xs text-foreground-muted">
              {t('siteBuilder.templates.themeMeta', { blurb: styleWord(s, 'blurb'), pages: themes[s]!.pages })}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {THEME_PALETTES[s].map(p => (
              <button
                key={p.id}
                type="button"
                disabled={!canWrite}
                title={p.name}
                aria-label={t('siteBuilder.templates.applyPalette', { name: `${styleWord(s, 'name')} · ${p.name}` })}
                onClick={() => onApplyPack(themePack(s, p, themes[s]!.keys, { name: `${styleWord(s, 'name')} · ${p.name}`, description: styleWord(s, 'blurb') }))}
                className="rounded-full p-0.5 hover:ring-2 hover:ring-accent-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 disabled:opacity-50"
              >
                <span aria-hidden className="block h-6 w-6 rounded-full border border-border-default" style={{ background: `conic-gradient(${p.primary} 0 50%, ${p.accent} 50% 75%, ${p.neutral} 75% 100%)` }} />
              </button>
            ))}
          </div>
        </div>
      ))}
      <p className="text-[11px] text-foreground-muted">{t('siteBuilder.templates.paletteHint')}</p>
    </div>
  )
}

/** Built-in and saved templates for this page, plus "save this page as my template". */
export function TemplatePanel({
  templates,
  pageRef,
  canWrite,
  onApply,
  onSave,
  onDelete,
  onApplyPack,
  hasApp = true,
  work = null,
}: {
  templates: { builtIn: SiteTemplate[]; saved: SiteTemplate[]; themes?: ThemeAvailable } | null
  pageRef: Pick<PageRef, 'audience' | 'surface' | 'page'>
  canWrite: boolean
  onApply: (tpl: SiteTemplate) => void
  onSave: (name: string) => void
  onDelete: (tpl: SiteTemplate) => void
  onApplyPack?: (tpl: SiteTemplate) => void
  /** The store has a mobile app; templates for the app layout are offered only then. */
  hasApp?: boolean
  /** A theme or pack is being applied: shown at the top while the controls wait. */
  work?: { title: string; step: string } | null
}) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const [name, setName] = useState('')
  const fits = (tpl: SiteTemplate) => tpl.kind === 'page' && tpl.pages.some(p => p.page === pageRef.page && (hasApp || p.surface !== 'app'))
  const packs = (templates?.builtIn ?? []).filter(tpl => tpl.kind === 'site' && tpl.pages.some(p => p.audience === pageRef.audience && (hasApp || p.surface !== 'app')))
  const list = useMemo(
    () => [...(templates?.saved ?? []).map(tpl => ({ tpl, saved: true })), ...(templates?.builtIn ?? []).map(tpl => ({ tpl, saved: false }))].filter(x => fits(x.tpl)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [templates, pageRef.page]
  )
  if (!templates) return <PanelSkeleton cards={4} label={t('siteBuilder.templates.loading')} />
  return (
    <div className="space-y-3">
      {work && <WorkCard {...work} />}
      {templates.themes && onApplyPack && pageRef.audience === 'store' && <ThemePacks themes={templates.themes} canWrite={canWrite && !work} onApplyPack={onApplyPack} />}
      {packs.length > 0 && (
        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{t('siteBuilder.templates.wholeSite')}</p>
          {packs.map(tpl => {
            const words = templateWords(t, tpl)
            return (
              <div key={tpl.id} className="rounded-lg border border-border-default p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-foreground">{words.name}</p>
                  <span className="flex gap-1" aria-hidden>
                    {[tpl.theme?.primary, tpl.theme?.accent, tpl.theme?.neutral].filter(Boolean).map((c, i) => (
                      <span key={i} className="h-4 w-4 rounded-full border border-border-default" style={{ background: c }} />
                    ))}
                  </span>
                </div>
                <p className="text-xs text-foreground-muted">{words.description}</p>
                {tpl.theme?.fontDisplay && <p className="text-[11px] text-foreground-muted">{t('siteBuilder.templates.fonts', { display: tpl.theme.fontDisplay, body: tpl.theme.fontBody ?? '' })}</p>}
                {canWrite && onApplyPack && (
                  <button type="button" disabled={!!work} className="text-xs font-medium text-accent-600 disabled:opacity-50" onClick={() => onApplyPack({ ...tpl, ...words })}>
                    {t('siteBuilder.templates.applySite', { count: new Set(tpl.pages.map(p => p.page)).size })}
                  </button>
                )}
              </div>
            )
          })}
          <p className="text-[11px] font-semibold uppercase tracking-wide text-foreground-muted pt-2">{t('siteBuilder.templates.forPage')}</p>
        </div>
      )}
      {list.length === 0 && <p className="text-sm text-foreground-muted">{t('siteBuilder.templates.none')}</p>}
      {list.map(({ tpl, saved }) => {
        const words = saved ? tpl : templateWords(t, tpl)
        return (
          <div key={tpl.id} className="rounded-lg border border-border-default p-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 break-words text-sm font-medium text-foreground">{words.name}</p>
              <span className="flex shrink-0 items-center gap-1">
                <span className="text-[10px] uppercase tracking-wide text-foreground-muted">{saved ? t('siteBuilder.templates.yours') : t('siteBuilder.templates.builtInTag')}</span>
                {canWrite && saved && <IconButton icon={Trash2} label={tc('actions.delete')} variant="danger" size="sm" onClick={() => onDelete(tpl)} />}
              </span>
            </div>
            {words.description && <p className="text-xs text-foreground-muted">{words.description}</p>}
            {canWrite && (
              <div className="flex gap-3">
                <button type="button" className="text-xs font-medium text-accent-600" onClick={() => onApply(saved ? tpl : { ...tpl, ...words })}>
                  {t('siteBuilder.templates.use')}
                </button>
              </div>
            )}
          </div>
        )
      })}
      {canWrite && (
        <div className="rounded-lg border border-dashed border-border-secondary p-3 space-y-2">
          <p className="text-xs font-medium text-foreground">{t('siteBuilder.templates.saveTitle')}</p>
          <input className={INPUT_CLASS} placeholder={t('siteBuilder.templates.namePlaceholder')} value={name} maxLength={120} onChange={e => setName(e.target.value)} />
          <button
            type="button"
            disabled={name.trim().length < 2}
            className="text-xs font-medium text-accent-600 disabled:opacity-50"
            onClick={() => {
              onSave(name.trim())
              setName('')
            }}
          >
            {t('siteBuilder.templates.save')}
          </button>
        </div>
      )}
    </div>
  )
}
