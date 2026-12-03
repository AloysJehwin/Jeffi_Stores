'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { Badge, btnGhost, btnPrimary, inputCls, useActionToast, type Tone } from '@/components/admin/kit'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { waApi } from './api'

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

const VERTICAL_LABELS: Record<string, string> = {
  ALCOHOL: 'Alcohol', APPAREL: 'Clothing and apparel', AUTO: 'Automotive', BEAUTY: 'Beauty, spa and salon', EDU: 'Education', ENTERTAIN: 'Entertainment',
  EVENT_PLAN: 'Event planning', FINANCE: 'Finance and banking', GOVT: 'Public service', GROCERY: 'Food and grocery', HEALTH: 'Medical and health', HOTEL: 'Hotel and lodging',
  NONPROFIT: 'Non-profit', ONLINE_GAMBLING: 'Online gambling', OTC_DRUGS: 'Over-the-counter drugs', OTHER: 'Other', PHYSICAL_GAMBLING: 'Physical gambling',
  PROF_SERVICES: 'Professional services', RESTAURANT: 'Restaurant', RETAIL: 'Shopping and retail', TRAVEL: 'Travel and transportation',
}
const nameTone = (s?: string): Tone => (s === 'APPROVED' || s === 'AVAILABLE_WITHOUT_REVIEW' ? 'green' : s === 'PENDING_REVIEW' ? 'amber' : s === 'DECLINED' || s === 'EXPIRED' ? 'red' : 'muted')
const label = (s?: string) => (s ? s.toLowerCase().replace(/_/g, ' ') : '-')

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
    if (!r.ok) return void toast.error(r.error ?? 'Could not save the profile')
    apply(r.data.profile ?? {})
    toast.success('Business profile saved.')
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
    if (!res?.ok) return void toast.error(data?.error ?? 'Could not upload the photo')
    apply(data.profile ?? {})
    toast.success('Profile photo updated.')
  }

  const requestName = async () => {
    setBusy('name')
    const r = await waApi('profile/name', 'POST', { name: newName.trim() })
    setBusy(null)
    if (!r.ok) return void toast.error(r.error ?? 'Could not request the new name')
    setName(r.data.name ?? {})
    setNewName('')
    toast.success('Name sent to Meta for review.')
  }

  if (error) return <Section title="Business profile"><p className="text-sm text-foreground-muted">{error}</p></Section>
  if (!profile) return <Section title="Business profile"><Loader2 className="h-4 w-4 animate-spin text-foreground-muted" /></Section>

  const disabled = !owner || !!busy
  const pending = name.new_display_name && name.new_name_status ? name : null
  return (
    <>
      <Section title="Business profile" hint="What customers see when they open your WhatsApp profile. WhatsApp review may apply to some changes.">
        <div className="flex items-center gap-3">
          {profile.profile_picture_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profile.profile_picture_url} alt="Profile photo" className="h-16 w-16 rounded-full border border-border-default object-cover" />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-full border border-border-default bg-surface-secondary text-xs text-foreground-muted">No photo</div>
          )}
          <div>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png" className="hidden" onChange={e => void upload(e.target.files?.[0])} />
            <button type="button" className={btnGhost} disabled={disabled} onClick={() => fileRef.current?.click()}>
              {busy === 'photo' && <Loader2 className="h-4 w-4 animate-spin" />} Change photo
            </button>
            <p className="mt-1 text-xs text-foreground-muted">JPEG or PNG, at least 640 × 640 px, under 5 MB.</p>
          </div>
        </div>

        <div className="mt-4 space-y-4">
          <Field id="wa-about" label={`About (${about.length}/139)`}>
            <input id="wa-about" className={inputCls} maxLength={139} value={draft.about ?? ''} disabled={disabled} onChange={e => set('about', e.target.value)} />
          </Field>
          <Field id="wa-desc" label={`Description (${(draft.description ?? '').length}/512)`}>
            <textarea id="wa-desc" className={`${inputCls} min-h-24 py-2`} maxLength={512} value={draft.description ?? ''} disabled={disabled} onChange={e => set('description', e.target.value)} />
          </Field>
          <Field id="wa-address" label="Address">
            <input id="wa-address" className={inputCls} maxLength={256} value={draft.address ?? ''} disabled={disabled} onChange={e => set('address', e.target.value)} />
          </Field>
          <Field id="wa-email" label="Email">
            <input id="wa-email" type="email" className={inputCls} maxLength={128} value={draft.email ?? ''} disabled={disabled} onChange={e => set('email', e.target.value)} />
          </Field>
          {[0, 1].map(i => (
            <Field key={i} id={`wa-site-${i}`} label={`Website ${i + 1}`}>
              <input id={`wa-site-${i}`} className={inputCls} placeholder="https://" maxLength={256} value={draft.websites?.[i] ?? ''} disabled={disabled} onChange={e => setSite(i, e.target.value)} />
            </Field>
          ))}
          <Field id="wa-vertical" label="Category">
            <AdminSelect
              ariaLabel="Category"
              value={draft.vertical ?? ''}
              disabled={disabled}
              onChange={v => set('vertical', v)}
              options={[{ value: '', label: 'Not set' }, ...verticals.map(v => ({ value: v, label: VERTICAL_LABELS[v] ?? v }))]}
            />
          </Field>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className={btnPrimary} disabled={disabled || !valid} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save profile'}</button>
          {!owner && <span className="text-xs text-foreground-muted">Only the store owner can change these.</span>}
        </div>
      </Section>

      <Section title="Display name" hint="The name customers see on your chats. Meta reviews every change, and you can request up to 10 per 30 days.">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-foreground">{name.verified_name ?? '-'}</span>
          <Badge tone={nameTone(name.name_status)}>{label(name.name_status)}</Badge>
        </div>
        {pending && (
          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-foreground">
            Requested: {pending.new_display_name} <Badge tone={nameTone(pending.new_name_status)}>{label(pending.new_name_status)}</Badge>
          </p>
        )}
        {owner && (
          <div className="mt-3 flex max-w-sm items-end gap-2">
            <div className="min-w-0 flex-1">
              <Field id="wa-new-name" label="New display name">
                <input id="wa-new-name" className={inputCls} maxLength={200} value={newName} disabled={!!busy} onChange={e => setNewName(e.target.value)} />
              </Field>
            </div>
            <button type="button" className={btnGhost} disabled={!!busy || newName.trim().length < 3} onClick={requestName}>{busy === 'name' ? 'Sending…' : 'Request'}</button>
          </div>
        )}
        <p className="mt-2 text-xs text-foreground-muted">After Meta approves a new name, the number has to be registered again before it shows; contact support if it still shows the old name.</p>
      </Section>
    </>
  )
}

