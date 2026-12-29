'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Loader2, RotateCcw, Send } from 'lucide-react'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useToast } from '@/contexts/ToastContext'
import { usePhoneWidth } from '@/components/admin/kit/chart-size'
import type { WordKey } from '@/lib/showcase/words'
import type { ShowcaseDesignAction } from '@/lib/site/themes/showcase/state'
import { Card } from '../../../dashboard/_components/Card'
import { Segmented } from '../../../_ui'
import { errorCls, fieldInput, ghostBtn, primaryBtn, secondaryBtn } from '../../ui'
import { studioErrorText } from '../../_studio/api'
import StudioPreview, { DeviceToggle, usePreviewDevice } from '../../_studio/StudioPreview'
import { designGet, designPost, doneText, isBudgetSpent, type DesignState } from './api'
import DesignPicker, { useDesignName } from './DesignPicker'
import SectionRows, { type SectionAction } from './SectionRows'
import WordFields from './WordFields'
import { isAllWritten, undoOf, type TextUndo } from './texts'

// A Showcase's one design step (plan of 29 Dec, order 4): the page at once, with the owner's details and words; other
// designs and colour sets to try on it; each section's other versions, show or hide, moves; the words as fields or by
// clicking them in the preview; "Write it for me" and "Say what to change", the only two that use AI. The same step
// designs a new site (the signup) and a live one (the editor, which keeps it mounted behind its other tabs).
// On a phone the preview is the page at full size, held under the top bar while the choices scroll below it (let go
// while a field is typed in, so the keyboard leaves room), and "Use this design" stays docked at the bottom.

type Tab = 'designs' | 'sections' | 'texts'

const PHONE_FRAME = 'h-[44svh] landscape:h-[85svh]'
const isField = (el: EventTarget) => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement

