import { useMemo, useState } from 'react'
import { View } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MapPin, Pencil, Plus, Trash2 } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { INDIA_REGION } from '@jeffi/i18n'
import { createAddress, deleteAddress, listAddresses, updateAddress } from '../../src/api/addresses'
import type { Address } from '../../src/types'
import { showToast } from '../../src/stores/toastStore'
import FeaturedProducts from '../../src/components/account/FeaturedProducts'
import { useRequireAuth } from '../../src/components/account/hooks'
import AddressSheet, { addressPhoneOk, emptyAddressForm as emptyForm, usePincodeLookup, type AddressFormData as FormData } from '../../src/components/account/AddressSheet'
import { fieldPhone } from '../../src/lib/storePhone'
import { townLine } from '../../src/lib/addressLines'
import { useStoreRegion } from '../../src/stores/regionStore'
import { status } from '../../src/theme'
import { Badge, BodySmall, Button, Card, Chip, ChipGroup, confirm, EmptyState, IconButton, List, Screen, Skeleton, Subheading } from '../../src/ui'
import { ltr } from '../../src/i18n/bidi'

// Mirror of controller-service components/shared/AccountAddresses.tsx + AccountAddressForm.tsx (visitor).

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

// The loaded page: filter chips, then address cards.
function AddressesLoading() {
  return (
    <View>
      <View className="mb-4 flex-row gap-2">
        {[52, 86, 72].map((w, i) => (
          <Skeleton key={i} width={w} height={38} rounded="rounded-full" />
        ))}
      </View>
      <View className="gap-3">
        {[0, 1, 2].map(i => (
          <View key={i} className="flex-row gap-3 rounded-panel bg-surface-elevated p-4 dark:border dark:border-border-default">
            <View className="flex-1">
              <View className="mb-3 flex-row gap-1.5">
                <Skeleton width={72} height={24} rounded="rounded-full" />
                <Skeleton width={60} height={24} rounded="rounded-full" />
              </View>
              <View className="gap-2">
                <Skeleton height={16} width="45%" />
                <Skeleton height={12} width="85%" />
                <Skeleton height={12} width="65%" />
                <Skeleton height={12} width="40%" />
              </View>
            </View>
            <View className="flex-row gap-1">
              <Skeleton width={36} height={36} rounded="rounded-full" />
              <Skeleton width={36} height={36} rounded="rounded-full" />
            </View>
          </View>
        ))}
      </View>
    </View>
  )
}

