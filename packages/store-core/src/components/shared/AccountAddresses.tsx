'use client'

import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useLocalizedHref } from '@/components/i18n/LocaleRouting'
import { useEffect, useState, useRef, useMemo } from 'react'
import { bp } from '@/lib/shared/business-path'
import AccountMobileHeader from '@/components/visitor/AccountMobileHeader'
import BusinessAccountMobileHeader from '@/components/business/AccountMobileHeader'
import FeaturedProducts from '@/components/visitor/FeaturedProducts'
import AccountAddressForm from '@/components/shared/AccountAddressForm'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { AddressesSkeleton } from '@/components/visitor/skeletons/account'
import { addressCountry, countryLine, localityLine } from '@/lib/site/address-lines'
import Ltr from '@/components/ui/Ltr'
import { ltrText } from '@jeffi/i18n'

interface Address {
  id: string
  address_type: string
  full_name: string
  address_line1: string
  address_line2?: string
  landmark?: string
  city: string
  state: string
  postal_code: string
  country: string
  country_code?: string | null
  phone: string
  is_default: boolean
}

const emptyForm = {
  address_type: 'shipping',
  full_name: '',
  address_line1: '',
  address_line2: '',
  landmark: '',
  city: '',
  state: '',
  postal_code: '',
  country: 'India',
  phone: '',
  is_default: false,
}

