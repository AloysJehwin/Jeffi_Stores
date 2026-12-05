import { useRef } from 'react'
import { Linking, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BadgePercent, BellRing, Mail, MessageCircle, MessageSquare, Settings, Smartphone } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import {
  getNotificationPreferences, saveNotificationPreferences,
  type NotificationCategory, type NotificationChannel, type NotificationPreferences,
} from '../../src/api/notifications'
import { CATEGORY_META } from '../../src/components/push/categories'
import { usePushPermission } from '../../src/hooks/useNotifications'
import { getDeviceOffersOptIn, isBlocked, OFFERS_OPT_IN_KEY, setDeviceOffersOptIn, type PushPermission } from '../../src/lib/push'
import { useAuthStore } from '../../src/stores/authStore'
import { useFeatureFlags } from '../../src/components/account/hooks'
import { openPushPrompt } from '../../src/stores/pushPromptStore'
import {
  Button, ListGroup, ListRow, ListSkeleton, Notice, Screen, Switch, Text, TextButton, toast, type IconComponent,
} from '../../src/ui'

// Notification settings: the device permission, then categories × channels (signed in) or just this
// install's offers consent (signed out).

// A channel without a `label` is translated. i18n-keys: mobile.notificationSettings.channels.*
const CHANNELS: { id: NotificationChannel; label?: string; icon: IconComponent }[] = [
  { id: 'push', icon: Smartphone },
  { id: 'email', icon: Mail },
  { id: 'sms', label: 'SMS', icon: MessageSquare },
  { id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
]

function PermissionNotice({ permission }: { permission: PushPermission | undefined }) {
  const tr = useTranslations('mobile.notificationSettings')
  if (!permission) return null
  if (permission.granted) {
    return (
      <Notice tone="success" className="mb-6">
        <Text className="text-sm leading-5 text-green-800 dark:text-green-300">{tr('permissionOn')}</Text>
        <TextButton label={tr('manage')} onPress={() => void Linking.openSettings()} className="mt-1" />
      </Notice>
    )
  }
  const blocked = isBlocked(permission)
  return (
    <Notice className="mb-6">
      <Text className="text-sm leading-5 text-accent-800 dark:text-accent-200">
        {blocked ? tr('blocked') : tr('off')}
      </Text>
      <View className="mt-3">
        <Button
          size="sm"
          block={false}
          icon={blocked ? Settings : BellRing}
          label={blocked ? tr('openSettings') : tr('turnOn')}
          onPress={() => (blocked ? void Linking.openSettings() : openPushPrompt('settings'))}
        />
      </View>
    </Notice>
  )
}

function SignedOutSettings({ permission }: { permission: PushPermission | undefined }) {
  const tr = useTranslations('mobile.notificationSettings')
  const router = useRouter()
  const qc = useQueryClient()
  const { data: offers = false } = useQuery({ queryKey: OFFERS_OPT_IN_KEY, queryFn: () => getDeviceOffersOptIn().then(v => v ?? false) })

  const toggle = async (on: boolean) => {
    qc.setQueryData(OFFERS_OPT_IN_KEY, on)
    try {
      await setDeviceOffersOptIn(on)
      if (on && permission && !permission.granted && !isBlocked(permission)) openPushPrompt('settings')
    } catch {
      qc.setQueryData(OFFERS_OPT_IN_KEY, !on)
      toast.error(tr('saveFailed'))
    }
  }

  return (
    <View className="gap-6">
      <ListGroup title={tr('thisDevice')}>
        <ListRow
          title={tr('offersTitle')}
          subtitle={tr('offersSubtitle')}
          icon={BadgePercent}
          trailing={<Switch value={offers} onChange={toggle} label={tr('offersTitle')} />}
        />
      </ListGroup>
      <Notice>
        <Text className="text-sm leading-5 text-accent-800 dark:text-accent-200">{tr('signInNotice')}</Text>
        <View className="mt-3">
          <Button size="sm" block={false} label={tr('signIn')} onPress={() => router.push('/(auth)/login')} />
        </View>
      </Notice>
    </View>
  )
}

export default function NotificationSettingsScreen() {
  const tr = useTranslations('mobile.notificationSettings')
  const qc = useQueryClient()
  const userId = useAuthStore(s => s.user?.id ?? null)
  const authLoading = useAuthStore(s => s.isLoading)
  const { data: permission } = usePushPermission()
  // SMS / WhatsApp rows only while their Site Controls switch is on.
  const flags = useFeatureFlags()
  const channels = CHANNELS.filter(ch => (ch.id === 'sms' ? flags.smsEnabled : ch.id === 'whatsapp' ? flags.whatsappEnabled : true))
  const key = ['notification-preferences', userId]
  const prefs = useQuery({ queryKey: key, queryFn: getNotificationPreferences, enabled: !!userId })
  // A server reply only replaces the cache once no other save is in flight, so quick toggles don't flicker.
  const inflight = useRef(0)

  const setChannel = (category: NotificationCategory, channel: NotificationChannel, value: boolean) =>
    qc.setQueryData<NotificationPreferences>(key, d =>
      d ? { ...d, categories: d.categories.map(c => (c.category === category ? { ...c, [channel]: value } : c)) } : d,
    )

  const save = async (category: NotificationCategory, channel: NotificationChannel, value: boolean) => {
    setChannel(category, channel, value)
    inflight.current += 1
    try {
      const next = await saveNotificationPreferences([{ category, [channel]: value }])
      if (inflight.current === 1) qc.setQueryData(key, next)
    } catch {
      setChannel(category, channel, !value)
      toast.error(tr('saveFailed'))
    } finally {
      inflight.current -= 1
    }
  }

  const data = prefs.data

  return (
    <Screen
      title={tr('title')}
      loading={authLoading || (!!userId && prefs.isLoading)}
      skeleton={
        <View className="gap-6">
          <ListSkeleton rows={4} />
          <ListSkeleton rows={4} />
        </View>
      }
      error={userId && !data ? prefs.error : undefined}
      onRetry={() => prefs.refetch()}
    >
      <PermissionNotice permission={permission} />
      {!userId ? (
        <SignedOutSettings permission={permission} />
      ) : data ? (
        data.categories.map(c => {
          const meta = CATEGORY_META[c.category]
          return (
            <View key={c.category} className="mb-6">
              {c.category === 'offers' && data.marketing_opt_out ? (
                <Notice className="mb-4">
                  {tr('unsubscribed')}
                </Notice>
              ) : null}
              <ListGroup title={meta.label}>
                {channels.map(ch => {
                  const channel = ch.label ?? tr(`channels.${ch.id}`)
                  return (
                    <ListRow
                      key={ch.id}
                      title={channel}
                      icon={ch.icon}
                      trailing={<Switch value={c[ch.id]} onChange={v => void save(c.category, ch.id, v)} label={tr('switchLabel', { category: meta.label, channel })} />}
                    />
                  )
                })}
              </ListGroup>
              <Text className="mt-2 px-1 text-[13px] leading-[18px] text-foreground-muted">{meta.description}</Text>
            </View>
          )
        })
      ) : null}
    </Screen>
  )
}
