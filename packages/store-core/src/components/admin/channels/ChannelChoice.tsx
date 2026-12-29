'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { useBulkRun, type BulkRun, type RunResult } from '@/components/admin/kit/bulk-run'
import { api } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { useActionToast } from '@/components/admin/kit/toast'
import Toggle from '@/components/ui/Toggle'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { productChannel, type ProductChannel } from '@/lib/channels/product-channels'
import type { ChoiceResult, Moved, UnitRef } from '@/lib/channels/product-choice'
import type { ChannelProduct } from '@/lib/channels/product-list'
import type { Reach, SendOutcome } from '@/lib/channels/product-send'

// Putting products on a sales channel and taking them off it: the question before something that is there goes, what
// came of it in a toast, and "Send now". For the channel's product list and the product's own page alike. Many products
// at once (chooseMany, sendMany) go with a run: its progress, then a line with what came of it (kit/bulk-run.tsx).

/** Products, options, or every product a list's filters match, with what the choices of just now `moved` out of them. */
export type Picked = { ids: string[] } | { units: UnitRef[] } | { filter: string; moved?: Moved[] }

/** What of it is at the channel, in products; with a `name` it is a single one, in options. */
export interface Standing {
  name?: string
  there: number
  /** Stored and shipped by the channel. */
  theirs: number
}

export function standingOf(p: ChannelProduct): Standing {
  const there = (p.states.live ?? 0) + (p.states.sent ?? 0)
  return { name: p.name, there, theirs: Math.min(there, p.theirs - p.kept) }
}

type Sent = { products: number; started?: boolean; failed?: number } & Partial<SendOutcome>
type Answer<T> = { ok: true; data: T } | { ok: false; error?: string }
/** Products, or every product a list's filters match. */
type Many = Exclude<Picked, { units: UnitRef[] }>

/** Products a send takes in one request: the route answers when they are there. */
const PART = 50
/** How a send of many ended: `whole` when all went (or the server took them all); otherwise how many of the products, in
 *  the order given, went before a Stop or a refusal, so the rest can stay picked. */
export interface ManyOutcome {
  whole: boolean
  done: number
}
const NOTHING: ManyOutcome = { whole: false, done: 0 }
interface Asking {
  standing: Standing & { products?: number }
  answer: (go: { remove: boolean } | null) => void
}

const cancelCls = 'control-md border border-border-default text-foreground hover:bg-surface-secondary'

/** A counted text's values: `count` picks the form, `shown` is the number as people read it. */
export function useCounted() {
  const f = useStoreFormatters()
  return (count: number) => ({ count, shown: f.number(count) })
}

/** When what is chosen now goes to the channel. */
export const nextStep = (channel: ProductChannel, reach: Reach) =>
  !reach.connected ? 'connect' : productChannel(channel).auto ? 'push' : reach.sends ? 'send' : 'export'

export interface ChannelChoice {
  /** May this person change what the channel lists? */
  canWrite: boolean
  /** Resolves to false when it was called off or refused. */
  choose: (what: Picked, listed: boolean, known?: Standing) => Promise<boolean>
  send: (what: Picked | { batch: string }, remove?: boolean) => Promise<boolean>
  /** Many products, with the run's progress and line instead of a toast. */
  chooseMany: (what: Many, listed: boolean, count: number) => Promise<boolean>
  sendMany: (what: Many | { batch: string }, remove?: boolean) => Promise<ManyOutcome>
  /** Render it with RunLine. */
  run: BulkRun
  /** The question; render it. */
  dialog: ReactNode
}

