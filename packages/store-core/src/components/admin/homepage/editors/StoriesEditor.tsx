'use client'

import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import AiCopyButton from '@/components/admin/ai/AiCopyButton'
import IconButton from '@/components/ui/IconButton'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { safeHref, storyGroups } from '@/lib/catalog/homepage-sections'
import { Grid, HeadingFields, Image, LABEL_CLASS, Note, Text, useSectionBinding, type EditorProps } from './fields'
import TileListEditor, { type Tile } from './TileListEditor'

const MAX_GROUPS = 24
const MAX_SLIDES = 12
// `id` rides along as a hidden tile key so the storefront's "seen" state survives edits.
const SLIDE_KEYS = ['id', 'image', 'video', 'caption', 'ctaLabel', 'url', 'seconds']
const BLANK_SLIDE: Tile = { id: '', image: '', video: '', caption: '', ctaLabel: '', url: '', seconds: '' }

const BTN_CLASS =
  'px-2 py-1 max-md:min-h-control text-xs font-medium rounded-md border border-border-secondary bg-surface text-foreground hover:bg-surface-secondary disabled:opacity-40 disabled:cursor-not-allowed'

interface GroupDraft {
  id: string
  title: string
  cover: string
  slides: Tile[]
}

const text = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')

function readGroups(raw: unknown): GroupDraft[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((g): g is Record<string, unknown> => !!g && typeof g === 'object')
    .map(g => ({
      id: text(g.id),
      title: text(g.title),
      cover: text(g.cover),
      slides: (Array.isArray(g.slides) ? g.slides : [])
        .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
        .map(s => Object.fromEntries(SLIDE_KEYS.map(k => [k, text(s[k])]))),
    }))
}

// What gets saved: ids minted for anything new, seconds stored as a clamped number or left out.
function serialize(groups: GroupDraft[]) {
  return groups.map(g => ({
    id: g.id || crypto.randomUUID(),
    title: g.title,
    cover: g.cover,
    slides: g.slides.map(s => {
      const secs = parseFloat(s.seconds)
      return {
        id: s.id || crypto.randomUUID(),
        image: s.image,
        ...(s.video ? { video: s.video } : {}),
        caption: s.caption,
        ctaLabel: s.ctaLabel,
        url: s.url,
        ...(Number.isFinite(secs) ? { seconds: Math.min(15, Math.max(2, secs)) } : {}),
      }
    }),
  }))
}