/** Meta commerce catalog on the number's WhatsApp account, with the catalog and cart switches. */
export function CatalogBlock({ owner: isOwner }: { owner: boolean }) {
  const canWrite = useCanWrite('whatsapp')
  const owner = isOwner && canWrite
  const toast = useActionToast()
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
    if (!r.ok) return void toast.error(r.error ?? 'Meta did not accept that')
    setData(asCommerce(r.data))
    toast.success(done)
  }

  if (error) return <Section title="Catalog"><p className="text-sm text-foreground-muted">{error}</p></Section>
  if (!data) return <Section title="Catalog"><Loader2 className="h-4 w-4 animate-spin text-foreground-muted" /></Section>

  const connectedIds = new Set(data.connected.map(c => c.id))
  const options = [...(data.suggested ? [{ id: data.suggested.id, name: `${data.suggested.name} (Social Posts catalog)` }] : []), ...data.available.filter(c => c.id !== data.suggested?.id)]
    .filter(c => !connectedIds.has(c.id))
  const chosen = pick || options[0]?.id || ''
  const hasCatalog = data.connected.length > 0

  return (
    <Section title="Catalog" hint="Show your products inside the chat. Connect a Meta catalog, then switch it on for your number.">
      {hasCatalog ? (
        <ul className="space-y-2">
          {data.connected.map(c => (
            <li key={c.id} className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 break-words text-foreground">{c.name ?? c.id}</span>
              {owner && <button type="button" className={btnGhost} disabled={busy} onClick={() => call('DELETE', { catalogId: c.id }, 'Catalog disconnected.')}>Disconnect</button>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-foreground-muted">No catalog is connected to this WhatsApp account.</p>
      )}

      {owner && !hasCatalog && (
        <div className="mt-3 max-w-sm space-y-2">
          {options.length > 0 ? (
            <AdminSelect ariaLabel="Catalog to connect" value={chosen} disabled={busy} onChange={setPick} options={options.map(c => ({ value: c.id, label: c.name ?? c.id }))} />
          ) : (
            <Field id="wa-catalog-id" label="Catalog ID (from Meta Commerce Manager)">
              <input id="wa-catalog-id" className={`${inputCls} tabular-nums`} inputMode="numeric" value={pick} disabled={busy} onChange={e => setPick(e.target.value.replace(/\D/g, ''))} />
            </Field>
          )}
          <button type="button" className={btnPrimary} disabled={busy || !chosen} onClick={() => call('POST', { catalogId: chosen }, 'Catalog connected.')}>{busy ? 'Connecting…' : 'Connect catalog'}</button>
        </div>
      )}

      <div className="mt-4 space-y-3">
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={!!data.settings.is_catalog_visible} disabled={!owner || busy || !hasCatalog} onChange={e => call('PATCH', { isCatalogVisible: e.target.checked }, e.target.checked ? 'Catalog is visible to customers.' : 'Catalog hidden.')} />
          <span className="min-w-0">
            <span className="block font-medium text-foreground">Show the catalog on your profile</span>
            <span className="block text-xs text-foreground-muted">Customers see a catalog button in your chat.</span>
          </span>
        </label>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={data.settings.is_cart_enabled !== false} disabled={!owner || busy || !hasCatalog} onChange={e => call('PATCH', { isCartEnabled: e.target.checked }, e.target.checked ? 'Cart turned on.' : 'Cart turned off.')} />
          <span className="min-w-0">
            <span className="block font-medium text-foreground">Let customers add items to a cart</span>
            <span className="block text-xs text-foreground-muted">They can send you the whole cart as one message.</span>
          </span>
        </label>
      </div>
      {!owner && <p className="mt-3 text-xs text-foreground-muted">Only the store owner can change the catalog.</p>}
    </Section>
  )
}