export function useChannelChoice(channel: ProductChannel, reach: Reach | null, onChanged: (batch?: string) => void): ChannelChoice {
  const t = useTranslations('admin.marketing.channelProducts')
  const tk = useTranslations('admin.kit')
  const counted = useCounted()
  const toast = useActionToast()
  const run = useBulkRun()
  const [asking, setAsking] = useState<Asking | null>(null)
  const { name, off, silent, writeScope } = productChannel(channel)
  const canWrite = useCanWrite(writeScope)

  async function call<T>(json: Record<string, unknown>): Promise<Answer<T>> {
    const r = await api<T>(`/api/admin/channels/${channel}/products`, { method: 'POST', json }).catch(() => null)
    return r?.ok ? { ok: true, data: r.data } : { ok: false, error: r?.data.error }
  }

  async function post<T>(json: Record<string, unknown>): Promise<T | null> {
    const r = await call<T>(json)
    if (r.ok) return r.data
    toast.result({ ok: false, error: r.error })
    return null
  }

  const ask = (standing: Asking['standing']) =>
    new Promise<{ remove: boolean } | null>(resolve =>
      setAsking({
        standing,
        answer: go => {
          setAsking(null)
          resolve(go)
        },
      })
    )

  const send: ChannelChoice['send'] = async (what, remove) => {
    // The channel's answers can take a while.
    const slow = setTimeout(() => toast.info(t('done.sending', { channel: name })), 800)
    const r = await post<Sent>({ action: 'send', ...what, ...(remove ? { remove } : {}) })
    clearTimeout(slow)
    if (!r) return false
    onChanged()
    if (r.started) {
      toast.info(t('done.started', counted(r.products)))
      return true
    }
    const done = [r.sent && t('done.sent', { ...counted(r.sent), channel: name }), r.off && t('done.gone', counted(r.off))].filter(Boolean).join(' ')
    const [first] = r.problems ?? []
    if (r.failed && first) {
      const text = t('done.failed', { ...counted(r.failed), reason: `${first.sku}: ${first.error}` })
      if (done) toast.warning(done, { sub: text })
      else toast.error(text)
    } else toast.success(done || t('done.upToDate', { channel: name }), r.theirs ? { sub: t('theirs', { ...counted(r.theirs), channel: name }) } : undefined)
    return true
  }

  // i18n-keys: admin.marketing.channelProducts.next.*
  // i18n-keys: admin.marketing.channelProducts.off.*
  const choose: ChannelChoice['choose'] = async (what, listed, known) => {
    const going = listed ? { there: false, remove: false } : await takeOff(what, known)
    if (!going) return false
    const { there, remove } = going
    const r = await post<ChoiceResult>({ action: 'choose', listed, ...what })
    if (!r) return false
    onChanged(r.changed ? r.batch : undefined)
    if (!r.changed) {
      toast.info(t('done.same'))
      return true
    }
    if (remove) return send({ batch: r.batch }, remove).then(() => true)
    const side = listed ? 'on' : 'off'
    const text = known?.name ? t(`done.${side}One`, { product: known.name, channel: name }) : t(`done.${side}`, { ...counted(r.changed), channel: name })
    const sendable = reach && (listed ? reach.sends : reach.takesOff && (there || silent))
    toast.success(text, {
      sub: listed ? (reach ? t(`next.${nextStep(channel, reach)}`) : undefined) : there ? t(`off.${off}`) : undefined,
      action: sendable ? { label: t('sendNow'), onClick: () => void send({ batch: r.batch }) } : undefined,
    })
    return true
  }

  /** Whether to take products off, after the question when some of them are on sale there; null when called off. */
  async function takeOff(what: Picked, known?: Standing): Promise<{ there: boolean; remove: boolean } | null> {
    const standing = known ?? (await post<Standing & { products: number }>({ action: 'choose', listed: false, preview: true, ...what }))
    if (!standing) return null
    const there = standing.there + standing.theirs > 0
    const go = there ? await ask(standing) : { remove: false }
    return go && { there, remove: go.remove }
  }

  const failed = (error?: string) => {
    run.finish({ tone: 'error', lines: [error || tk('actions.failed')] })
    return false
  }

  const sendMany: ChannelChoice['sendMany'] = async (what, remove) => {
    run.begin(t('done.sending', { channel: name }))
    const opts = remove ? { remove } : {}
    let ids: string[]
    if ('ids' in what) ids = what.ids
    else {
      const r = await call<{ ids: string[]; more: number }>({ action: 'ids', ...what })
      if (!r.ok) {
        failed(r.error)
        return NOTHING
      }
      ids = r.data.ids
      if (r.data.more) {
        // More than one run takes: the server sends them after its answer, as it always did.
        const all = await call<Sent>({ action: 'send', ...what, ...opts })
        if (!all.ok) {
          failed(all.error)
          return NOTHING
        }
        onChanged()
        run.finish({ tone: 'success', lines: [t('done.started', counted(all.data.products))] })
        return { whole: true, done: all.data.products }
      }
    }
    const sum = { sent: 0, off: 0, theirs: 0, failed: 0, problems: [] as SendOutcome['problems'] }
    let error: string | undefined
    const out = await run.parts(ids, PART, async part => {
      const r = await call<Sent>({ action: 'send', ids: part, ...opts })
      if (!r.ok) {
        error = r.error || tk('actions.failed')
        return false
      }
      sum.sent += r.data.sent ?? 0
      sum.off += r.data.off ?? 0
      sum.theirs += r.data.theirs ?? 0
      sum.failed += r.data.failed ?? 0
      sum.problems.push(...(r.data.problems ?? []))
      return true
    })
    onChanged()
    const cut = out.stopped || !!error
    const went = sum.sent + sum.off > 0
    const lines = [
      sum.sent && t('done.sent', { ...counted(sum.sent), channel: name }),
      sum.off && t('done.gone', counted(sum.off)),
      !went && !sum.failed && !cut && t('done.upToDate', { channel: name }),
      sum.theirs && t('theirs', { ...counted(sum.theirs), channel: name }),
      sum.failed && t('run.failed', counted(sum.failed)),
    ].filter((x): x is string => !!x)
    const of = { done: counted(out.done).shown, total: counted(ids.length).shown }
    if (cut) lines.push(error ? tk('listTools.run.broke', { ...of, reason: error }) : tk('listTools.run.stopped', of))
    const tone: RunResult['tone'] = !went && (error || sum.failed) ? 'error' : sum.failed || cut ? 'warning' : 'success'
    run.finish({ tone, lines, problems: sum.problems.map(p => ({ label: p.sku, reason: p.error })), problemCount: sum.failed })
    return { whole: !cut, done: out.done }
  }

  const chooseMany: ChannelChoice['chooseMany'] = async (what, listed, count) => {
    const going = listed ? { there: false, remove: false } : await takeOff(what)
    if (!going) return false
    run.begin(t(listed ? 'run.choosingOn' : 'run.choosingOff', { ...counted(count), channel: name }))
    const r = await call<ChoiceResult & { held?: number }>({ action: 'choose', listed, ...what })
    if (!r.ok) return failed(r.error)
    const { changed, batch, held = 0 } = r.data
    onChanged(changed ? batch : undefined)
    if (changed && going.remove) return (await sendMany({ batch }, true)).whole
    const lines = [changed ? t(listed ? 'done.on' : 'done.off', { ...counted(changed), channel: name }) : t('done.same')]
    if (held) lines.push(t('run.held', { ...counted(held), channel: name }))
    const next = !changed ? null : listed ? reach && t(`next.${nextStep(channel, reach)}`) : going.there && t(`off.${off}`)
    if (next) lines.push(next)
    const sendable = changed && reach && (listed ? reach.sends : reach.takesOff && (going.there || silent))
    run.finish({
      tone: held ? 'warning' : 'success',
      lines,
      action: sendable ? { label: t('sendNow'), onClick: () => void sendMany({ batch }) } : undefined,
    })
    return true
  }

  return {
    canWrite,
    choose,
    send,
    chooseMany,
    sendMany,
    run,
    dialog: asking && <TakeOffDialog channel={channel} standing={asking.standing} atOnce={!!reach?.takesOff} onAnswer={asking.answer} />,
  }
}