export default function AddressesScreen() {
  const tr = useTranslations('mobile.addresses')
  const shared = useTranslations('mobile.accountShared')
  const common = useTranslations('common')
  const qc = useQueryClient()
  const user = useRequireAuth()
  const { data: addresses = [], isLoading } = useQuery({ queryKey: ['addresses'], queryFn: listAddresses, enabled: !!user })

  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<Address | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [formData, setFormData] = useState<FormData>({ ...emptyForm })
  const { pinLookupState, setPinLookupState, localities, setLocalities, handlePincodeChange } = usePincodeLookup(setFormData)
  const [filterType, setFilterType] = useState('all')
  const storeCountry = useStoreRegion().country
  const storeIsIndia = storeCountry === INDIA_REGION.country

  const filtered = useMemo(
    () => (filterType === 'all' ? addresses : addresses.filter(a => a.address_type === filterType || a.address_type === 'both')),
    [addresses, filterType]
  )

  const refresh = () => qc.invalidateQueries({ queryKey: ['addresses'] })

  const resetForm = () => {
    setShowForm(false)
    setEditing(null)
    setFormData({ ...emptyForm })
    setPinLookupState('idle')
    setLocalities([])
  }

  const handleSubmit = async () => {
    if (!addressPhoneOk(formData.phone, storeCountry)) return showToast(shared(storeIsIndia ? 'errors.invalidMobile' : 'errors.invalidPhone'), 'error')
    setIsSaving(true)
    try {
      const body = formData as unknown as Omit<Address, 'id'>
      if (editing) await updateAddress(editing.id, body)
      else await createAddress(body)
      await refresh()
      resetForm()
    } catch (err: any) {
      showToast(err?.message || tr('saveFailed'), 'error')
    } finally {
      setIsSaving(false)
    }
  }

  const handleAdd = () => {
    if (!user) return
    setEditing(null)
    setFormData({
      ...emptyForm,
      full_name: [user.firstName, user.lastName].filter(Boolean).join(' '),
      phone: fieldPhone(user.phone),
    })
    setPinLookupState('idle')
    setLocalities([])
    setShowForm(true)
  }

  const handleEdit = (a: Address) => {
    setEditing(a)
    setFormData({
      address_type: a.address_type,
      full_name: a.full_name,
      address_line1: a.address_line1,
      address_line2: a.address_line2 || '',
      landmark: a.landmark || '',
      city: a.city,
      state: a.state,
      postal_code: a.postal_code,
      country: a.country,
      // An Indian store's Indian rows keep today's body; any other country goes by its code.
      ...(a.country_code && a.country_code !== INDIA_REGION.country ? { country_code: a.country_code } : {}),
      phone: fieldPhone(a.phone),
      is_default: a.is_default,
    })
    setPinLookupState('found')
    setLocalities([])
    setShowForm(true)
  }

  const handleDelete = async (id: string) => {
    const ok = await confirm({
      title: tr('deleteTitle'),
      message: tr('deleteMessage'),
      confirmLabel: common('actions.delete'),
      destructive: true,
    })
    if (!ok) return
    try {
      await deleteAddress(id)
      await refresh()
      showToast(tr('deleted'), 'success')
    } catch (err: any) {
      showToast(err?.message || tr('deleteFailed'), 'error')
    }
  }

  const loading = !user || isLoading
  // i18n-keys: mobile.addresses.types.*
  const typeLabel = (type: string) => (tr.has(`types.${type}`) ? tr(`types.${type}`) : capital(type))

  const card = ({ item: a }: { item: Address }) => (
    <Card className="flex-row items-start gap-2">
      <View className="flex-1">
        <View className="mb-2 flex-row flex-wrap gap-1.5">
          <Badge label={typeLabel(a.address_type)} />
          {a.is_default ? <Badge label={tr('defaultBadge')} tone="success" /> : null}
        </View>
        <Subheading>{a.full_name}</Subheading>
        <BodySmall className="mt-0.5 text-foreground">{a.address_line1}</BodySmall>
        {!!a.address_line2 && <BodySmall>{a.address_line2}</BodySmall>}
        {!!a.landmark && <BodySmall>{tr('near', { landmark: a.landmark })}</BodySmall>}
        <BodySmall>
          {townLine(a, storeCountry)}
        </BodySmall>
        <BodySmall>{a.country}</BodySmall>
        <BodySmall className="mt-2">{tr('phone', { phone: ltr(a.phone) })}</BodySmall>
      </View>
      <View className="-mr-2 -mt-2 flex-row">
        <IconButton icon={Pencil} label={tr('editA11y', { name: a.full_name })} onPress={() => handleEdit(a)} />
        <IconButton icon={Trash2} label={tr('deleteA11y', { name: a.full_name })} color={status.danger} onPress={() => handleDelete(a.id)} />
      </View>
    </Card>
  )

  const addButton = <Button label={tr('addNew')} icon={Plus} onPress={handleAdd} />
  const sheet = (
    <AddressSheet
      open={showForm}
      formData={formData}
      setFormData={setFormData}
      editing={!!editing}
      isSaving={isSaving}
      pinLookupState={pinLookupState}
      localities={localities}
      onPincodeChange={handlePincodeChange}
      onSubmit={handleSubmit}
      onCancel={() => {
        setShowForm(false)
        setEditing(null)
      }}
    />
  )

  if (loading || addresses.length === 0) {
    return (
      <Screen title={tr('title')} loading={loading} skeleton={<AddressesLoading />} footer={loading ? undefined : addButton}>
        <EmptyState icon={MapPin} title={tr('emptyTitle')} message={tr('emptyMessage')} />
        <FeaturedProducts />
        {sheet}
      </Screen>
    )
  }

  return (
    <Screen title={tr('title')} mode="none" footer={addButton}>
      <List
        data={filtered}
        keyExtractor={a => a.id}
        renderItem={card}
        gap={12}
        footerBar
        ListHeaderComponent={
          <ChipGroup className="mb-4">
            {(['all', 'shipping', 'billing'] as const).map(f => (
              <Chip key={f} label={typeLabel(f)} selected={filterType === f} onPress={() => setFilterType(f)} />
            ))}
          </ChipGroup>
        }
        ListFooterComponent={<FeaturedProducts />}
      />
      {sheet}
    </Screen>
  )
}
