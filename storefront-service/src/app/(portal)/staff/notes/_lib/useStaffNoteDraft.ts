'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useShopperPrices } from '@/components/visitor/useShopperPrices'
import type { CustomerHit, OrderHit } from '@/lib/shared/customer-notes'
import type { CustomerNote, NoteTag } from '@/lib/shared/customer-notes-shared'
import { ORDER_STATUSES } from '@/lib/orders/status-flow'

export const MAX_FILES = 8

// Tags and order statuses are stored values; their catalog keys are camelCase.
const catalogKey = (value: string) => value.replace(/[-_](\w)/g, (_, c) => c.toUpperCase())

// All state and actions for the staff capture form, shared by the mobile and desktop variants so
// the two layouts never drift in behaviour.
export function useStaffNoteDraft(logoutEndpoint: string) {
  const t = useTranslations('portal.staffNotes')
  const prices = useShopperPrices()
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<CustomerHit[]>([])
  const [searching, setSearching] = useState(false)
  const [customer, setCustomer] = useState<CustomerHit | null>(null)
  const [orders, setOrders] = useState<OrderHit[]>([])
  const [orderId, setOrderId] = useState('')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [shared, setShared] = useState(false)
  const [photos, setPhotos] = useState<File[]>([])
  const [audio, setAudio] = useState<{ blob: Blob; duration: number } | null>(null)
  const [scanning, setScanning] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<{ warnings: string[] } | null>(null)
  const [recentNotes, setRecentNotes] = useState<CustomerNote[]>([])

  useEffect(() => {
    if (customer || query.trim().length < 2) {
      setResults([])
      return
    }
    const timer = setTimeout(async () => {
      setSearching(true)
      try {
        const res = await fetch(`/api/staff/customers/search?q=${encodeURIComponent(query.trim())}`, {
          credentials: 'include',
        })
        if (res.status === 401) {
          router.refresh()
          return
        }
        const data = await res.json().catch(() => ({}))
        setResults(data.customers || [])
      } finally {
        setSearching(false)
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [query, customer, router])

  const loadRecent = useCallback(async (customerId: string) => {
    const res = await fetch(`/api/staff/notes?customerId=${customerId}`, { credentials: 'include' }).catch(() => null)
    if (!res || !res.ok) {
      setRecentNotes([])
      return
    }
    const data = await res.json().catch(() => ({}))
    setRecentNotes(data.notes || [])
  }, [])

  useEffect(() => {
    if (!customer) {
      setOrders([])
      setOrderId('')
      setRecentNotes([])
      return
    }
    fetch(`/api/staff/orders/search?customerId=${customer.id}`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => setOrders(d.orders || []))
      .catch(() => setOrders([]))
    loadRecent(customer.id)
  }, [customer, loadRecent])

  const previews = useMemo(() => photos.map(f => ({ file: f, url: URL.createObjectURL(f) })), [photos])
  useEffect(() => () => previews.forEach(p => URL.revokeObjectURL(p.url)), [previews])

  const selectedOrder = orders.find(o => o.id === orderId) || null

  // i18n-keys: portal.staffNotes.tags.*
  const tagLabel = (tag: NoteTag) => t(`tags.${catalogKey(tag)}`)
  const orderOptions = [
    { value: '', label: t('noOrder') },
    ...orders.map(o => {
      // i18n-keys: portal.staffNotes.orderStatus.*
      const status = ORDER_STATUSES.includes(o.status)
        ? t(`orderStatus.${catalogKey(o.status)}`)
        : o.status.replace(/_/g, ' ')
      const values = { number: o.orderNumber, status, total: prices.plain(o.total) }
      return { value: o.id, label: o.returnRequestId ? t('orderOptionReturn', values) : t('orderOption', values) }
    }),
  ]

  function addPhotos(list: FileList | File[] | null) {
    if (!list) return
    setPhotos(prev => [...prev, ...Array.from(list)].slice(0, MAX_FILES))
  }
  function removePhoto(i: number) {
    setPhotos(prev => prev.filter((_, j) => j !== i))
  }
  function toggleTag(tag: string) {
    setTags(prev => (prev.includes(tag) ? prev.filter(x => x !== tag) : [...prev, tag]))
  }
  function selectCustomer(c: CustomerHit) {
    setCustomer(c)
    setResults([])
  }
  function clearCustomer() {
    setCustomer(null)
    setQuery('')
  }
  function onScanResult(text: string) {
    setScanning(false)
    setCustomer(null)
    setQuery(text)
  }

  function reset(keepCustomer: boolean) {
    setTitle('')
    setBody('')
    setTags([])
    setShared(false)
    setPhotos([])
    setAudio(null)
    setOrderId('')
    setError('')
    setDone(null)
    if (!keepCustomer) clearCustomer()
  }

  const canSubmit = !!customer && (!!title.trim() || !!body.trim() || photos.length > 0 || !!audio)

  async function submit() {
    if (!customer) {
      setError(t('errors.pickCustomer'))
      return
    }
    if (!canSubmit) {
      setError(t('errors.addContent'))
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const fd = new FormData()
      fd.set('customerId', customer.id)
      fd.set('title', title.trim())
      fd.set('body', body.trim())
      fd.set('tags', JSON.stringify(tags))
      if (orderId) fd.set('orderId', orderId)
      if (selectedOrder?.returnRequestId) fd.set('returnRequestId', selectedOrder.returnRequestId)
      fd.set('shared', shared ? 'true' : 'false')
      const durations: Record<string, number> = {}
      photos.forEach(f => fd.append('files', f))
      if (audio) {
        const ext = audio.blob.type.includes('mp4') ? 'm4a' : audio.blob.type.includes('ogg') ? 'ogg' : 'webm'
        fd.append('files', new File([audio.blob], `voice-memo.${ext}`, { type: audio.blob.type || 'audio/webm' }))
        durations[String(photos.length)] = audio.duration
      }
      fd.set('durations', JSON.stringify(durations))
      const res = await fetch('/api/staff/notes', { method: 'POST', body: fd, credentials: 'include' })
      const data = await res.json().catch(() => ({}))
      if (res.status === 401) {
        router.refresh()
        return
      }
      if (!res.ok) {
        setError(data.error || t('errors.saveFailed'))
        return
      }
      setDone({ warnings: data.warnings || [] })
      loadRecent(customer.id)
    } catch {
      setError(t('errors.network'))
    } finally {
      setSubmitting(false)
    }
  }

  async function logout() {
    await fetch(logoutEndpoint, { method: 'POST' })
    router.refresh()
  }

  return {
    query,
    setQuery,
    results,
    searching,
    customer,
    selectCustomer,
    clearCustomer,
    orders,
    orderOptions,
    orderId,
    setOrderId,
    selectedOrder,
    title,
    setTitle,
    body,
    setBody,
    tags,
    tagLabel,
    toggleTag,
    shared,
    setShared,
    photos,
    previews,
    addPhotos,
    removePhoto,
    audio,
    setAudio,
    scanning,
    setScanning,
    onScanResult,
    submitting,
    error,
    done,
    canSubmit,
    submit,
    reset,
    logout,
    recentNotes,
  }
}

export type StaffNoteDraft = ReturnType<typeof useStaffNoteDraft>
