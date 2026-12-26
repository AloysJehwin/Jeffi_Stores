import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { ArrowLeftRight, Check, CircleCheck, CircleX, ExternalLink, Lock, RefreshCw, ShieldCheck, Truck } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { Badge, Button, ModalSheet, Overline, Text, TextField, TONES, type IconComponent } from '../../ui'
import { checkDelivery } from '../../api/pdp'
import { perkTiles, type PerkTile } from '../../lib/europe'
import { money } from '../../lib/format'
import { openHref } from '../../lib/links'
import { useUpdateChannelsLabel } from '../account/hooks'
import { useStoreConfig } from '../../hooks/useStoreConfig'
import { useIsEuropeanStore, useStoreIsIndia } from '../../stores/regionStore'
import { primary, status, useTokens } from '../../theme'
import { ltr } from '../../i18n/bidi'

// Mirror of the DeliveryInfo perks grid + policy popup and the PincodeChecker in ProductDetailClient.tsx.
// i18n-keys: mobile.delivery.pincode.*

export interface PolicyProps {
  returnAllowed: boolean
  returnDays: number
  replacementAllowed: boolean
  replacementDays: number
  isCodAllowed?: boolean
  freeShippingThreshold?: number
}

type Tone = 'blue' | 'green' | 'red' | 'orange' | 'purple'
// Tiles from the shared tones; icons in the nearest token colour (there's no blue token, so delivery is brand).
const TONE_BG: Record<Tone, string> = {
  blue: TONES.accent.bg,
  green: TONES.success.bg,
  red: TONES.danger.bg,
  orange: TONES.progress.bg,
  purple: TONES.transit.bg,
}

interface Policy {
  icon: IconComponent
  label: string
  /** The label is a sentence, so it wraps by itself. */
  sentence?: boolean
  sub: string
  detail: string
  bullets: string[]
  tone: Tone
  href: string
  hrefLabel: string
}

function PerkIcon({ item }: { item: Policy }) {
  const t = useTokens()
  const colour: Record<Tone, string> = { blue: t.accent600, green: status.success, red: status.danger, orange: primary[600], purple: status.digital }
  const Icon = item.icon
  return (
    <View className={`h-10 w-10 shrink-0 items-center justify-center rounded-xl ${TONE_BG[item.tone]}`}>
      <Icon size={24} strokeWidth={1.75} color={colour[item.tone]} />
    </View>
  )
}

