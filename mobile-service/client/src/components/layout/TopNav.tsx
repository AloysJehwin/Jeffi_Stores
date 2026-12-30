import { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { Image } from 'expo-image'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { KeyboardEvents } from 'react-native-keyboard-controller'
import { useRouter } from 'expo-router'
import { useColorScheme } from 'nativewind'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'use-intl'
import { Clock, ImageIcon, Layers, Search, Sparkles, X } from 'lucide-react-native'
import { ChevronRight } from '../../ui/dir-icons'
import { api } from '../../api/client'
import { useStoreConfig } from '../../hooks/useStoreConfig'
import { useAuthStore } from '../../stores/authStore'
import { packMoney } from '../../lib/pack'
import PackNote from '../product/PackNote'
import type { SoldPack } from '../../../../../infra/shared/api-contracts/src/sold-as'
import { pickUnitPrice } from '../cart/lines'
import { accent, useTokens } from '../../theme'
import { Button, Card, EmptyState, IconButton, Overline, Overlay, Skeleton, Text, TextButton, TextField, useElevation, type FieldRef } from '../../ui'
import { MenuButton } from './MenuButton'
import { StoreLogo } from './StoreLogo'

// Mirror of controller-service visitor/Header.tsx + SearchBar.tsx at the mobile breakpoint; the menu is MenuButton.

interface SearchProduct {
  id: string
  name: string
  slug: string
  base_price: number | string
  price_ex_gst: number | string | null
  has_variants: boolean
  variant_min_price: number | string | null
  /** Sold only by the pack: the prices are one pack's. */
  pack?: SoldPack
  product_images: Array<{ image_url: string; thumbnail_url: string; is_primary: boolean }> | null
}
interface SearchCategory { id: string; name: string; slug: string }
interface SearchBrand extends SearchCategory { logo_url: string | null }
interface SearchResult { products: SearchProduct[]; categories: SearchCategory[]; brands?: SearchBrand[] }

function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim()
  const idx = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1
  if (idx === -1) return <>{text}</>
  return (
    <>
      {text.slice(0, idx)}
      <Text className="bg-accent-100 dark:bg-accent-900/40 text-accent-700 dark:text-accent-300 font-semibold">
        {text.slice(idx, idx + q.length)}
      </Text>
      {text.slice(idx + q.length)}
    </>
  )
}

/** Product result rows while a search runs: thumb, name, price. */
function ResultsSkeleton() {
  const tr = useTranslations('mobile.nav.search')
  return (
    <View className="py-1" accessible accessibilityLabel={tr('searching')}>
      <View className="px-4 pt-3 pb-1.5">
        <Skeleton height={10} width={64} rounded="rounded" />
      </View>
      {(['70%', '55%', '80%', '62%'] as const).map((w, i) => (
        <View key={i} className="flex-row items-center gap-3 px-4 py-2.5">
          <Skeleton width={40} height={40} />
          <View className="flex-1 gap-1.5">
            <Skeleton height={13} width={w} />
            <Skeleton height={10} width={56} rounded="rounded" />
          </View>
        </View>
      ))}
    </View>
  )
}

interface TopNavProps {
  onSearchPress?: () => void
}

