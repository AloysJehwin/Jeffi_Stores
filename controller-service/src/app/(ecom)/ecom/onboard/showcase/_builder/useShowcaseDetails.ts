'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { SHOWCASE_SLUG_RE } from '@/lib/showcase/host'
import type { ClientSite } from '@controller/lib/showcase-builder/site'
import { businessFromForm, canSave, formFromSite, type DetailsForm } from './model'

// The builder's form with autosave for one site: changes are saved a moment after the owner stops typing (on a new
// site the first save with a name and a free address creates its draft), one save at a time; saveNow() flushes before
// moving on. Every call names the site once it exists.

const BASE = '/api/ecom/onboard/showcase'
const DELAY_MS = 1200

export type SlugState = { state: 'idle' | 'checking' | 'ok' } | { state: 'taken'; error: string }

// The page's words and the wishes kept for a custom design are the design step's: the form's copy of them may be old,
// so it never sends them and the server keeps its own.
const formContent = (c: DetailsForm['content']) => Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'words' && k !== 'wishes'))

/**
 * The save request for the form as it stands, or null while it can't be saved. `saved` is the form as last loaded from
 * or saved to the server; an existing site's request carries it as `base`, so the server keeps its own value wherever
 * the owner changed nothing (a write or the call's words that came in since).
 */
export function saveRequest(f: DetailsForm, cur: { site: ClientSite | null; slug: SlugState }, saved: Pick<DetailsForm, 'business' | 'content'>) {
  if (!canSave(f)) return null
  // A new site needs its address to be free; an existing one keeps its own until a free one is chosen.
  const slugOk = cur.slug.state === 'ok'
  if (!cur.site && !slugOk) return null
  const sendContent = f.content !== saved.content || !cur.site
  const base = cur.site ? { base: { business: businessFromForm(saved.business), ...(sendContent ? { content: formContent(saved.content) } : {}) } } : {}
  const body = JSON.stringify({ ...(cur.site ? { siteId: cur.site.id } : {}), ...(slugOk ? { slug: f.slug } : {}), business: businessFromForm(f.business), ...(sendContent ? { content: formContent(f.content) } : {}), ...base })
  return { body, sendContent }
}

/**
 * The form when the server changed the site while the owner has changes not saved yet: those stay, and every field
 * left as it was at the last save takes the server's copy (what "Write it for me" wrote, say).
 */
export function withServerCopy(f: DetailsForm, base: Pick<DetailsForm, 'business' | 'content'>, fresh: DetailsForm): DetailsForm {
  const keep = <T extends object>(mine: T, was: T, theirs: T): T => {
    const out = { ...theirs }
    for (const k of Object.keys(mine) as (keyof T)[]) if (mine[k] !== was[k]) out[k] = mine[k]
    return out
  }
  return { ...f, business: keep(f.business, base.business, fresh.business), content: keep(f.content, base.content, fresh.content) }
}

export async function uploadShowcaseImage(file: File, kind: 'logo' | 'service' | 'work' | 'avatar', siteId?: string | null): Promise<string> {
  const fd = new FormData()
  fd.append('file', file)
  fd.append('kind', kind)
  if (siteId) fd.append('siteId', siteId)
  const res = await fetch(`${BASE}/upload`, { method: 'POST', body: fd })
  const data = await res.json().catch(() => ({}))
  // No message when the server gave none: the caller words it.
  if (!res.ok || typeof data.url !== 'string') throw new Error(data.error || '')
  return data.url
}