function AccountAddresses({ isBusiness }: { isBusiness: boolean }) {
  const { user, isLoading } = useAuth()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const router = useRouter()
  const localize = useLocalizedHref()
  const t = useTranslations('ui.address')
  const locale = useLocale()
  const tc = useTranslations('common')
  const ta = useTranslations('account')
  // Indian stores keep 10 digits under +91; a store abroad keeps the number as stored (E.164).
  const intlPhone = useStoreConfig().region?.isIndia === false
  const [addresses, setAddresses] = useState<Address[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editingAddress, setEditingAddress] = useState<Address | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [formData, setFormData] = useState({ ...emptyForm })
  const [pinLookupState, setPinLookupState] = useState<'idle' | 'loading' | 'found' | 'error'>('idle')
  const [localities, setLocalities] = useState<string[]>([])
  const pinDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [filterType, setFilterType] = useState<string>('all')

  const portalHeader: Record<string, string> = isBusiness ? { 'X-Auth-Portal': 'business' } : {}
  const portalFetch: RequestInit = isBusiness ? { credentials: 'include' } : {}

  const filteredAddresses = useMemo(
    () =>
      filterType === 'all'
        ? addresses
        : addresses.filter(a => a.address_type === filterType || a.address_type === 'both'),
    [addresses, filterType]
  )

  // i18n-keys: ui.address.typeTag.*
  const typeTag = (type: string) => (t.has(`typeTag.${type}`) ? t(`typeTag.${type}`) : type)

  useEffect(() => {
    if (!isLoading && !user) {
      router.push(
        localize(isBusiness ? bp('/business/signin?redirect=/account/addresses') : '/login?redirect=/account/addresses')
      )
    }
    if (user) {
      fetchAddresses()
    }
  }, [user, isLoading, router])

  const fetchAddresses = async () => {
    try {
      const response = await fetch('/api/user/addresses', {
        ...portalFetch,
        headers: { ...portalHeader },
      })
      if (response.ok) {
        const data = await response.json()
        setAddresses(data.addresses || [])
      }
    } catch {
    } finally {
      setLoading(false)
    }
  }

  const handlePincodeChange = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 6)
    setFormData(prev => ({ ...prev, postal_code: digits, city: '', state: '', address_line2: '' }))
    setPinLookupState('idle')
    setLocalities([])

    if (pinDebounceRef.current) clearTimeout(pinDebounceRef.current)

    if (digits.length === 6) {
      setPinLookupState('loading')
      pinDebounceRef.current = setTimeout(async () => {
        try {
          const res = await fetch(`/api/pincode/${digits}`)
          if (res.ok) {
            const data = await res.json()
            setFormData(prev => ({ ...prev, city: data.district, state: data.state }))
            setLocalities(data.postOffices || [])
            setPinLookupState('found')
          } else {
            setPinLookupState('error')
          }
        } catch {
          setPinLookupState('error')
        }
      }, 400)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    // The form's phoneLooksValid() rule: 10 digits in India, else 6 to 15 (E.164's most).
    const digits = formData.phone.replace(/\D/g, '').length
    if (intlPhone ? digits < 6 || digits > 15 : formData.phone.length !== 10) {
      showToast(intlPhone ? ta('addressFormat.phoneInvalid') : t('phoneInvalid'), 'error')
      return
    }
    setIsSaving(true)
    try {
      const url = editingAddress ? `/api/user/addresses/${editingAddress.id}` : '/api/user/addresses'
      const method = editingAddress ? 'PATCH' : 'POST'

      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...portalHeader },
        ...portalFetch,
        body: JSON.stringify(formData),
      })

      if (response.ok) {
        await fetchAddresses()
        setShowForm(false)
        setEditingAddress(null)
        setFormData({ ...emptyForm })
        setPinLookupState('idle')
        setLocalities([])
      } else {
        const data = await response.json()
        showToast(data.error || t('list.saveFailed'), 'error')
      }
    } catch {
      showToast(t('list.saveFailed'), 'error')
    } finally {
      setIsSaving(false)
    }
  }

  const handleEdit = (address: Address) => {
    setEditingAddress(address)
    setFormData({
      address_type: address.address_type,
      full_name: address.full_name,
      address_line1: address.address_line1,
      address_line2: address.address_line2 || '',
      landmark: address.landmark || '',
      city: address.city,
      state: address.state,
      postal_code: address.postal_code,
      country: address.country,
      phone: intlPhone ? address.phone || '' : (address.phone || '').replace(/^\+91/, ''),
      is_default: address.is_default,
    })
    setPinLookupState('found')
    setLocalities([])
    setShowForm(true)
  }

  const handleDelete = async (addressId: string) => {
    const ok = await confirm({
      title: t('list.deleteTitle'),
      message: t('list.deleteMessage'),
      confirmLabel: tc('actions.delete'),
      cancelLabel: tc('actions.cancel'),
      variant: 'danger',
    })
    if (!ok) return
    try {
      const response = await fetch(`/api/user/addresses/${addressId}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { ...portalHeader },
      })
      if (response.ok) {
        await fetchAddresses()
        showToast(t('list.deleted'), 'success')
      } else {
        const data = await response.json()
        showToast(data.error || t('list.deleteFailed'), 'error')
      }
    } catch {
      showToast(t('list.deleteFailed'), 'error')
    }
  }

  if (isLoading || loading) return <AddressesSkeleton portal={isBusiness ? 'business' : 'store'} />

  if (!user) {
    return null
  }

  return (
    <div className="bg-surface min-h-screen">
      {isBusiness ? <BusinessAccountMobileHeader /> : <AccountMobileHeader />}

      <div className="container mx-auto px-4 pt-4">
        <div>
          {/* Type filter + Add button row */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-1.5">
              {(['all', 'shipping', 'billing'] as const).map(type => (
                <button
                  key={type}
                  onClick={() => setFilterType(type)}
                  className={`ui-btn relative hit-44 px-3 max-md:px-3.5 py-1 max-md:h-control rounded-full text-xs font-medium transition-colors capitalize ${
                    filterType === type
                      ? 'bg-accent-500 text-white'
                      : 'bg-surface-elevated border border-border-default text-foreground-secondary hover:bg-surface-secondary'
                  }`}
                >
                  {type === 'all' ? t('list.all') : typeTag(type)}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingAddress(null)
                const fullName = user ? [user.firstName, user.lastName].filter(Boolean).join(' ') : ''
                const phone = user?.phone ? (intlPhone ? user.phone : user.phone.replace(/^\+91/, '')) : ''
                setFormData({ ...emptyForm, full_name: fullName, phone })
                setPinLookupState('idle')
                setLocalities([])
                setShowForm(!showForm)
              }}
              className="ui-btn min-h-control md:min-h-0 px-5 py-2 bg-accent-600 text-white rounded-lg hover:bg-accent-700 transition-colors font-semibold text-sm"
            >
              {showForm ? tc('actions.cancel') : t('addNewButton')}
            </button>
          </div>

          {showForm && (
            <AccountAddressForm
              formData={formData}
              setFormData={setFormData}
              editing={!!editingAddress}
              isSaving={isSaving}
              pinLookupState={pinLookupState}
              localities={localities}
              onPincodeChange={handlePincodeChange}
              onSubmit={handleSubmit}
              onCancel={() => {
                setShowForm(false)
                setEditingAddress(null)
              }}
            />
          )}

          {addresses.length === 0 ? (
            <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-6 sm:p-12 text-center">
              <svg
                className="w-16 h-16 text-foreground-muted mx-auto mb-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z M15 11a3 3 0 11-6 0 3 3 0 016 0z"
                />
              </svg>
              <h3 className="ui-heading text-xl font-semibold text-foreground mb-2">{t('list.empty')}</h3>
              <p className="text-foreground-secondary">{t('list.emptyHint')}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredAddresses.map(address => (
                <div
                  key={address.id}
                  className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6 relative"
                >
                  {address.is_default && (
                    <span className="ui-badge absolute top-4 end-4 px-3 py-1 bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300 text-xs font-semibold rounded-full">
                      {t('defaultTag')}
                    </span>
                  )}
                  <div className="mb-4 break-words">
                    <span className="ui-badge inline-block px-3 py-1 bg-surface-secondary text-foreground-secondary text-xs font-semibold rounded mb-3 capitalize">
                      {typeTag(address.address_type)}
                    </span>
                    <p className="text-foreground font-medium">{address.full_name}</p>
                    <p className="text-foreground"><bdi>{address.address_line1}</bdi></p>
                    {address.address_line2 && <p className="text-foreground-secondary"><bdi>{address.address_line2}</bdi></p>}
                    {address.landmark && <p className="text-foreground-secondary text-sm">{t('nearLine', { landmark: address.landmark })}</p>}
                    <p className="text-foreground-secondary">
                      <bdi>
                        {addressCountry(address) === 'IN' ? (
                          <>
                            {address.city}, {address.state} <Ltr>{address.postal_code}</Ltr>
                          </>
                        ) : (
                          localityLine(address)
                        )}
                      </bdi>
                    </p>
                    <p className="text-foreground-secondary">{addressCountry(address) === 'IN' ? address.country : countryLine(address, locale)}</p>
                    {address.phone && <p className="text-foreground-secondary mt-2">{t('phoneLine', { phone: ltrText(address.phone, locale) })}</p>}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleEdit(address)}
                      className="ui-btn flex-1 sm:flex-none min-h-control md:min-h-0 px-4 py-2 bg-surface-secondary text-foreground-secondary rounded-lg hover:bg-border-default transition-colors text-sm font-medium"
                    >
                      {tc('actions.edit')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(address.id)}
                      className="ui-btn flex-1 sm:flex-none min-h-control md:min-h-0 px-4 py-2 bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/50 transition-colors text-sm font-medium"
                    >
                      {tc('actions.delete')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {!isBusiness && <FeaturedProducts />}
        </div>
      </div>
    </div>
  )
}

export function AccountAddressesVisitor() {
  return <AccountAddresses isBusiness={false} />
}

export function AccountAddressesBusiness() {
  return <AccountAddresses isBusiness={true} />
}
