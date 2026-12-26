'use client'

import { useAuth } from '@/contexts/AuthContext'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useRef, useCallback } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { bp } from '@/lib/shared/business-path'
import { BusinessAccountMobileTabBar } from '@/components/business/AccountMobileHeader'
import PreferredLanguageField from '@/components/i18n/PreferredLanguageField'
import { Sk } from '@/components/admin/kit/skeleton'
import { DefaultAddressSkeleton, RecentOrderRowSkeleton } from '@/components/visitor/skeletons/account'
import { LogOut, X } from 'lucide-react'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreCurrency } from '@/components/business/store-money'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { indianMobileDigits, storedPhone, toE164 } from '@/lib/shared/phone'
import PhoneInput from '@/components/shared/PhoneInput'
import { addressCountry, countryLine, localityLine } from '@/lib/site/address-lines'
import Ltr from '@/components/ui/Ltr'
// BusinessAccountNavBar is rendered by layout.tsx for all /business/account/* pages

interface DashboardData {
  stats: { total_orders: number; total_spent: number; active_orders: number }
  recentOrders: Array<{
    id: string
    order_number: string
    created_at: string
    status: string
    total_amount: number
    items: Array<{ product_name: string; quantity: number; thumbnail_url: string | null }>
  }>
  defaultAddress: {
    full_name: string
    address_line1: string
    address_line2?: string
    landmark?: string
    city: string
    state: string
    postal_code: string
    country?: string | null
    country_code?: string | null
    phone: string
  } | null
}

const statusColor: Record<string, string> = {
  pending: 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-300',
  confirmed: 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300',
  shipped: 'bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300',
  out_for_delivery: 'bg-indigo-100 dark:bg-indigo-900/30 text-indigo-800 dark:text-indigo-300',
  delivered: 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300',
  granted: 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300',
  cancelled: 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300',
  cancel_requested: 'bg-orange-100 dark:bg-orange-900/30 text-orange-800 dark:text-orange-300',
  return_requested: 'bg-orange-100 dark:bg-orange-900/30 text-orange-800 dark:text-orange-300',
  returned: 'bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300',
}

const KNOWN_STATUSES = [
  'pending', 'confirmed', 'processing', 'shipped', 'out_for_delivery', 'delivered', 'granted', 'cancelled',
  'return_requested', 'return_approved', 'return_received', 'return_rejected', 'returned',
]

function getStatusColor(s: string) {
  return statusColor[s] ?? 'bg-surface-secondary text-foreground'
}

const PH = { 'X-Auth-Portal': 'business' }