/** `onCreated` runs as soon as the first save creates a new site's draft, before anything renders with it. */
export function useShowcaseDetails(initialSite: ClientSite | null, ownerEmail = '', onCreated?: (site: ClientSite) => void) {
  const t = useTranslations('controller.ecom')
  const [form, setFormState] = useState<DetailsForm>(() => formFromSite(initialSite, ownerEmail))
  const [site, setSite] = useState<ClientSite | null>(initialSite)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<{ error: string; field?: string } | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saved, setSaved] = useState(0)
  const [slug, setSlug] = useState<SlugState>({ state: initialSite ? 'ok' : 'idle' })
  const latest = useRef(form)
  latest.current = form
  const unsaved = useRef(dirty)
  unsaved.current = dirty
  const current = useRef({ site, slug })
  current.current = { site, slug }
  const created = useRef(onCreated)
  created.current = onCreated
  const running = useRef<Promise<boolean> | null>(null)
  const again = useRef(false)
  const ownSlug = site?.slug ?? null
  // The content as the server has it: a save sends the content only when the owner changed it since, so editing the
  // details never writes a stale copy over what a design run added meanwhile.
  const savedContent = useRef(form.content)
  // The details as the last save or load left them: what the owner changed since stays when the site is read again.
  const savedBusiness = useRef(form.business)

  /**
   * The site again from the server: a design run fills lists that were empty (starter services and questions, mood
   * pictures), and those come into the form, which would otherwise save its empty ones over them. Lists the owner has
   * filled stay as they are. `whole`, after "Say what to change" or "Write it for me": the form takes the details and
   * content as the server has them, but for the owner's changes not saved yet.
   */
  const refresh = useCallback(async (whole = false) => {
    const id = current.current.site?.id
    if (!id) return
    const data = await fetch(`${BASE}?${new URLSearchParams({ site: id })}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null)
    const next = data?.site as ClientSite | null | undefined
    if (!next) return
    setSite(next)
    if (whole) {
      const fresh = formFromSite(next)
      const base = { business: savedBusiness.current, content: savedContent.current }
      const mine = unsaved.current
      savedContent.current = fresh.content
      savedBusiness.current = fresh.business
      return setFormState(f => (mine ? withServerCopy(f, base, fresh) : { ...fresh, slug: f.slug }))
    }
    setFormState(f => {
      const c = f.content
      const theirs = next.content
      const services = !c.services.length && theirs?.services?.length ? theirs.services : c.services
      const faqs = !c.faqs.length && theirs?.faqs?.length ? theirs.faqs : c.faqs
      const pictures = !c.pictures?.length && theirs?.pictures?.length ? theirs.pictures : c.pictures
      if (services === c.services && faqs === c.faqs && pictures === c.pictures) return f
      const content = { ...c, services, faqs, pictures }
      if (c === savedContent.current) savedContent.current = content
      return { ...f, content }
    })
  }, [])

  const setForm = useCallback((next: DetailsForm | ((f: DetailsForm) => DetailsForm)) => {
    setFormState(f => (typeof next === 'function' ? next(f) : next))
    setDirty(true)
  }, [])

  const saveOnce = useCallback(async (): Promise<boolean> => {
    const f = latest.current
    const req = saveRequest(f, current.current, { business: savedBusiness.current, content: savedContent.current })
    if (!req) return false
    setSaving(true)
    try {
      const res = await fetch(BASE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: req.body })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setSaveError({ error: data.error || t('showcase.save.failed'), field: data.field })
        if (data.field === 'slug') setSlug({ state: 'taken', error: data.error || t('showcase.save.taken') })
        return false
      }
      // A save that follows at once (saveNow's loop) must name the site this one created.
      const isNew = !current.current.site
      current.current = { ...current.current, site: data.site }
      if (isNew) created.current?.(data.site)
      setSite(data.site)
      setSaveError(null)
      if (req.sendContent) savedContent.current = f.content
      savedBusiness.current = f.business
      if (latest.current === f) setDirty(false)
      setSaved(n => n + 1)
      return true
    } catch {
      setSaveError({ error: t('showcase.save.offline') })
      return false
    } finally {
      setSaving(false)
    }
  }, [t])

  /** Saves now (a save in flight saves once more when it ends); true when the form as it stands is saved. */
  const saveNow = useCallback(async (): Promise<boolean> => {
    if (running.current) {
      again.current = true
      return running.current
    }
    const run = (async () => {
      let ok = await saveOnce()
      while (again.current) {
        again.current = false
        ok = await saveOnce()
      }
      return ok
    })()
    running.current = run
    try {
      return await run
    } finally {
      running.current = null
    }
  }, [saveOnce])

  // The address being checked holds a new site's first save back; its answer lets it go.
  useEffect(() => {
    if (!dirty) return
    const timer = setTimeout(() => void saveNow(), DELAY_MS)
    return () => clearTimeout(timer)
  }, [form, dirty, slug.state, saveNow])

  // The address: free, or the owner's own.
  useEffect(() => {
    const s = form.slug
    if (!s) return setSlug({ state: 'idle' })
    if (s === ownSlug) return setSlug({ state: 'ok' })
    if (!SHOWCASE_SLUG_RE.test(s)) return setSlug({ state: 'taken', error: t('showcase.save.slugShape') })
    setSlug({ state: 'checking' })
    let stop = false
    const timer = setTimeout(async () => {
      const id = current.current.site?.id
      const data = await fetch(`${BASE}/slug?${new URLSearchParams({ slug: s, ...(id ? { site: id } : {}) })}`, { cache: 'no-store' })
        .then(r => r.json())
        .catch(() => null)
      if (stop) return
      setSlug(data?.ok ? { state: 'ok' } : { state: 'taken', error: data?.error || t('showcase.save.slugUnchecked') })
    }, 400)
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [form.slug, ownSlug, t])

  // Closing the tab before the autosave runs: the last edit goes out with the page (keepalive), with no "Leave site?"
  // prompt. Not while the first save is still creating the site, which would race it.
  useEffect(() => {
    const flush = () => {
      if (!unsaved.current || (running.current && !current.current.site)) return
      const req = saveRequest(latest.current, current.current, { business: savedBusiness.current, content: savedContent.current })
      if (req) fetch(BASE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: req.body, keepalive: true }).catch(() => {})
    }
    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
  }, [])

  return { form, setForm, site, setSite, saving, saveError, dirty, saved, saveNow, slug, refresh }
}