export default function TopNav({ onSearchPress }: TopNavProps) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const t = useTokens()
  const tr = useTranslations('mobile.nav')
  const home = useTranslations('mobile.home')
  const common = useTranslations('common')
  const qc = useQueryClient()
  const { colorScheme } = useColorScheme()
  const isDark = colorScheme === 'dark'
  const barShadow = useElevation('raised')
  const fieldShadow = useElevation('overlay')
  const user = useAuthStore(s => s.user)
  const { identity, flags } = useStoreConfig()

  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [kb, setKb] = useState(0)
  const inputRef = useRef<FieldRef>(null)

  // Recent searches, refetched each time the overlay opens (web: GET on open).
  const historyKey = ['search-history', user?.id ?? null]
  const { data: history = [] } = useQuery({
    queryKey: historyKey,
    queryFn: () => api<{ history: string[] }>('/api/user/search-history').then(d => (Array.isArray(d.history) ? d.history : [])).catch(() => []),
    enabled: searchOpen,
    staleTime: 0,
  })

  useEffect(() => {
    const id = setTimeout(() => setDebounced(query), 200)
    return () => clearTimeout(id)
  }, [query])

  const live = query.trim().length >= 2 && debounced.trim().length >= 2
  const { data: results, isFetching } = useQuery({
    queryKey: ['search', debounced],
    queryFn: () => api<SearchResult>(`/api/search?q=${encodeURIComponent(debounced)}`),
    enabled: searchOpen && debounced.trim().length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  })
  const categories = live ? results?.categories ?? [] : []
  const brands = live ? results?.brands ?? [] : []
  const products = live ? results?.products ?? [] : []
  const isLoading = live && isFetching

  useEffect(() => {
    if (!searchOpen) return
    // In window coordinates on edge-to-edge Android too (RN's event leaves out the nav bar).
    const show = KeyboardEvents.addListener('keyboardDidShow', e => setKb(e.height))
    const hide = KeyboardEvents.addListener('keyboardDidHide', () => setKb(0))
    return () => { show.remove(); hide.remove() }
  }, [searchOpen])

  // ── Search ──
  const openSearch = () => (onSearchPress ? onSearchPress() : setSearchOpen(true))
  const closeSearch = () => {
    setSearchOpen(false)
    setQuery('')
    setDebounced('')
  }
  const saveHistory = (term: string) => {
    const cleaned = term.trim()
    if (!cleaned) return
    api('/api/user/search-history', { method: 'POST', body: JSON.stringify({ query: cleaned }) }).catch(() => {})
    qc.setQueryData<string[]>(historyKey, prev => [cleaned, ...(prev ?? []).filter(q => q.toLowerCase() !== cleaned.toLowerCase())].slice(0, 5))
  }
  const clearHistory = () => {
    api('/api/user/search-history', { method: 'DELETE' }).catch(() => {})
    qc.setQueryData<string[]>(historyKey, [])
  }
  const searchFor = (q: string) => {
    closeSearch()
    router.push({ pathname: '/(tabs)/products', params: { search: q.trim() } })
  }
  const submit = () => {
    if (!query.trim()) return
    saveHistory(query)
    searchFor(query)
  }

  const showHistoryPanel = searchOpen && query.trim().length === 0 && history.length > 0
  const showResultsPanel = searchOpen && !showHistoryPanel && (query.trim().length >= 2 || isLoading)
  const hasResults = categories.length > 0 || brands.length > 0 || products.length > 0
  const panelMax = Math.min(height - 128, height - insets.top - 12 - 56 - 12 - kb - 16)

  const iconColor = t.foregroundSecondary

  return (
    <>
      <View
        style={[{ paddingTop: insets.top, zIndex: 40 }, barShadow]}
        className="bg-surface-elevated dark:border-b dark:border-border-default"
      >
        <View className="px-3 h-16 flex-row items-center justify-between gap-3">
          <Pressable onPress={() => router.navigate('/(tabs)')} className="flex-row items-center gap-2 shrink" accessibilityRole="link" accessibilityLabel={tr('homeLink', { name: identity.name })}>
            <StoreLogo uri={identity.logoUrl} name={identity.name} size={32} />
            <Text className="text-base font-bold text-secondary-500 dark:text-primary-400 shrink" numberOfLines={1}>
              {identity.name}
            </Text>
          </Pressable>

          <View className="flex-row items-center gap-1 shrink-0">
            <IconButton icon={Search} label={common('actions.search')} color={iconColor} onPress={openSearch} />
            {user ? (
              <IconButton icon={Sparkles} label={tr('assistant')} color={iconColor} onPress={() => router.push('/info/support-chat')} />
            ) : null}
            {/* Cart, notifications and account moved into the menu to keep the bar to three icons. */}
            <MenuButton />
          </View>
        </View>
      </View>

      {/* Search overlay */}
      <Overlay open={searchOpen} onClose={closeSearch} closeLabel={tr('search.close')}>
        <View style={{ position: 'absolute', top: insets.top + 12, left: 16, right: 16, alignSelf: 'center', maxWidth: 640 }}>
          {/* Opaque under the field's translucent focus tint. */}
          <View style={fieldShadow} className="rounded-field bg-surface-elevated">
            <TextField
              ref={inputRef}
              autoFocus
              icon={Search}
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={submit}
              accessibilityLabel={common('actions.search')}
              placeholder={tr('search.placeholder')}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
              suffix={
                <View className="ml-1 flex-row items-center gap-1">
                  {query.length > 0 ? (
                    <IconButton
                      icon={X}
                      label={tr('search.clearText')}
                      variant="tinted"
                      size="xs"
                      onPress={() => {
                        setQuery('')
                        setDebounced('')
                        inputRef.current?.focus()
                      }}
                    />
                  ) : null}
                  <IconButton icon={X} label={tr('search.close')} size="sm" color={t.foregroundSecondary} onPress={closeSearch} />
                </View>
              }
            />
          </View>

          {showHistoryPanel && (
            <Card elevation="floating" padded={false} className="mt-3 overflow-hidden">
              <View className="flex-row items-center justify-between px-4 pb-1 pt-3">
                <Overline>{tr('search.recent')}</Overline>
                <TextButton label={common('actions.clear')} tone="muted" onPress={clearHistory} accessibilityLabel={tr('search.clearRecent')} />
              </View>
              <View className="py-1">
                {history.map(q => (
                  <Pressable key={q} accessibilityRole="button" accessibilityLabel={tr('search.searchFor', { query: q })} onPress={() => searchFor(q)} className="min-h-[44px] flex-row items-center gap-3 px-4 py-2.5 active:bg-surface-secondary">
                    <View className="h-7 w-7 items-center justify-center rounded-md bg-surface-secondary">
                      <Clock size={14} color={t.foregroundMuted} />
                    </View>
                    <Text className="text-sm text-foreground">{q}</Text>
                  </Pressable>
                ))}
              </View>
            </Card>
          )}

          {showResultsPanel && (
            <Card elevation="floating" padded={false} className="mt-3 overflow-hidden">
              <ScrollView style={{ maxHeight: Math.max(panelMax, 120) }} keyboardShouldPersistTaps="handled">
                {isLoading ? (
                  <ResultsSkeleton />
                ) : hasResults ? (
                  <View className="py-1">
                    {categories.length > 0 && (
                      <>
                        <Overline className="px-4 pb-1 pt-2">{tr('search.categories')}</Overline>
                        {categories.map(cat => (
                          <Pressable
                            key={cat.id}
                            accessibilityRole="button"
                            accessibilityLabel={tr('search.categoryLabel', { name: cat.name })}
                            onPress={() => {
                              saveHistory(query)
                              closeSearch()
                              router.push(`/category/${cat.slug}`)
                            }}
                            className="min-h-[44px] flex-row items-center gap-3 px-4 py-2.5 active:bg-surface-secondary"
                          >
                            <View className="h-7 w-7 items-center justify-center rounded-md bg-accent-100 dark:bg-accent-900/30">
                              <Layers size={14} color={isDark ? accent[400] : accent[600]} />
                            </View>
                            <Text className="flex-1 text-sm text-foreground">
                              <Highlight text={cat.name} query={query} />
                            </Text>
                          </Pressable>
                        ))}
                      </>
                    )}

                    {brands.length > 0 && (
                      <>
                        <Overline className="px-4 pb-1 pt-3">{tr('search.brands')}</Overline>
                        {brands.map(brand => (
                          <Pressable
                            key={brand.id}
                            accessibilityRole="button"
                            accessibilityLabel={tr('search.brandLabel', { name: brand.name })}
                            onPress={() => {
                              saveHistory(query)
                              closeSearch()
                              router.push(`/brands/${brand.slug}`)
                            }}
                            className="min-h-[44px] flex-row items-center gap-3 px-4 py-2.5 active:bg-surface-secondary"
                          >
                            <View className="h-7 w-7 items-center justify-center overflow-hidden rounded-md border border-border-default bg-surface-secondary">
                              {brand.logo_url ? (
                                <Image source={{ uri: brand.logo_url }} recyclingKey={brand.logo_url} accessible={false} contentFit="contain" style={{ width: 24, height: 24 }} />
                              ) : (
                                <Text className="text-xs font-semibold text-foreground-secondary">{brand.name.charAt(0).toUpperCase()}</Text>
                              )}
                            </View>
                            <Text className="flex-1 text-sm text-foreground">
                              <Highlight text={brand.name} query={query} />
                            </Text>
                          </Pressable>
                        ))}
                      </>
                    )}

                    {products.length > 0 && (
                      <>
                        <Overline className="px-4 pb-1 pt-3">{tr('search.products')}</Overline>
                        {products.map(product => {
                          const img = product.product_images?.find(i => i.is_primary) || product.product_images?.[0]
                          const price = product.has_variants && product.variant_min_price ? product.variant_min_price : pickUnitPrice(product.base_price, product.price_ex_gst, flags.gstEnabled)
                          const priceText = packMoney(price, product.pack)
                          return (
                            <Pressable
                              key={product.id}
                              accessibilityRole="button"
                              accessibilityLabel={
                                product.has_variants ? tr('search.productFromLabel', { name: product.name, price: priceText }) : `${product.name}, ${priceText}`
                              }
                              onPress={() => {
                                saveHistory(query)
                                closeSearch()
                                router.push(`/product/${product.slug}`)
                              }}
                              className="min-h-[44px] flex-row items-center gap-3 px-4 py-2.5 active:bg-surface-secondary"
                            >
                              <View className="h-10 w-10 items-center justify-center overflow-hidden rounded-lg border border-border-default bg-surface-secondary">
                                {img ? (
                                  <Image source={{ uri: img.thumbnail_url }} recyclingKey={img.thumbnail_url} accessible={false} contentFit="contain" style={{ width: 36, height: 36 }} />
                                ) : (
                                  <ImageIcon size={20} strokeWidth={1} color={t.foregroundMuted} />
                                )}
                              </View>
                              <View className="min-w-0 flex-1">
                                <Text className="text-sm font-medium text-foreground" numberOfLines={1}>
                                  <Highlight text={product.name} query={query} />
                                </Text>
                                <Text className="mt-0.5 text-xs font-semibold text-accent-600 dark:text-accent-400">
                                  {product.has_variants ? home('fromPrice', { price: priceText }) : priceText}
                                </Text>
                                <PackNote pack={product.pack} />
                              </View>
                              <ChevronRight size={16} color={t.foregroundMuted} />
                            </Pressable>
                          )
                        })}
                      </>
                    )}

                    <View className="border-t border-border-default px-3 py-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={Search}
                        label={tr('search.seeAll', { query })}
                        onPress={() => {
                          saveHistory(query)
                          searchFor(query)
                        }}
                      />
                    </View>
                  </View>
                ) : query.trim().length >= 2 ? (
                  <EmptyState icon={Search} title={tr('search.noResults', { query })} message={tr('search.tryDifferent')} />
                ) : null}
              </ScrollView>
            </Card>
          )}
        </View>
      </Overlay>

    </>
  )
}