export default function AccountPage() {
  const t = useTranslations('business')
  const tAuth = useTranslations('auth')
  const tc = useTranslations('common')
  const locale = useLocale()
  // i18n-keys: business.order.status.*
  const getStatusLabel = (s: string) =>
    s === 'cancel_requested'
      ? t('account.home.cancelRequested')
      : KNOWN_STATUSES.includes(s)
        ? t(`order.status.${s}`)
        : s.charAt(0).toUpperCase() + s.slice(1)
  const { user, isLoading, logout } = useAuth()
  const router = useRouter()
  const fmt = useStoreFormatters()
  const { loose } = useStoreCurrency()
  const isIndia = useStoreIsIndia()
  const country = useStoreConfig().region?.country ?? 'IN'
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [dashLoaded, setDashLoaded] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [formData, setFormData] = useState({ firstName: '', lastName: '', phone: '' })
  const [isSaving, setIsSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [searchHistory, setSearchHistory] = useState<string[]>([])
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [avatarUploading, setAvatarUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [cropSrc, setCropSrc] = useState<string | null>(null)
  const [cropScale, setCropScale] = useState(1)
  const [cropFitScale, setCropFitScale] = useState(1)
  const [cropPos, setCropPos] = useState({ x: 0, y: 0 })
  const cropDragRef = useRef<{ startX: number; startY: number; startPosX: number; startPosY: number } | null>(null)
  const cropPinchRef = useRef<{ dist: number; scale: number } | null>(null)
  const cropContainerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    fetch('/api/user/search-history', { credentials: 'include', headers: PH })
      .then(r => (r.ok ? r.json() : { history: [] }))
      .then(data => setSearchHistory(Array.isArray(data.history) ? data.history : []))
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!isLoading && !user) {
      router.push(bp('/business/signin?redirect=/account'))
    }
    if (user) {
      setAvatarUrl(user.avatarUrl)
      setFormData({
        firstName: user.firstName,
        lastName: user.lastName || '',
        phone: isIndia ? (user.phone || '').replace(/^\+91/, '') : (storedPhone(user.phone, country) ?? user.phone ?? ''),
      })
      fetch('/api/user/dashboard', { credentials: 'include', headers: PH })
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          if (d?.stats) setDashboard(d)
        })
        .catch(() => {})
        .finally(() => setDashLoaded(true))
    }
  }, [user, isLoading, router, isIndia, country])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (formData.phone && (isIndia ? formData.phone.length !== 10 : toE164(formData.phone, country) === null)) {
      setMessage(isIndia ? t('account.home.invalidPhone') : t('abroad.invalidPhone'))
      return
    }
    setIsSaving(true)
    setMessage('')
    try {
      const response = await fetch('/api/user/update', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...PH },
        credentials: 'include',
        body: JSON.stringify(isIndia ? formData : { ...formData, phone: storedPhone(formData.phone, country) ?? '' }),
      })
      if (!response.ok) throw new Error()
      setMessage(t('account.home.profileUpdated'))
      setIsEditing(false)
      window.location.reload()
    } catch {
      setMessage(t('account.home.profileFailed'))
    } finally {
      setIsSaving(false)
    }
  }

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 10 * 1024 * 1024) {
      setMessage(t('account.home.photoTooBig'))
      return
    }
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const CIRCLE = 240
      const fitScale = Math.max(CIRCLE / img.naturalWidth, CIRCLE / img.naturalHeight)
      setCropFitScale(fitScale)
      setCropScale(fitScale)
      setCropPos({ x: 0, y: 0 })
      setCropSrc(url)
      document.body.style.overflow = 'hidden'
    }
    img.src = url
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleCropConfirm = useCallback(async () => {
    if (!cropSrc) return
    setAvatarUploading(true)
    setMessage('')
    try {
      const SIZE = 512
      const canvas = document.createElement('canvas')
      canvas.width = SIZE
      canvas.height = SIZE
      const ctx = canvas.getContext('2d')!
      const img = new Image()
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve()
        img.onerror = reject
        img.src = cropSrc
      })
      ctx.save()
      ctx.beginPath()
      ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2, 0, Math.PI * 2)
      ctx.clip()
      const displaySize = 256
      const scaledW = img.naturalWidth * cropScale * (SIZE / displaySize)
      const scaledH = img.naturalHeight * cropScale * (SIZE / displaySize)
      const offsetX = (SIZE - scaledW) / 2 + cropPos.x * (SIZE / displaySize)
      const offsetY = (SIZE - scaledH) / 2 + cropPos.y * (SIZE / displaySize)
      ctx.drawImage(img, offsetX, offsetY, scaledW, scaledH)
      ctx.restore()
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(b => (b ? resolve(b) : reject(new Error(t('account.home.photoExportFailed')))), 'image/jpeg', 0.9)
      })
      const fd = new FormData()
      fd.append('file', blob, 'avatar.jpg')
      const res = await fetch('/api/user/avatar', { method: 'POST', body: fd, credentials: 'include', headers: PH })
      if (!res.ok) throw new Error((await res.json()).error || t('account.home.uploadFailed'))
      const data = await res.json()
      setAvatarUrl(data.avatarUrl + `?t=${Date.now()}`)
      setCropSrc(null)
      document.body.style.overflow = ''
    } catch (err: any) {
      setMessage(err.message || t('account.home.photoFailed'))
    } finally {
      setAvatarUploading(false)
    }
  }, [cropSrc, cropScale, cropPos, t])

  const handleCropMouseDown = (e: React.MouseEvent) => {
    e.preventDefault()
    cropDragRef.current = { startX: e.clientX, startY: e.clientY, startPosX: cropPos.x, startPosY: cropPos.y }
    const onMove = (ev: MouseEvent) => {
      if (!cropDragRef.current) return
      setCropPos({
        x: cropDragRef.current.startPosX + (ev.clientX - cropDragRef.current.startX),
        y: cropDragRef.current.startPosY + (ev.clientY - cropDragRef.current.startY),
      })
    }
    const onUp = () => {
      cropDragRef.current = null
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const handleCropTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      const t = e.touches[0]
      cropDragRef.current = { startX: t.clientX, startY: t.clientY, startPosX: cropPos.x, startPosY: cropPos.y }
      cropPinchRef.current = null
    } else if (e.touches.length === 2) {
      cropDragRef.current = null
      const dx = e.touches[0].clientX - e.touches[1].clientX
      const dy = e.touches[0].clientY - e.touches[1].clientY
      cropPinchRef.current = { dist: Math.hypot(dx, dy), scale: cropScale }
    }
  }

  const handleCropTouchMove = (e: React.TouchEvent) => {
    e.preventDefault()
    if (e.touches.length === 1 && cropDragRef.current) {
      const t = e.touches[0]
      setCropPos({
        x: cropDragRef.current.startPosX + (t.clientX - cropDragRef.current.startX),
        y: cropDragRef.current.startPosY + (t.clientY - cropDragRef.current.startY),
      })
    } else if (e.touches.length === 2 && cropPinchRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX
      const dy = e.touches[0].clientY - e.touches[1].clientY
      const dist = Math.hypot(dx, dy)
      const next = Math.min(
        cropFitScale * 4,
        Math.max(cropFitScale, cropPinchRef.current.scale * (dist / cropPinchRef.current.dist))
      )
      setCropScale(next)
    }
  }

  const handleCropWheel = (e: React.WheelEvent) => {
    e.preventDefault()
    setCropScale(s => Math.min(cropFitScale * 4, Math.max(cropFitScale, s - e.deltaY * 0.002 * cropFitScale)))
  }

  useEffect(() => {
    return () => {
      document.body.style.overflow = ''
    }
  }, [])

  if (!isLoading && !user) return null
  if (!user) return null

  const heroSk = <span aria-hidden className="sk inline-block rounded bg-white/25 h-5 w-8 align-middle" />
  const deskSk = <Sk className="inline-block h-5 w-12" />

  return (
    <div className="bg-surface min-h-screen">
      {/* Hero header — mobile only */}
      <div className="bg-gradient-to-br from-accent-600 to-accent-500 dark:from-accent-700 dark:to-accent-600 px-4 pt-8 pb-14 lg:hidden">
        <div className="flex items-center gap-4">
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={avatarUploading}
            className="relative w-16 h-16 rounded-2xl overflow-hidden flex-shrink-0 group ring-2 ring-white/30"
            aria-label={t('account.home.changePhoto')}
          >
            {avatarUrl ? (
              <img src={avatarUrl} alt={t('account.home.profile')} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full bg-white/20 flex items-center justify-center text-2xl font-bold text-white">
                {user.firstName?.[0]?.toUpperCase() || 'U'}
              </div>
            )}
            <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 group-active:opacity-100 transition-opacity">
              {avatarUploading ? (
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <svg
                  className="w-5 h-5 text-white"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"
                  />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              )}
            </div>
          </button>
          <div className="flex-1 min-w-0">
            <p className="text-lg font-bold text-white leading-tight truncate">
              {user.firstName} {user.lastName}
            </p>
            <p className="text-sm text-white/70 truncate"><Ltr>{user.email}</Ltr></p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="flex-shrink-0 w-11 max-md:w-control h-11 max-md:h-control flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 transition-colors"
            title={t('account.home.signOutTitle')}
            aria-label={t('account.home.signOutTitle')}
          >
            <LogOut className="w-5 h-5 text-white/80" aria-hidden />
          </button>
        </div>
        {/* Inline stats */}
        <div className="grid grid-cols-3 gap-2 mt-5">
          <div className="bg-white/15 backdrop-blur-sm rounded-xl p-3 text-center">
            <p className="text-lg font-bold text-white">{dashLoaded ? (dashboard?.stats?.total_orders ?? '—') : heroSk}</p>
            <p className="text-xs leading-tight text-white/70 mt-0.5">{t('account.home.totalOrders')}</p>
          </div>
          <div className="bg-white/15 backdrop-blur-sm rounded-xl p-3 text-center">
            <p className="text-sm font-bold text-white leading-tight [overflow-wrap:anywhere]">
              {!dashLoaded
                ? heroSk
                : dashboard
                ? fmt.money(Number(dashboard.stats?.total_spent ?? 0), { fractionDigits: 0 })
                : '—'}
            </p>
            <p className="text-xs leading-tight text-white/70 mt-0.5">{t('account.home.totalSpent')}</p>
          </div>
          <div className="bg-white/15 backdrop-blur-sm rounded-xl p-3 text-center">
            <p className="text-lg font-bold text-white">{dashLoaded ? (dashboard?.stats?.active_orders ?? '—') : heroSk}</p>
            <p className="text-xs leading-tight text-white/70 mt-0.5">{tc('status.active')}</p>
          </div>
        </div>
      </div>

      <div className="lg:hidden relative z-10 -mt-8">
        <BusinessAccountMobileTabBar />
      </div>

      <div className="container mx-auto px-4">
        <div className="py-4 sm:py-6 space-y-4 max-w-3xl lg:max-w-none">
          {/* Desktop stats row */}
          <div className="hidden lg:grid grid-cols-3 gap-3">
            <div className="ui-card bg-surface-elevated rounded-xl border border-border-default p-4 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-accent-100 dark:bg-surface-secondary flex items-center justify-center flex-shrink-0">
                <svg
                  className="w-4 h-4 text-accent-500"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
                </svg>
              </div>
              <div>
                <p className="text-xl font-bold text-foreground leading-none">
                  {dashLoaded ? (dashboard?.stats?.total_orders ?? '—') : deskSk}
                </p>
                <p className="text-xs text-foreground-muted mt-0.5">{t('account.home.totalOrders')}</p>
              </div>
            </div>
            <div className="ui-card bg-surface-elevated rounded-xl border border-border-default p-4 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-green-100 dark:bg-green-900/30 flex items-center justify-center flex-shrink-0">
                <svg
                  className="w-4 h-4 text-green-500"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
              </div>
              <div>
                <p className="text-base font-bold text-foreground leading-none">
                  {!dashLoaded
                    ? deskSk
                    : dashboard
                    ? fmt.money(Number(dashboard.stats?.total_spent ?? 0), { fractionDigits: 0 })
                    : '—'}
                </p>
                <p className="text-xs text-foreground-muted mt-0.5">{t('account.home.totalSpent')}</p>
              </div>
            </div>
            <div className="ui-card bg-surface-elevated rounded-xl border border-border-default p-4 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center flex-shrink-0">
                <svg
                  className="w-4 h-4 text-blue-500"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
              </div>
              <div>
                <p className="text-xl font-bold text-accent-600 dark:text-accent-400 leading-none">
                  {dashLoaded ? (dashboard?.stats?.active_orders ?? '—') : deskSk}
                </p>
                <p className="text-xs text-foreground-muted mt-0.5">{t('account.home.activeOrders')}</p>
              </div>
            </div>
          </div>

          {/* Recent Searches */}
          {searchHistory.length > 0 && (
            <div className="ui-card bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="ui-heading text-sm font-semibold text-foreground">{t('account.home.recentSearches')}</h2>
                <button
                  onClick={() => {
                    fetch('/api/user/search-history', { method: 'DELETE', credentials: 'include', headers: PH }).catch(
                      () => {}
                    )
                    setSearchHistory([])
                  }}
                  className="min-h-11 -me-2 px-2 lg:min-h-0 text-xs text-foreground-muted hover:text-foreground transition-colors"
                >
                  {t('account.home.clearAll')}
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {searchHistory.map(q => (
                  <Link
                    key={q}
                    href={bp(`/business/products?search=${encodeURIComponent(q)}`)}
                    className="ui-btn inline-flex items-center gap-1.5 max-w-full min-h-11 max-md:min-h-control lg:min-h-0 px-3 py-1.5 rounded-full bg-surface border border-border-secondary text-xs text-foreground-secondary hover:text-accent-600 hover:border-accent-300 dark:hover:text-accent-400 dark:hover:border-accent-700 transition-colors"
                  >
                    <svg className="w-3 h-3 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                      />
                    </svg>
                    <span className="truncate">{q}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Profile + Default Address row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="ui-card bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="ui-heading text-sm font-semibold text-foreground">{t('account.home.profile')}</h2>
                {!isEditing && (
                  <button
                    onClick={() => setIsEditing(true)}
                    className="ui-btn text-xs text-accent-600 hover:text-accent-700 dark:text-accent-400 font-medium inline-flex items-center min-h-11 max-md:min-h-control px-3 lg:min-h-0 lg:px-2.5 lg:py-1 rounded-lg border border-accent-200 dark:border-accent-800 transition-colors"
                  >
                    {tc('actions.edit')}
                  </button>
                )}
              </div>

              {message && (
                <div
                  className={`mb-3 p-2.5 rounded-lg text-xs ${message === t('account.home.profileUpdated') ? 'bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-300' : 'bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300'}`}
                >
                  {message}
                </div>
              )}

              {!isEditing ? (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      disabled={avatarUploading}
                      className="relative w-10 max-md:w-control h-10 max-md:h-control rounded-xl overflow-hidden flex-shrink-0 group"
                      aria-label={t('account.home.changePhoto')}
                    >
                      {avatarUrl ? (
                        <img src={avatarUrl} alt={t('account.home.profile')} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full bg-accent-100 dark:bg-accent-900/40 flex items-center justify-center text-lg font-bold text-accent-600 dark:text-accent-400">
                          {user.firstName?.[0]?.toUpperCase() || 'U'}
                        </div>
                      )}
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-xl">
                        {avatarUploading ? (
                          <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <svg
                            className="w-3.5 h-3.5 text-white"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2}
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"
                            />
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                          </svg>
                        )}
                      </div>
                    </button>
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground text-sm truncate">
                        {user.firstName} {user.lastName}
                      </p>
                      <p className="text-xs text-foreground-muted truncate"><Ltr>{user.email}</Ltr></p>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-border-default space-y-2">
                    <div className="flex justify-between gap-3">
                      <span className="text-xs text-foreground-muted">{t('account.home.phone')}</span>
                      <span className="text-xs font-medium text-foreground">
                        {user.phone ? <Ltr>{isIndia ? (user.phone.startsWith('+91') ? user.phone : `+91 ${user.phone}`) : user.phone}</Ltr> : '—'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-xs text-foreground-muted">{t('account.home.memberSince')}</span>
                      <span className="text-xs font-medium text-foreground">
                        {fmt.date(user.createdAt, { month: 'short', year: 'numeric' })}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSave} className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('account.home.firstName')}</label>
                      <input
                        type="text"
                        required
                        value={formData.firstName}
                        onChange={e => setFormData({ ...formData, firstName: e.target.value })}
                        className="ui-input w-full px-3 py-2 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground text-xs focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('account.home.lastName')}</label>
                      <input
                        type="text"
                        value={formData.lastName}
                        onChange={e => setFormData({ ...formData, lastName: e.target.value })}
                        className="ui-input w-full px-3 py-2 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground text-xs focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-foreground-secondary mb-1">{t('account.home.phone')}</label>
                    {isIndia ? (
                    <div className="flex">
                        <span className="ui-addon inline-flex items-center px-2.5 py-2 max-md:py-0 border border-e-0 border-border-secondary rounded-s-lg bg-surface text-foreground-secondary text-xs font-medium">
                          +91
                        </span>
                      <input
                        type="tel"
                        inputMode="numeric"
                        value={formData.phone}
                        onChange={e => setFormData({ ...formData, phone: indianMobileDigits(e.target.value) })}
                        className="ui-input w-full px-3 py-2 max-md:h-control border border-border-secondary rounded-e-lg bg-surface text-foreground text-xs focus:ring-2 focus:ring-accent-500 focus:border-accent-500"
                        placeholder="00000 00000"
                      />
                    </div>
                    ) : (
                      <PhoneInput value={formData.phone} onChange={phone => setFormData({ ...formData, phone })} defaultCountry={country} showExample countryLabel={tAuth('phone.countryCode')} />
                    )}
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={isSaving}
                      className="ui-btn flex-1 min-h-11 max-md:min-h-control lg:min-h-0 py-2 bg-accent-500 hover:bg-accent-600 text-white rounded-lg font-semibold text-xs transition-colors disabled:bg-accent-300 disabled:cursor-not-allowed flex items-center justify-center"
                    >
                      {isSaving ? (
                        <>
                          <div className="animate-spin w-3 h-3 border-2 border-white border-t-transparent rounded-full me-1.5"></div>
                          {tc('status.saving')}
                        </>
                      ) : (
                        tc('actions.save')
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => {
                        setIsEditing(false)
                        setFormData({
                          firstName: user.firstName,
                          lastName: user.lastName || '',
                          phone: isIndia ? (user.phone || '').replace(/^\+91/, '') : (storedPhone(user.phone, country) ?? user.phone ?? ''),
                        })
                      }}
                      className="flex-1 min-h-11 max-md:min-h-control lg:min-h-0 py-2 bg-surface-secondary hover:bg-border-default text-foreground-secondary rounded-lg font-semibold text-xs transition-colors disabled:opacity-50"
                    >
                      {tc('actions.cancel')}
                    </button>
                  </div>
                </form>
              )}

              <PreferredLanguageField className="mt-3 pt-3 border-t border-border-default" />
            </div>

            {/* Default address */}
            <div className="ui-card bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="ui-heading text-sm font-semibold text-foreground">{t('account.home.defaultAddress')}</h2>
                <Link
                  href={bp('/business/account/addresses')}
                  className="ui-btn text-xs text-accent-600 hover:text-accent-700 dark:text-accent-400 font-medium inline-flex items-center min-h-11 max-md:min-h-control px-3 lg:min-h-0 lg:px-2.5 lg:py-1 rounded-lg border border-accent-200 dark:border-accent-800 transition-colors"
                >
                  {t('account.home.manage')}
                </Link>
              </div>
              {!dashLoaded ? (
                <DefaultAddressSkeleton />
              ) : dashboard?.defaultAddress ? (
                <div className="space-y-1 text-sm text-foreground-secondary [overflow-wrap:anywhere]">
                  <p className="font-semibold text-foreground text-sm">{dashboard.defaultAddress.full_name}</p>
                  <p className="text-xs"><bdi>{dashboard.defaultAddress.address_line1}</bdi></p>
                  {dashboard.defaultAddress.address_line2 && (
                    <p className="text-xs"><bdi>{dashboard.defaultAddress.address_line2}</bdi></p>
                  )}
                  {dashboard.defaultAddress.landmark && (
                    <p className="text-xs text-foreground-muted">{t('account.home.near', { landmark: dashboard.defaultAddress.landmark })}</p>
                  )}
                  <p className="text-xs">
                    <bdi>
                      {addressCountry(dashboard.defaultAddress) === 'IN' ? (
                        <>
                          {dashboard.defaultAddress.city}, {dashboard.defaultAddress.state} —{' '}
                          {dashboard.defaultAddress.postal_code}
                        </>
                      ) : (
                        localityLine(dashboard.defaultAddress)
                      )}
                    </bdi>
                  </p>
                  {addressCountry(dashboard.defaultAddress) !== 'IN' && <p className="text-xs">{countryLine(dashboard.defaultAddress, locale)}</p>}
                  <p className="text-xs text-foreground-muted pt-1"><Ltr>{dashboard.defaultAddress.phone}</Ltr></p>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center h-24 text-center">
                  <p className="text-xs text-foreground-muted mb-2">{t('account.home.noAddress')}</p>
                  <Link
                    href={bp('/business/account/addresses')}
                    className="inline-flex items-center min-h-11 lg:min-h-0 text-sm lg:text-xs text-accent-600 hover:text-accent-700 dark:text-accent-400 font-medium underline underline-offset-2"
                  >
                    {t('account.home.addAddress')}
                  </Link>
                </div>
              )}
            </div>
          </div>

          {/* Recent Orders */}
          <div className="ui-card bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="ui-heading text-sm font-semibold text-foreground">{t('account.home.recentOrders')}</h2>
              <Link
                href={bp('/business/account/orders')}
                className="inline-flex items-center min-h-11 -me-2 px-2 lg:min-h-0 text-xs text-accent-600 hover:text-accent-700 dark:text-accent-400 font-medium"
              >
                {tc('actions.viewAll')}
              </Link>
            </div>
            {!dashLoaded ? (
              <div className="space-y-2">
                <RecentOrderRowSkeleton />
                <RecentOrderRowSkeleton />
                <RecentOrderRowSkeleton />
              </div>
            ) : dashboard?.recentOrders.length === 0 || !dashboard ? (
              <div className="text-center py-6">
                <p className="text-sm text-foreground-muted mb-3">{t('account.home.noOrders')}</p>
                <Link
                  href={bp('/business/products')}
                  className="inline-flex items-center min-h-11 lg:min-h-0 text-sm lg:text-xs text-accent-600 hover:text-accent-700 dark:text-accent-400 font-medium underline underline-offset-2"
                >
                  {t('account.home.startShopping')}
                </Link>
              </div>
            ) : (
              <div className="space-y-2">
                {dashboard.recentOrders.map(order => (
                  <Link
                    key={order.id}
                    href={bp(`/business/account/orders/${order.id}`)}
                    className="flex items-center gap-3 p-3 rounded-xl hover:bg-surface transition-colors group border border-transparent hover:border-border-default"
                  >
                    <div className="flex -space-x-2 rtl:space-x-reverse flex-shrink-0">
                      {order.items.slice(0, 3).map((item, i) => (
                        <div
                          key={i}
                          className={`w-10 h-10 rounded-lg border-2 border-surface-elevated overflow-hidden bg-surface items-center justify-center flex-shrink-0 ${i > 0 ? 'hidden sm:flex' : 'flex'}`}
                        >
                          {item.thumbnail_url ? (
                            <img src={item.thumbnail_url} alt="" aria-hidden className="w-full h-full object-cover" />
                          ) : (
                            <svg
                              className="w-5 h-5 text-foreground-muted"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={1.5}
                                d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                              />
                            </svg>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-mono text-foreground-muted"><Ltr>#{order.order_number}</Ltr></p>
                      <p className="text-sm font-medium text-foreground truncate">
                        {order.items[0]?.product_name}
                        {order.items.length > 1 && (
                          <span className="text-foreground-muted"> {t('account.home.moreItems', { count: order.items.length - 1 })}</span>
                        )}
                      </p>
                      <p className="text-xs text-foreground-muted">
                        {fmt.date(order.created_at, {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 flex-shrink-0">
                      <span className="text-sm font-semibold text-foreground whitespace-nowrap">
                        {loose(Number(order.total_amount))}
                      </span>
                      <span
                        className={`ui-badge inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${getStatusColor(order.status)}`}
                      >
                        {getStatusLabel(order.status)}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Sign out — mobile only (desktop handled by sidebar) */}
          <div className="lg:hidden">
            <button
              onClick={logout}
              className="w-full flex items-center justify-center gap-2 py-3 max-md:h-control max-md:py-0 rounded-xl border border-red-200 dark:border-red-900/40 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 text-sm font-medium transition-colors"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                />
              </svg>
              {t('account.home.signOut')}
            </button>
          </div>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleAvatarChange}
      />

      {cropSrc && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="ui-raised bg-surface-elevated rounded-2xl shadow-2xl border border-border-default w-full max-w-sm flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-2 py-2 border-b border-border-default">
              <button
                onClick={() => {
                  setCropSrc(null)
                  document.body.style.overflow = ''
                }}
                className="w-11 h-11 shrink-0 flex items-center justify-center rounded-lg text-foreground-muted hover:text-foreground transition-colors"
                aria-label={tc('actions.cancel')}
              >
                <X className="w-5 h-5" aria-hidden />
              </button>
              <span className="min-w-0 truncate font-semibold text-foreground text-sm">{t('account.home.adjustPhoto')}</span>
              <button
                onClick={handleCropConfirm}
                disabled={avatarUploading}
                className="ui-btn bg-accent-500 hover:bg-accent-600 disabled:opacity-50 text-white text-sm font-semibold min-h-11 max-md:min-h-control px-4 rounded-lg transition-colors flex shrink-0 items-center gap-1.5"
              >
                {avatarUploading ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    {t('account.home.savingPhoto')}
                  </>
                ) : (
                  tc('actions.save')
                )}
              </button>
            </div>

            <div className="flex flex-col items-center gap-5 p-6 bg-surface">
              <div
                ref={cropContainerRef}
                className="relative overflow-hidden rounded-full flex-shrink-0 cursor-grab active:cursor-grabbing select-none ring-4 ring-accent-500/30"
                style={{ width: 240, height: 240 }}
                onMouseDown={handleCropMouseDown}
                onTouchStart={handleCropTouchStart}
                onTouchMove={handleCropTouchMove}
                onWheel={handleCropWheel}
              >
                <img
                  ref={el => {
                    if (el && cropSrc.startsWith('blob:') && el.src !== cropSrc) el.src = cropSrc
                  }}
                  alt={t('account.home.cropAlt')}
                  draggable={false}
                  style={
                    {
                      position: 'absolute',
                      left: '50%',
                      top: '50%',
                      transform: `translate(-50%, -50%) translate(${cropPos.x}px, ${cropPos.y}px) scale(${cropScale})`,
                      transformOrigin: 'center',
                      maxWidth: 'none',
                      userSelect: 'none',
                      WebkitUserSelect: 'none',
                    } as React.CSSProperties
                  }
                />
              </div>

              <div className="w-full flex flex-col gap-2">
                <div className="flex items-center gap-3">
                  <svg
                    className="w-4 h-4 text-foreground-muted flex-shrink-0"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v6m3-3H7"
                    />
                  </svg>
                  <input
                    type="range"
                    min={100}
                    max={400}
                    step={1}
                    value={Math.round((cropScale / cropFitScale) * 100)}
                    onChange={e => setCropScale(cropFitScale * (Number(e.target.value) / 100))}
                    className="flex-1 accent-accent-500"
                  />
                  <svg
                    className="w-5 h-5 text-foreground-muted flex-shrink-0"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v6m3-3H7m6 0h-6"
                    />
                  </svg>
                </div>
                <p className="text-center text-xs text-foreground-muted">
                  {t('account.home.cropHint')}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