export function DeliveryInfo({
  returnAllowed,
  returnDays,
  replacementAllowed,
  replacementDays,
  isCodAllowed,
  freeShippingThreshold = 500,
}: PolicyProps) {
  const router = useRouter()
  const t = useTokens()
  const tr = useTranslations('mobile.delivery')
  const updatesVia = useUpdateChannelsLabel()
  // UPI, net banking, wallets, cash on delivery and courier pickups are India's; in Europe goods go back without their
  // packaging, and a fault may be reported after 48 hours too. The contact line names the store's own address, or is left out.
  const abroad = !useStoreIsIndia()
  const europe = useIsEuropeanStore()
  const storeEmail = useStoreConfig().identity?.email
  const cod = !!isCodAllowed && !abroad
  const [active, setActive] = useState<Policy | null>(null)
  // The last policy stays in the sheet while it slides away.
  const [shown, setShown] = useState<Policy | null>(null)
  if (active && active !== shown) setShown(active)

  const amount = money(freeShippingThreshold, 'loose')
  const contact = storeEmail ? [tr('noReplacement.contact', { email: ltr(storeEmail) })] : []
  const items: Record<PerkTile | 'payment', Policy> = {
    free: {
      icon: Truck,
      label: tr('free.label'),
      sub: tr('free.sub', { amount }),
      detail: tr('free.detail', { amount }),
      bullets: [tr('free.days'), tr('free.sameDay'), tr('free.tracking', { channels: updatesVia }), ...(abroad ? [] : [tr('free.coverage')])],
      tone: 'blue',
      href: '/legal/shipping-policy',
      hrefLabel: tr('free.link'),
    },
    returns: {
      icon: RefreshCw,
      label: returnAllowed ? tr('returns.label') : tr('noReturns.label'),
      sub: returnAllowed ? tr('returns.sub', { days: returnDays }) : tr('noReturns.sub'),
      detail: returnAllowed ? tr('returns.detail', { days: returnDays }) : tr('noReturns.detail'),
      bullets: returnAllowed
        ? [tr('returns.raise', { days: returnDays }), ...(europe ? [] : [tr('returns.unused')]), ...(abroad ? [] : [tr('returns.refund'), tr('returns.pickup')])]
        : [tr('noReturns.review'), ...(europe ? [] : [tr('noReturns.damaged')]), tr('noReturns.wrong'), tr('noReturns.team')],
      tone: returnAllowed ? 'green' : 'red',
      href: '/legal/return-refund-policy',
      hrefLabel: tr('returns.link'),
    },
    replacement: {
      icon: ArrowLeftRight,
      label: replacementAllowed ? tr('replacement.label') : tr('noReplacement.label'),
      sub: replacementAllowed ? tr('replacement.sub', { days: replacementDays }) : tr('noReplacement.sub'),
      detail: replacementAllowed ? tr('replacement.detail', { days: replacementDays }) : tr('noReplacement.detail'),
      bullets: replacementAllowed
        ? [tr('replacement.request', { days: replacementDays }), tr('replacement.applicable'), tr('replacement.photos'), tr('replacement.dispatched')]
        : [tr('noReplacement.damaged'), tr('noReplacement.incorrect'), tr('noReplacement.warranty'), ...contact],
      tone: replacementAllowed ? 'orange' : 'red',
      href: '/legal/return-refund-policy',
      hrefLabel: tr('returns.link'),
    },
    faulty: {
      icon: ArrowLeftRight,
      label: tr('faulty.label'),
      sentence: true,
      sub: tr('faulty.sub'),
      detail: tr('faulty.detail'),
      bullets: contact,
      tone: 'orange',
      href: '/legal/return-refund-policy',
      hrefLabel: tr('returns.link'),
    },
    genuine: {
      icon: ShieldCheck,
      label: tr('genuine.label'),
      sub: tr('genuine.sub'),
      detail: tr('genuine.detail'),
      bullets: [tr('genuine.sourced'), tr('genuine.noFakes'), tr('genuine.inspection'), tr('genuine.warranty')],
      tone: 'purple',
      href: '/legal/warranty-policy',
      hrefLabel: tr('genuine.link'),
    },
    payment: {
      icon: Lock,
      label: tr('payment.label'),
      sub: tr('payment.sub'),
      detail: tr('payment.detail'),
      bullets: [
        tr('payment.ssl'),
        ...(abroad ? [] : [tr('payment.accepted')]),
        cod ? tr('payment.codAvailable') : tr('payment.prepaidOnly'),
        tr('payment.confirmation'),
      ],
      tone: 'green',
      href: '/legal/terms-and-conditions',
      hrefLabel: tr('payment.link'),
    },
  }
  const methods = abroad
    ? []
    : [
    { id: 'upi', label: 'UPI' },
    { id: 'cards', label: tr('payment.cards') },
    { id: 'netBanking', label: tr('payment.netBanking') },
    { id: 'wallets', label: tr('payment.wallets') },
  ]
  // An odd last tile takes the row.
  const grid = perkTiles({ abroad, europe, freeAbove: freeShippingThreshold }).map(k => items[k])

  return (
    <View className="gap-3">
      <View className="flex-row flex-wrap gap-3">
        {grid.map((item, i) => (
          <Pressable
            key={i}
            onPress={() => setActive(item)}
            style={{ flexBasis: '45%', flexGrow: 1 }}
            accessibilityRole="button"
            accessibilityLabel={`${item.label}, ${item.sub}`}
            className="flex-row items-start gap-2.5 overflow-hidden rounded-field border border-border-default bg-surface p-3 active:bg-surface-secondary"
          >
            <View className="mt-0.5">
              <PerkIcon item={item} />
            </View>
            <View className="min-w-0 flex-1">
              {/* A line per word, each shrinking to fit, so a long word ("Replacement") never splits at large font sizes. */}
              {(item.sentence ? [item.label] : item.label.split(' ')).map((w, j) => (
                <Text key={j} className="text-sm font-semibold leading-tight text-foreground" numberOfLines={item.sentence ? 3 : 1} adjustsFontSizeToFit minimumFontScale={0.6}>
                  {w}
                </Text>
              ))}
              <Text className="mt-0.5 text-[11px] leading-snug text-foreground-muted">{item.sub}</Text>
            </View>
          </Pressable>
        ))}
      </View>

      <Pressable
        onPress={() => setActive(items.payment)}
        accessibilityRole="button"
        accessibilityLabel={tr('payment.label')}
        className="w-full flex-row items-center gap-2.5 rounded-field border border-border-default bg-surface px-3 py-2.5 active:bg-surface-secondary"
      >
        <PerkIcon item={items.payment} />
        <Text className="w-16 shrink-0 text-[11px] font-medium leading-tight text-foreground-muted" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>
          {tr('payment.short')}
        </Text>
        <View className="ml-2 flex-1 flex-row flex-wrap items-center gap-1">
          {methods.map(m => (
            <Badge key={m.id} label={m.label} size="sm" />
          ))}
          {cod ? <Badge label={tr('payment.cod')} tone="warning" size="sm" /> : null}
        </View>
      </Pressable>

      <ModalSheet
        open={!!active}
        onClose={() => setActive(null)}
        title={shown?.label}
        subtitle={shown?.sub}
        footer={
          shown ? (
            <Button
              label={shown.hrefLabel}
              variant="secondary"
              icon={ExternalLink}
              onPress={() => {
                const href = shown.href
                setActive(null)
                openHref(router, href)
              }}
            />
          ) : null
        }
      >
        {shown ? (
          <View className="gap-4">
            <Text className="text-[15px] leading-[22px] text-foreground-secondary">{shown.detail}</Text>
            <View className="gap-2.5">
              {shown.bullets.map((b, i) => (
                <View key={i} className="flex-row items-start gap-2.5">
                  <View className="mt-0.5">
                    <Check size={16} strokeWidth={2.5} color={t.accent500} />
                  </View>
                  <Text className="flex-1 text-sm leading-5 text-foreground-secondary">{b}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </ModalSheet>
    </View>
  )
}

export function PincodeChecker() {
  const tr = useTranslations('mobile.delivery')
  // The check asks the courier about an Indian PIN code; stores abroad show none.
  const abroad = !useStoreIsIndia()
  const [pincode, setPincode] = useState('')
  // `message` is the server's; `error` is ours, worded at render.
  const [result, setResult] = useState<{ ok: boolean; message?: string; error?: 'invalid' | 'failed' } | null>(null)
  const [checking, setChecking] = useState(false)

  const check = async () => {
    const p = pincode.trim()
    if (!/^\d{6}$/.test(p)) {
      setResult({ ok: false, error: 'invalid' })
      return
    }
    setChecking(true)
    setResult(null)
    try {
      const data = await checkDelivery(p)
      setResult({ ok: data.serviceable, message: data.message })
    } catch {
      setResult({ ok: false, error: 'failed' })
    } finally {
      setChecking(false)
    }
  }

  if (abroad) return null
  return (
    <View className="mt-3 rounded-field border border-border-default bg-surface-elevated p-3">
      <Overline className="mb-2 text-foreground-secondary">{tr('pincode.title')}</Overline>
      <View className="flex-row items-start gap-2">
        <TextField
          value={pincode}
          onChangeText={v => {
            setPincode(v.replace(/\D/g, ''))
            setResult(null)
          }}
          onSubmitEditing={check}
          keyboardType="number-pad"
          maxLength={6}
          placeholder={tr('pincode.placeholder')}
          accessibilityLabel={tr('pincode.label')}
          containerClassName="flex-1"
        />
        <Button label={tr('pincode.check')} loading={checking} loadingLabel={tr('pincode.checking')} variant="secondary" block={false} onPress={check} />
      </View>
      {result ? (
        <View accessibilityLiveRegion="polite" className="mt-2 flex-row items-center gap-1.5">
          {result.ok ? <CircleCheck size={14} color={status.success} /> : <CircleX size={14} color={status.danger} />}
          <Text className={`flex-1 text-xs font-medium ${result.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
            {result.error ? tr(`pincode.${result.error}`) : result.message}
          </Text>
        </View>
      ) : null}
    </View>
  )
}