export default function StoriesEditor(props: EditorProps) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const { section, canWrite } = props
  const b = useSectionBinding(props)
  const confirm = useConfirm()
  const storeName = useStoreConfig().identity.name || 'an online store'
  const groups = readGroups(b.cfg.groups)
  const shown = storyGroups(section).length
  const badLinks = groups.filter(
    g => (g.cover && !safeHref(g.cover)) || g.slides.some(s => [s.image, s.video, s.url].some(v => v && !safeHref(v)))
  ).length

  const commit = (next: GroupDraft[]) => b.saveConfig({ groups: serialize(next) })
  const update = (index: number, patch: Partial<GroupDraft>) =>
    commit(groups.map((g, i) => (i === index ? { ...g, ...patch } : g)))

  const storyName = (g: GroupDraft, i: number) =>
    g.title
      ? t('homepage.editors.stories.storyTitled', { number: i + 1, title: g.title })
      : t('homepage.editors.stories.story', { number: i + 1 })

  async function remove(index: number) {
    const title = t('homepage.editors.stories.removeTitle', { number: index + 1 })
    const message = t('homepage.editors.stories.removeMessage')
    if (!(await confirm({ title, message, confirmLabel: tc('actions.remove'), variant: 'danger' }))) return
    commit(groups.filter((_, j) => j !== index))
  }

  function move(index: number, delta: number) {
    const target = index + delta
    if (target < 0 || target >= groups.length) return
    const next = [...groups]
    const [row] = next.splice(index, 1)
    next.splice(target, 0, row)
    commit(next)
  }

  return (
    <Grid>
      <HeadingFields props={props} eyebrowHint={t('homepage.editors.stories.eyebrowHint')} />

      <div className="sm:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <label className={`${LABEL_CLASS} mb-0`}>{t('homepage.editors.stories.stories')}</label>
          <button
            type="button"
            disabled={!canWrite || groups.length >= MAX_GROUPS}
            onClick={() => commit([...groups, { id: crypto.randomUUID(), title: '', cover: '', slides: [] }])}
            className={BTN_CLASS}
          >
            {t('homepage.editors.stories.add')}
          </button>
        </div>
        <p className="text-[11px] text-foreground-muted mb-2">
          {t('homepage.editors.stories.help', { stories: MAX_GROUPS, slides: MAX_SLIDES })}
        </p>

        {groups.length === 0 && (
          <p className="text-xs text-foreground-muted rounded-lg border border-border-default bg-surface-secondary/40 px-3 py-2">
            {t('homepage.editors.stories.empty')}
          </p>
        )}

        <div className="space-y-3">
          {groups.map((g, i) => (
            <div key={g.id || `group-${i}`} className="rounded-lg border border-border-default bg-surface-secondary/30 p-3">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-semibold text-foreground truncate" title={storyName(g, i)}>
                  {storyName(g, i)}
                </span>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <IconButton icon={ChevronUp} label={t('homepage.tiles.up')} size="sm" disabled={!canWrite || i === 0} onClick={() => move(i, -1)} />
                  <IconButton icon={ChevronDown} label={t('homepage.tiles.down')} size="sm" disabled={!canWrite || i === groups.length - 1} onClick={() => move(i, 1)} />
                  <IconButton icon={Trash2} label={tc('actions.remove')} variant="danger" size="sm" disabled={!canWrite} onClick={() => remove(i)} />
                </div>
              </div>

              <Grid>
                <Text
                  label={t('homepage.editors.shared.title')}
                  aiLabel="Title"
                  value={g.title}
                  disabled={!canWrite}
                  placeholder={t('homepage.editors.stories.titlePlaceholder')}
                  aiContext="The story's short title, shown under its ring."
                  onCommit={v => update(i, { title: v })}
                />
                <Image
                  label={t('homepage.editors.stories.cover')}
                  value={g.cover}
                  size="square"
                  defaultPrompt={g.title}
                  disabled={!canWrite}
                  hint={t('homepage.editors.stories.coverHint')}
                  onCommit={v => update(i, { cover: v })}
                />
                {g.slides.length > 0 && (
                  <AiCopyButton
                    className="sm:col-span-2"
                    label={t('homepage.editors.stories.captionsAi')}
                    scope="settings:write"
                    disabled={!canWrite}
                    context={`Full-screen story slides on the homepage of ${storeName}, ${g.slides.length} in the story "${g.title || 'untitled'}". Captions read as one short sequence.`}
                    defaultBrief={g.title}
                    fields={g.slides.map((_, j) => ({
                      name: `caption_${j + 1}`,
                      label: `Caption for slide ${j + 1}, one short line`,
                      type: 'text' as const,
                    }))}
                    onFill={v =>
                      update(i, {
                        slides: g.slides.map((s, j) => ({ ...s, caption: v[`caption_${j + 1}`] ?? s.caption })),
                      })
                    }
                  />
                )}
                <TileListEditor
                  label={t('homepage.editors.shared.slides')}
                  tiles={g.slides}
                  fields={[
                    {
                      key: 'image',
                      label: t('homepage.editors.stories.imageOrVideo'),
                      kind: 'image',
                      size: ['story', 'portrait'],
                      videoKey: 'video',
                      defaultPrompt: g.title,
                    },
                    { key: 'caption', label: t('homepage.editors.stories.caption'), aiLabel: 'Caption', kind: 'textarea' },
                    {
                      key: 'ctaLabel',
                      label: t('homepage.fields.buttonLabel'),
                      aiLabel: 'Button label',
                      placeholder: t('homepage.editors.shared.shopNow'),
                    },
                    { key: 'url', label: t('homepage.editors.shared.link'), placeholder: t('homepage.editors.shared.linkPlaceholder') },
                    { key: 'seconds', label: t('homepage.editors.stories.seconds'), placeholder: '5' },
                  ]}
                  blank={BLANK_SLIDE}
                  disabled={!canWrite}
                  max={MAX_SLIDES}
                  aiContext={`Story ${i + 1}${g.title ? ` "${g.title}"` : ''}.`}
                  showIcon={false}
                  itemLabel={t('homepage.editors.shared.slide')}
                  onCommit={slides => update(i, { slides })}
                />
              </Grid>
            </div>
          ))}
        </div>
      </div>

      {groups.length > shown && (
        <Note>{t('homepage.editors.stories.notShown', { count: groups.length - shown })}</Note>
      )}
      {badLinks > 0 && (
        <Note>{t('homepage.editors.stories.badLinks', { count: badLinks })}</Note>
      )}
    </Grid>
  )
}
