'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { Badge, btnGhost, btnPrimary, inputCls, useActionToast, type Tone } from '@/components/admin/kit'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { waApi } from './api'
import type { T } from './BusinessHeader'

interface Profile {
  about?: string
  address?: string
  description?: string
  email?: string
  vertical?: string
  websites?: string[]
  profile_picture_url?: string
}
interface NameState {
  verified_name?: string
  name_status?: string
  new_display_name?: string
  new_name_status?: string
}
interface CatalogRef {
  id: string
  name?: string
}
interface Commerce {
  connected: CatalogRef[]
  settings: { is_cart_enabled?: boolean; is_catalog_visible?: boolean }
  suggested: { id: string; name: string } | null
  available: CatalogRef[]
}

// Meta can answer without some fields; never render a missing list.
const asCommerce = (d?: Partial<Commerce>): Commerce => ({ connected: d?.connected ?? [], settings: d?.settings ?? {}, suggested: d?.suggested ?? null, available: d?.available ?? [] })

// i18n-keys: admin.customers.waApp.vertical.*
const verticalName = (t: T, code: string) => {
  const key = `waApp.vertical.${code}`
  return t.has(key) ? t(key) : code
}
const nameTone = (s?: string): Tone => (s === 'APPROVED' || s === 'AVAILABLE_WITHOUT_REVIEW' ? 'green' : s === 'PENDING_REVIEW' ? 'amber' : s === 'DECLINED' || s === 'EXPIRED' ? 'red' : 'muted')
// i18n-keys: admin.customers.waApp.nameStatus.*
const label = (t: T, s?: string) => {
  if (!s) return '-'
  const key = `waApp.nameStatus.${s.toLowerCase()}`
  return t.has(key) ? t(key) : s.toLowerCase().replace(/_/g, ' ')
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-border-default px-4 py-4">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {hint && <p className="mt-0.5 text-xs text-foreground-muted">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

function Field({ id, label: text, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs text-foreground-muted" htmlFor={id}>{text}</label>
      <div className="mt-1">{children}</div>
      {hint && <p className="mt-1 text-xs text-foreground-muted">{hint}</p>}
    </div>
  )
}

/** Public business profile and display name of the linked number (what the WhatsApp Business app used to edit). */
export function BusinessProfileBlock({ owner: isOwner }: { owner: boolean }) {
  const canWrite = useCanWrite('whatsapp')
  const owner = isOwner && canWrite
  const toast = useActionToast()
  const t = useTranslations('admin.customers')
  const [profile, setProfile] = useState<Profile | null>(null)
  const [name, setName] = useState<NameState>({})
  const [verticals, setVerticals] = useState<string[]>([])
  const [draft, setDraft] = useState<Profile>({})
  const [newName, setNewName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<null | 'save' | 'photo' | 'name'>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const apply = (p: Profile) => {
    setProfile(p)
    setDraft({ ...p, websites: [...(p.websites ?? []), '', ''].slice(0, 2) })
  }

  useEffect(() => {
    let live = true
    void waApi('profile').then(r => {
      if (!live) return
      if (!r.ok) return void setError(r.error)
      apply(r.data.profile ?? {})
      setName(r.data.name ?? {})
      setVerticals(r.data.verticals ?? [])
    })
    return () => {
      live = false
    }
  }, [])

  const set = (k: keyof Profile, v: string) => setDraft(d => ({ ...d, [k]: v }))
  const setSite = (i: number, v: string) => setDraft(d => ({ ...d, websites: (d.websites ?? ['', '']).map((w, j) => (j === i ? v : w)) }))
  const about = (draft.about ?? '').trim()
  const valid = about.length >= 1 && about.length <= 139

  const save = async () => {
    setBusy('save')
    const r = await waApi('profile', 'PATCH', {
      about,
      description: (draft.description ?? '').trim(),
      address: (draft.address ?? '').trim(),
      email: (draft.email ?? '').trim(),
      vertical: draft.vertical ?? '',
      websites: (draft.websites ?? []).map(w => w.trim()).filter(Boolean),
    })
    setBusy(null)
    if (!r.ok) return void toast.error(r.error ?? t('waApp.profile.saveFailed'))
    apply(r.data.profile ?? {})
    toast.success(t('waApp.profile.saved'))
  }

  const upload = async (file: File | undefined) => {
    if (!file) return
    setBusy('photo')
    const form = new FormData()
    form.set('file', file)
    const res = await fetch('/api/admin/whatsapp/profile/photo', { method: 'POST', body: form, cache: 'no-store' }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    setBusy(null)
    if (fileRef.current) fileRef.current.value = ''
    if (!res?.ok) return void toast.error(data?.error ?? t('waApp.profile.photoFailed'))
    apply(data.profile ?? {})
    toast.success(t('waApp.profile.photoSaved'))
  }

  const requestName = async () => {
    setBusy('name')
    const r = await waApi('profile/name', 'POST', { name: newName.trim() })
    setBusy(null)
    if (!r.ok) return void toast.error(r.error ?? t('waApp.profile.nameFailed'))
    setName(r.data.name ?? {})
    setNewName('')
    toast.success(t('waApp.profile.nameSent'))
  }

  if (error) return <Section title={t('waApp.profile.title')}><p className="text-sm text-foreground-muted [overflow-wrap:anywhere]">{error}</p></Section>
  if (!profile) return <Section title={t('waApp.profile.title')}><Loader2 className="h-4 w-4 animate-spin text-foreground-muted" /></Section>

  const disabled = !owner || !!busy
  const pending = name.new_display_name && name.new_name_status ? name : null
  return (
    <>
      <Section title={t('waApp.profile.title')} hint={t('waApp.profile.hint')}>
        <div className="flex items-center gap-3">
          {profile.profile_picture_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profile.profile_picture_url} alt={t('waApp.profile.photo')} className="h-16 w-16 rounded-full border border-border-default object-cover" />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-full border border-border-default bg-surface-secondary text-xs text-foreground-muted">{t('waApp.profile.noPhoto')}</div>
          )}
          <div>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png" className="hidden" onChange={e => void upload(e.target.files?.[0])} />
            <button type="button" className={btnGhost} disabled={disabled} onClick={() => fileRef.current?.click()}>
              {busy === 'photo' && <Loader2 className="h-4 w-4 animate-spin" />} {t('waApp.profile.changePhoto')}
            </button>
            <p className="mt-1 text-xs text-foreground-muted">{t('waApp.profile.photoHint')}</p>
          </div>
        </div>

        <div className="mt-4 space-y-4">
          <Field id="wa-about" label={t('waApp.profile.about', { n: about.length })}>
            <AIEnrichButton fieldLabel={t('waApp.profile.about', { n: about.length })} value={draft.about ?? ''} onChange={v => set('about', v)} scope="customers:write" format="plain" write maxLength={139} context={`The About line of the store's WhatsApp Business profile, shown under its name. One short line. Business description: ${draft.description ?? ''}`}>
              <input id="wa-about" className={`${inputCls} pe-9`} maxLength={139} value={draft.about ?? ''} disabled={disabled} onChange={e => set('about', e.target.value)} />
            </AIEnrichButton>
          </Field>
          <Field id="wa-desc" label={t('waApp.profile.description', { n: (draft.description ?? '').length })}>
            <AIEnrichButton fieldLabel={t('waApp.profile.description', { n: (draft.description ?? '').length })} value={draft.description ?? ''} onChange={v => set('description', v)} scope="customers:write" format="plain" multiline write maxLength={512} context={`The business description on the store's WhatsApp Business profile: what the store sells and why customers can trust it. About line: ${draft.about ?? ''}`}>
              <textarea id="wa-desc" className={`${inputCls} min-h-24 py-2`} maxLength={512} value={draft.description ?? ''} disabled={disabled} onChange={e => set('description', e.target.value)} />
            </AIEnrichButton>
          </Field>
          <Field id="wa-address" label={t('waApp.profile.address')}>
            <input id="wa-address" className={inputCls} maxLength={256} value={draft.address ?? ''} disabled={disabled} onChange={e => set('address', e.target.value)} />
          </Field>
          <Field id="wa-email" label={t('waApp.profile.email')}>
            <input id="wa-email" type="email" className={inputCls} maxLength={128} value={draft.email ?? ''} disabled={disabled} onChange={e => set('email', e.target.value)} />
          </Field>
          {[0, 1].map(i => (
            <Field key={i} id={`wa-site-${i}`} label={t('waApp.profile.website', { n: i + 1 })}>
              {/* i18n-ignore: URL scheme */}
              <input id={`wa-site-${i}`} className={inputCls} placeholder="https://" maxLength={256} value={draft.websites?.[i] ?? ''} disabled={disabled} onChange={e => setSite(i, e.target.value)} />
            </Field>
          ))}
          <Field id="wa-vertical" label={t('waApp.profile.category')}>
            <AdminSelect
              ariaLabel={t('waApp.profile.category')}
              value={draft.vertical ?? ''}
              disabled={disabled}
              onChange={v => set('vertical', v)}
              options={[{ value: '', label: t('waApp.profile.notSet') }, ...verticals.map(v => ({ value: v, label: verticalName(t, v) }))]}
            />
          </Field>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className={btnPrimary} disabled={disabled || !valid} onClick={save}>{busy === 'save' ? t('waApp.saving') : t('waApp.profile.save')}</button>
          {!owner && <span className="text-xs text-foreground-muted">{t('waApp.ownerOnly')}</span>}
        </div>
      </Section>

      <Section title={t('waApp.profile.displayName')} hint={t('waApp.profile.displayNameHint')}>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-foreground">{name.verified_name ?? '-'}</span>
          <Badge tone={nameTone(name.name_status)}>{label(t, name.name_status)}</Badge>
        </div>
        {pending && (
          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-foreground">
            {t('waApp.profile.requested', { name: pending.new_display_name ?? '' })} <Badge tone={nameTone(pending.new_name_status)}>{label(t, pending.new_name_status)}</Badge>
          </p>
        )}
        {owner && (
          <div className="mt-3 flex max-w-sm items-end gap-2">
            <div className="min-w-0 flex-1">
              <Field id="wa-new-name" label={t('waApp.profile.newName')}>
                <input id="wa-new-name" className={inputCls} maxLength={200} value={newName} disabled={!!busy} onChange={e => setNewName(e.target.value)} />
              </Field>
            </div>
            <button type="button" className={btnGhost} disabled={!!busy || newName.trim().length < 3} onClick={requestName}>{busy === 'name' ? t('waApp.profile.sending') : t('waApp.profile.request')}</button>
          </div>
        )}
        <p className="mt-2 text-xs text-foreground-muted">{t('waApp.profile.nameNote')}</p>
      </Section>
    </>
  )
}

/** Meta commerce catalog on the number's WhatsApp account, with the catalog and cart switches. */
export function CatalogBlock({ owner: isOwner }: { owner: boolean }) {
  const canWrite = useCanWrite('whatsapp')
  const owner = isOwner && canWrite
  const toast = useActionToast()
  const t = useTranslations('admin.customers')
  const [data, setData] = useState<Commerce | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [pick, setPick] = useState('')

  useEffect(() => {
    let live = true
    void waApi('commerce').then(r => {
      if (!live) return
      if (!r.ok) return void setError(r.error)
      setData(asCommerce(r.data))
    })
    return () => {
      live = false
    }
  }, [])

  const call = async (method: 'POST' | 'DELETE' | 'PATCH', body: object, done: string) => {
    setBusy(true)
    const r = await waApi('commerce', method, body)
    setBusy(false)
    if (!r.ok) return void toast.error(r.error ?? t('waApp.catalog.refused'))
    setData(asCommerce(r.data))
    toast.success(done)
  }

  if (error) return <Section title={t('waApp.catalog.title')}><p className="text-sm text-foreground-muted [overflow-wrap:anywhere]">{error}</p></Section>
  if (!data) return <Section title={t('waApp.catalog.title')}><Loader2 className="h-4 w-4 animate-spin text-foreground-muted" /></Section>

  const connectedIds = new Set(data.connected.map(c => c.id))
  const options = [...(data.suggested ? [{ id: data.suggested.id, name: t('waApp.catalog.socialPosts', { name: data.suggested.name }) }] : []), ...data.available.filter(c => c.id !== data.suggested?.id)]
    .filter(c => !connectedIds.has(c.id))
  const chosen = pick || options[0]?.id || ''
  const hasCatalog = data.connected.length > 0

  return (
    <Section title={t('waApp.catalog.title')} hint={t('waApp.catalog.hint')}>
      {hasCatalog ? (
        <ul className="space-y-2">
          {data.connected.map(c => (
            <li key={c.id} className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 break-words text-foreground">{c.name ?? c.id}</span>
              {owner && <button type="button" className={btnGhost} disabled={busy} onClick={() => call('DELETE', { catalogId: c.id }, t('waApp.catalog.disconnected'))}>{t('waApp.settings.disconnect')}</button>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-foreground-muted">{t('waApp.catalog.none')}</p>
      )}

      {owner && !hasCatalog && (
        <div className="mt-3 max-w-sm space-y-2">
          {options.length > 0 ? (
            <AdminSelect ariaLabel={t('waApp.catalog.toConnect')} value={chosen} disabled={busy} onChange={setPick} options={options.map(c => ({ value: c.id, label: c.name ?? c.id }))} />
          ) : (
            <Field id="wa-catalog-id" label={t('waApp.catalog.id')}>
              <input id="wa-catalog-id" className={`${inputCls} tabular-nums`} inputMode="numeric" value={pick} disabled={busy} onChange={e => setPick(e.target.value.replace(/\D/g, ''))} />
            </Field>
          )}
          <button type="button" className={btnPrimary} disabled={busy || !chosen} onClick={() => call('POST', { catalogId: chosen }, t('waApp.catalog.connected'))}>{busy ? t('waApp.catalog.connecting') : t('waApp.catalog.connect')}</button>
        </div>
      )}

      <div className="mt-4 space-y-3">
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={!!data.settings.is_catalog_visible} disabled={!owner || busy || !hasCatalog} onChange={e => call('PATCH', { isCatalogVisible: e.target.checked }, e.target.checked ? t('waApp.catalog.visible') : t('waApp.catalog.hidden'))} />
          <span className="min-w-0">
            <span className="block font-medium text-foreground">{t('waApp.catalog.show')}</span>
            <span className="block text-xs text-foreground-muted">{t('waApp.catalog.showHint')}</span>
          </span>
        </label>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={data.settings.is_cart_enabled !== false} disabled={!owner || busy || !hasCatalog} onChange={e => call('PATCH', { isCartEnabled: e.target.checked }, e.target.checked ? t('waApp.catalog.cartOn') : t('waApp.catalog.cartOff'))} />
          <span className="min-w-0">
            <span className="block font-medium text-foreground">{t('waApp.catalog.cart')}</span>
            <span className="block text-xs text-foreground-muted">{t('waApp.catalog.cartHint')}</span>
          </span>
        </label>
      </div>
      {!owner && <p className="mt-3 text-xs text-foreground-muted">{t('waApp.catalog.ownerOnly')}</p>}
    </Section>
  )
}