export default function DesignStep({
  onReady,
  onSiteChanged,
  active = true,
  saved,
  children,
}: {
  /** Whether the page can be published: the worn design shows a section; null while none is worn (an older page). */
  onReady?: (ready: boolean | null) => void
  /** "Say what to change" or "Write it for me" changed the site, perhaps a detail or a picture: the forms read it again. */
  onSiteChanged?: () => void
  /** False while another tab hides the step. */
  active?: boolean
  /** Changes when the details are saved: the step reads its page again the next time it is shown. */
  saved?: number
  /** Below the designs: the custom design offer. */
  children?: ReactNode
}) {
  const t = useTranslations('controller.ecom')
  const nameOf = useDesignName()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [state, setState] = useState<DesignState | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<ShowcaseDesignAction['action'] | null>(null)
  const [tab, setTab] = useState<Tab>('designs')
  const [trying, setTrying] = useState<string | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [focusWord, setFocusWord] = useState<string | null>(null)
  const [wish, setWish] = useState('')
  // The last text change, to take back: one word, or what "Write it for me" wrote.
  const [undo, setUndo] = useState<TextUndo | null>(null)
  const [version, setVersion] = useState(0)
  const [device, setDevice] = usePreviewDevice()
  const [typing, setTyping] = useState(false)
  // The width on a phone screen, null from md up: here only whether the screen is a phone's.
  const [phoneRef, phoneWidth] = usePhoneWidth()
  const phone = phoneWidth != null
  const previewBox = useRef<HTMLDivElement>(null)
  const report = useRef(onReady)
  report.current = onReady
  const changed = useRef(onSiteChanged)
  changed.current = onSiteChanged
  const seen = useRef(saved)

  const show = useCallback((s: DesignState) => {
    setState(s)
    setVersion(v => v + 1)
    report.current?.(s.design ? s.sections.some(x => !x.hidden) : null)
  }, [])

  // On a phone the controls sit under the page: bring the page back into view to show what a tap changed.
  const seePage = () => {
    const el = previewBox.current
    const top = el?.getBoundingClientRect().top ?? 0
    if (el && (top < 0 || top > window.innerHeight / 2)) el.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  const load = useCallback(async () => {
    setLoadErr(null)
    try {
      const s = await designGet()
      show(s.design ? s : await designPost({ action: 'start' }))
    } catch (e) {
      setLoadErr(studioErrorText(t, (e as Error).message))
    }
  }, [show, t])

  useEffect(() => {
    void load()
  }, [load])

  // Details saved behind another tab change what the page shows: it is read again, silently, once the step is back.
  useEffect(() => {
    if (!active || seen.current === saved) return
    seen.current = saved
    designGet().then(show, () => {})
  }, [active, saved, show])

  // A word clicked in this step's preview opens its field.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const frame = previewBox.current?.querySelector('iframe')?.contentWindow
      const d = e.data
      if (!frame || e.source !== frame || e.origin !== window.location.origin || d?.type !== 'studio-preview' || d.event !== 'word' || typeof d.key !== 'string') return
      setTab('texts')
      setFocusWord(d.key)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  async function act(action: ShowcaseDesignAction, undoing = false): Promise<DesignState | null> {
    setBusy(action.action)
    const before = state
    try {
      const s = await designPost(action)
      show(s)
      if (action.action !== 'word') seePage()
      if (!undoing) setUndo(undoOf(action, before, s))
      if (action.action === 'write' && typeof s.wrote === 'number') showToast(t('showcase.design.wrote', { count: s.wrote }), s.wrote ? 'success' : 'info')
      return s
    } catch (e) {
      // Every text is written: they are written again only when the owner says so, and the ones they typed stay.
      if (action.action === 'write' && !action.fresh && isAllWritten(e)) {
        setBusy(null)
        const again = await confirm({ message: t('showcase.design.allWritten'), confirmLabel: t('showcase.design.writeAgain') })
        return again ? await act({ ...action, fresh: true }) : null
      }
      showToast(isBudgetSpent(e) ? t('showcase.design.budgetSpent') : studioErrorText(t, (e as Error).message), 'error')
      return null
    } finally {
      setBusy(null)
    }
  }

  async function undoLast() {
    const back = undo
    if (!back) return
    setUndo(null)
    for (const [key, text] of Object.entries(back) as [WordKey, string][]) if (!(await act({ action: 'word', key, text }, true))) return
  }

  async function takeTried() {
    if (!trying) return
    const same = state?.design && state.designs.find(d => d.id === trying)?.look === state.designs.find(d => d.id === state.design?.id)?.look
    if (await act(same && state?.design ? { action: 'design', design: trying, colours: state.design.colours } : { action: 'design', design: trying })) setTrying(null)
  }

  async function change() {
    const text = wish.trim()
    if (!text) return
    const s = await act({ action: 'change', wish: text })
    if (!s) return
    setWish('')
    if (!s.done) return
    showToast(doneText(t, s.done), s.done.ok ? 'success' : s.done.noted ? 'info' : 'error')
    if (s.done.ok) changed.current?.()
  }

  async function write(notes: string) {
    const text = notes.trim()
    if (await act(text ? { action: 'write', notes: text } : { action: 'write' })) changed.current?.()
  }

  if (loadErr)
    return (
      <Card>
        <p className={`${errorCls} text-sm`}>{loadErr}</p>
        <button type="button" onClick={() => void load()} className={`${secondaryBtn} mt-3`}>
          <RotateCcw className="h-4 w-4" /> {t('showcase.design.retry')}
        </button>
      </Card>
    )

  if (!state)
    return (
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]" aria-busy="true">
        <div className="flex aspect-[4/5] items-center justify-center rounded-[1.25rem] bg-surface-secondary md:aspect-[16/10] max-md:aspect-auto max-md:h-[44svh] max-md:rounded-xl">
          <p className="inline-flex items-center gap-2 text-sm text-foreground-secondary">
            <Loader2 className="h-4 w-4 animate-spin" /> {t('showcase.design.loading')}
          </p>
        </div>
        <div className="hidden h-96 rounded-[1.25rem] bg-surface-secondary lg:block" />
      </div>
    )

  const worn = state.designs.find(d => d.id === state.design?.id)
  const tried = trying ? state.designs.find(d => d.id === trying) : null
  const working = !!busy
  const pin = phone && !typing
  const tryBar = (docked: boolean) => (
    <div className={docked ? 'sticky bottom-0 z-20 -mx-1 flex gap-2 border-t border-border-default bg-surface px-1 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]' : 'sticky bottom-0 z-10 flex gap-2 border-t border-border-default bg-surface pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:static lg:border-0 lg:bg-transparent lg:p-0'}>
      <button type="button" disabled={working} onClick={() => void takeTried()} className={`${primaryBtn} ${docked ? 'flex-1' : ''}`}>
        {busy === 'design' ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {t('showcase.design.use')}
      </button>
      <button type="button" disabled={working} onClick={() => setTrying(null)} className={`${ghostBtn} ${docked ? 'flex-1' : ''}`}>
        {t('showcase.design.keep')}
      </button>
    </div>
  )

  return (
    <div
      ref={phoneRef}
      className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start"
      onFocus={e => setTyping(isField(e.target))}
      onBlur={() => setTyping(false)}
    >
      <div
        ref={previewBox}
        data-pinned={pin ? '' : undefined}
        className={`min-w-0 scroll-mt-4 space-y-3 max-md:scroll-mt-16 max-md:space-y-2 lg:sticky lg:top-24 ${pin ? '-mx-1 bg-surface px-1 pb-3 portrait:sticky portrait:top-14 portrait:z-20 portrait:shadow-[0_12px_12px_-14px_rgb(42_16_22/0.4)]' : ''}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 break-words text-sm text-foreground-secondary max-md:truncate" aria-live="polite">
            {tried ? t('showcase.design.trying', { name: nameOf(tried) }) : worn ? t('showcase.design.wearing', { name: nameOf(worn) }) : null}
          </p>
          <span className="max-md:hidden">
            <DeviceToggle value={device} onChange={setDevice} />
          </span>
        </div>
        <StudioPreview
          sessionId={state.preview.session}
          page={state.preview.page}
          device={device}
          version={version}
          query={tried ? { design: tried.id, ...(tried.look === worn?.look && state.design ? { colours: state.design.colours } : {}) } : undefined}
          picked={picked && !tried ? { page: state.preview.page, blockId: picked, label: '' } : null}
          words={tried || working ? null : state.words}
          phoneFrame={PHONE_FRAME}
          overlay={
            working ? (
              <span className="inline-flex items-center gap-2 rounded-full bg-surface px-3 py-1.5 text-sm shadow">
                <Loader2 className="h-4 w-4 animate-spin" /> {busy === 'write' ? t('showcase.design.writing') : t('showcase.design.changing')}
              </span>
            ) : undefined
          }
        />
        {tried && !phone && tryBar(false)}
      </div>
      <Card className="min-w-0 space-y-4">
        <Segmented<Tab>
          ariaLabel={t('showcase.design.tabsLabel')}
          wrap="fill"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'designs', label: t('showcase.design.tabs.designs') },
            { value: 'sections', label: t('showcase.design.tabs.sections') },
            { value: 'texts', label: t('showcase.design.tabs.texts') },
          ]}
        />
        {tab === 'designs' && (
          <>
            <DesignPicker
              state={state}
              trying={trying}
              busy={working}
              onTry={id => {
                setTrying(id)
                if (id) seePage()
              }}
              onColours={c => state.design && void act({ action: 'design', design: state.design.id, colours: c })}
            />
            {children}
          </>
        )}
        {tab === 'sections' && (
          <SectionRows
            sections={state.sections}
            busy={working || !!tried}
            picked={picked}
            onPick={block => {
              setPicked(block)
              seePage()
            }}
            onAct={(a: SectionAction) => void act(a)}
          />
        )}
        {tab === 'texts' && (
          <WordFields
            state={state}
            onUndo={undo ? () => void undoLast() : undefined}
            busy={working || !!tried}
            writing={busy === 'write'}
            focus={focusWord}
            onFocused={() => setFocusWord(null)}
            onSave={(key: WordKey, text: string) => void act({ action: 'word', key, text })}
            onWrite={notes => void write(notes)}
          />
        )}
        {state.ai && (
          <form
            className="border-t border-border-default pt-4"
            onSubmit={e => {
              e.preventDefault()
              void change()
            }}
          >
            <label htmlFor="design-wish" className="block text-sm font-semibold text-foreground">
              {t('showcase.design.change')}
            </label>
            <p className="mt-1 text-xs text-foreground-secondary">{t('showcase.design.changeHint')}</p>
            <div className="mt-2 flex gap-2">
              <input id="design-wish" type="text" enterKeyHint="send" value={wish} maxLength={500} disabled={working || !!tried} onChange={e => setWish(e.target.value)} placeholder={t('showcase.design.changePlaceholder')} className={`${fieldInput} min-w-0 flex-1`} />
              <button type="submit" disabled={working || !!tried || !wish.trim()} aria-label={t('showcase.design.send')} title={t('showcase.design.send')} className={`${secondaryBtn} shrink-0 px-3`}>
                {busy === 'change' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </div>
          </form>
        )}
      </Card>
      {tried && phone && tryBar(true)}
    </div>
  )
}