/** The question before something that is at the channel is taken off it. */
function TakeOffDialog({ channel, standing, atOnce, onAnswer }: { channel: ProductChannel; standing: Asking['standing']; atOnce: boolean; onAnswer: Asking['answer'] }) {
  const t = useTranslations('admin.marketing.channelProducts')
  const tc = useTranslations('common')
  const counted = useCounted()
  const [remove, setRemove] = useState(false)
  const { name, off } = productChannel(channel)
  const { there, theirs, name: one, products = 1 } = standing
  // What the channel stores itself stays on sale there, whatever we send.
  const ours = there > theirs
  return (
    <Dialog
      open
      onClose={() => onAnswer(null)}
      title={one ? t('question.titleOne', { product: one, channel: name }) : t('question.title', { ...counted(products), channel: name })}
      footer={
        <>
          <button type="button" onClick={() => onAnswer(null)} className={cancelCls}>
            {tc('actions.cancel')}
          </button>
          <button type="button" onClick={() => onAnswer({ remove })} className="control-md bg-red-600 font-medium text-white hover:bg-red-700">
            {t('pick.off', { channel: name })}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-foreground-secondary">
        {there > 0 && <p className="font-medium text-foreground">{one ? t('question.thereOne', { channel: name }) : t('question.there', { ...counted(there), channel: name })}</p>}
        {ours && (
          <p>
            {t(`off.${off}`)} {atOnce && t('question.atOnce')}
          </p>
        )}
        {theirs > 0 && <p>{one && there === 1 ? t('theirsOne', { channel: name }) : t(one ? 'theirsOptions' : 'theirs', { ...counted(theirs), channel: name })}</p>}
        <p>{t('question.after')}</p>
        {channel === 'amazon' && ours && atOnce && (
          <label className="flex min-h-control items-start gap-2 rounded-lg border border-border-default p-3">
            <input type="checkbox" checked={remove} onChange={e => setRemove(e.target.checked)} className="mt-0.5 shrink-0" />
            <span>
              <span className="block font-medium text-foreground">{t('question.remove', { channel: name })}</span>
              <span className="mt-0.5 block text-xs text-foreground-muted">{t('question.removeHint')}</span>
            </span>
          </label>
        )}
      </div>
    </Dialog>
  )
}

/** Whether products added to the store are chosen for the channel by themselves. */
export function NewProductsDialog({
  channel,
  reach,
  rule,
  undecided,
  onClose,
  onSaved,
}: {
  channel: ProductChannel
  reach: Reach
  rule: 'list' | 'wait'
  /** Products nobody has decided about: they follow the rule. */
  undecided: number
  onClose: () => void
  onSaved: () => void
}) {
  const t = useTranslations('admin.marketing.channelProducts')
  const tc = useTranslations('common')
  const counted = useCounted()
  const toast = useActionToast()
  const [on, setOn] = useState(rule === 'list')
  const [busy, setBusy] = useState(false)
  const { name } = productChannel(channel)

  async function save() {
    setBusy(true)
    const r = await api(`/api/admin/channels/${channel}/products`, { method: 'POST', json: { action: 'rule', rule: on ? 'list' : 'wait' } }).catch(() => null)
    setBusy(false)
    if (!r?.ok) return toast.result({ ok: false, error: r?.data.error })
    toast.success(tc('status.saved'))
    onSaved()
    onClose()
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('rule.title')}
      description={t('on', { channel: name })}
      footer={
        <>
          <button type="button" onClick={onClose} className={cancelCls}>
            {tc('actions.cancel')}
          </button>
          <button type="button" onClick={() => void save()} disabled={busy || on === (rule === 'list')} className="control-md bg-accent-500 font-medium text-white hover:bg-accent-600 disabled:opacity-50">
            {tc('actions.save')}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-foreground-secondary">
        <div className="flex min-h-control items-center">
          <Toggle checked={on} onChange={setOn} label={t('rule.toggle')} />
        </div>
        <p>{on ? `${t('rule.on', { channel: name })} ${t(`next.${nextStep(channel, reach)}`)}` : t('rule.off')}</p>
        {on && rule === 'wait' && undecided > 0 && <p className="font-medium text-amber-700 dark:text-amber-400">{t('rule.undecided', counted(undecided))}</p>}
      </div>
    </Dialog>
  )
}
