import { useState } from 'react'
import { Linking, View } from 'react-native'
import { useQueryClient } from '@tanstack/react-query'
import { BellRing, Settings, ShieldCheck, Truck } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { BottomSheet, Button, Notice, SheetFooter, SheetHeader, Text, toast, type IconComponent } from '../../ui'
import { usePushPermission } from '../../hooks/useNotifications'
import { isBlocked, markSoftAskDeclined, PUSH_PERMISSION_KEY, requestPushPermission, syncPushDevice } from '../../lib/push'
import { usePushPromptStore, type PushPromptReason } from '../../stores/pushPromptStore'
import { useTokens } from '../../theme'

// The soft ask: explains push first, and only "Turn on" shows the Android 13 system prompt.

// i18n-keys: mobile.pushPrompt.reasons.*, mobile.pushPrompt.points.*
const POINTS: { icon: IconComponent; key: string }[] = [
  { icon: Truck, key: 'delivery' },
  { icon: ShieldCheck, key: 'alerts' },
  { icon: Settings, key: 'choose' },
]

export function PushPermissionSheetHost() {
  const reason = usePushPromptStore(s => s.reason)
  const close = usePushPromptStore(s => s.close)
  // The last copy stays mounted while the sheet slides away.
  const [shown, setShown] = useState<PushPromptReason | null>(reason)
  if (reason && reason !== shown) setShown(reason)
  const dismiss = () => {
    void markSoftAskDeclined()
    close()
  }
  return (
    <BottomSheet open={!!reason} onClose={dismiss}>
      {shown ? <PushPermissionContent reason={shown} onDismiss={dismiss} onDone={close} /> : null}
    </BottomSheet>
  )
}

function PushPermissionContent({ reason, onDismiss, onDone }: { reason: PushPromptReason; onDismiss: () => void; onDone: () => void }) {
  const t = useTokens()
  const tr = useTranslations('mobile.pushPrompt')
  const qc = useQueryClient()
  const { data: permission } = usePushPermission()
  const [busy, setBusy] = useState(false)
  const blocked = isBlocked(permission)

  const turnOn = async () => {
    setBusy(true)
    try {
      const p = await requestPushPermission()
      qc.setQueryData(PUSH_PERMISSION_KEY, p)
      if (p.granted) {
        onDone()
        toast.success(tr('on'))
        void syncPushDevice()
      } else {
        onDismiss()
      }
    } catch {
      toast.error(tr('failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <View>
      <View className="mb-4 mt-1 h-14 w-14 items-center justify-center rounded-panel bg-accent-50 dark:bg-accent-900/30">
        <BellRing size={28} color={t.accent600} />
      </View>
      <SheetHeader title={tr(`reasons.${reason}.title`)} subtitle={tr(`reasons.${reason}.subtitle`)} />
      <View className="gap-3">
        {POINTS.map(({ icon: Icon, key }) => (
          <View key={key} className="flex-row items-center gap-3">
            <View className="h-9 w-9 items-center justify-center rounded-xl bg-surface-secondary">
              <Icon size={18} color={t.foregroundSecondary} />
            </View>
            <Text className="flex-1 text-[15px] text-foreground">{tr(`points.${key}`)}</Text>
          </View>
        ))}
      </View>
      {blocked ? <Notice className="mt-5">{tr('blocked')}</Notice> : null}
      <SheetFooter>
        <View className="gap-2">
          {blocked ? (
            <Button
              label={tr('openSettings')}
              onPress={() => {
                onDone()
                void Linking.openSettings()
              }}
            />
          ) : (
            <Button label={tr('turnOn')} loading={busy} haptics onPress={turnOn} />
          )}
          <Button label={tr('notNow')} variant="ghost" size="md" disabled={busy} onPress={onDismiss} />
        </View>
      </SheetFooter>
    </View>
  )
}
