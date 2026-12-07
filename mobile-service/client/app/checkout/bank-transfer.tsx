import { useState } from 'react'
import { View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import * as Clipboard from 'expo-clipboard'
import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'
import { Calendar, Camera, CircleCheck, CircleX, Clock, Copy, FileText, Images, X } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import {
  Button, Card, DateField, EmptyState, ErrorState, FieldError, FieldFrame, IconButton, Label, Notice, Screen, ScreenHeader, Text, TextField,
  formatDate, toast,
} from '../../src/ui'
import { getBankTransfer, sendBankProof, type BankTransferInfo, type ProofFile } from '../../src/api/bankTransfer'
import { useRequireAuth } from '../../src/components/account/hooks'
import { money } from '../../src/components/cart/lines'
import { useTokens } from '../../src/theme'

// Mirror of the web's components/payments/BankTransferClient: the account to pay, then the proof.

const POLL_MS = 20_000
const DOCUMENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const fromAsset = (a: ImagePicker.ImagePickerAsset): ProofFile => {
  const type = a.mimeType || 'image/jpeg'
  return { uri: a.uri, name: a.fileName || `receipt-${Date.now()}.${type === 'image/png' ? 'png' : 'jpg'}`, type, size: a.fileSize ?? null }
}

export default function BankTransferScreen() {
  const router = useRouter()
  const tr = useTranslations('mobile.bankTransfer')
  const { orderId } = useLocalSearchParams<{ orderId: string }>()
  const user = useRequireAuth()
  const q = useQuery({
    queryKey: ['bank-transfer', orderId],
    queryFn: () => getBankTransfer(orderId),
    enabled: !!user && !!orderId,
    refetchInterval: query => {
      const d = query.state.data
      return d && d.order.paymentStatus !== 'paid' && (d.via === 'razorpay' || d.proof?.status === 'pending') ? POLL_MS : false
    },
  })
  const header = <ScreenHeader title={tr('title')} />
  const data = q.data

  if (!data) {
    return (
      <Screen header={header} mode="none" loading={!q.isError}>
        <ErrorState fill title={tr('loadFailed')} message={q.error instanceof Error ? q.error.message : undefined} onRetry={() => q.refetch()} />
      </Screen>
    )
  }

  const { order, proof } = data
  const total = money(order.total)
  const viewOrder = () => router.dismissTo(`/orders/${order.id}`)
  const state = (icon: typeof Clock, title: string, message: string) => (
    <Screen header={header} mode="none">
      <EmptyState fill icon={icon} title={title} message={message} actionLabel={tr('viewOrder')} onAction={viewOrder} />
    </Screen>
  )

  if (order.paymentStatus === 'paid' || proof?.status === 'approved') return state(CircleCheck, tr('paidTitle'), tr('paidBody', { number: order.number }))
  if (data.via === 'razorpay' && order.status !== 'cancelled') return state(Clock, tr('razorpayTitle'), tr('razorpayBody', { amount: total, number: order.number }))
  if (proof?.status === 'pending') {
    const submitted = tr('submitted', { utr: proof.utr, amount: money(proof.amount), date: formatDate(proof.paidOn) })
    return state(Clock, tr('pendingTitle'), `${tr('pendingBody', { number: order.number })}\n\n${submitted}`)
  }
  if (!data.canSubmit) return state(CircleX, tr('closedTitle'), tr('closedBody'))

  return (
    <Screen header={header} mode="keyboard">
      <View className="gap-4">
        {proof?.status === 'rejected' && (
          <Notice tone="danger">
            <Text className="text-sm font-semibold text-red-700 dark:text-red-300">{tr('rejectedTitle')}</Text>
            {proof.rejectReason ? <Text className="text-sm text-red-700 dark:text-red-300">{tr('rejectedBody', { reason: proof.rejectReason })}</Text> : null}
            <Text className="text-sm text-red-700 dark:text-red-300">{tr('rejectedNext')}</Text>
          </Notice>
        )}
        <Account data={data} />
        <ProofForm data={data} />
        <Text className="text-center text-xs text-foreground-muted">{tr('later')}</Text>
        <Button label={tr('viewOrder')} variant="ghost" size="md" onPress={viewOrder} />
      </View>
    </Screen>
  )
}

function Account({ data }: { data: BankTransferInfo }) {
  const tr = useTranslations('mobile.bankTransfer')
  const { bank, order } = data
  const total = money(order.total)
  if (!bank) return <Notice tone="danger">{tr('unavailable')}</Notice>
  const rows: [string, string, string?][] = [
    [tr('holder'), bank.holder],
    [tr('accountNumber'), bank.accountNumber],
    // i18n-ignore: IFSC is a name
    ['IFSC', bank.ifsc],
    [tr('bankName'), bank.bankName],
    [tr('branch'), bank.branch],
    [tr('amountLabel'), total, order.total.toFixed(2)],
    [tr('remarkLabel'), order.number],
  ]
  const copy = async (value: string) => {
    await Clipboard.setStringAsync(value)
    toast.success(tr('copied'))
  }
  return (
    <Card>
      <Text className="text-center text-xs text-foreground-muted">{tr('amountLabel')}</Text>
      <Text className="mb-3 text-center font-display text-3xl font-extrabold text-foreground">{total}</Text>
      {rows
        .filter(([, value]) => value)
        .map(([name, value, raw]) => (
          <View key={name} className="flex-row items-center gap-3 border-t border-border-default py-2">
            <Text className="shrink-0 text-sm text-foreground-muted">{name}</Text>
            <Text selectable className="flex-1 text-right text-sm font-semibold text-foreground">
              {value}
            </Text>
            <IconButton icon={Copy} label={tr('copy', { label: name })} size="sm" variant="tinted" onPress={() => copy(raw ?? value)} />
          </View>
        ))}
      <Text className="mt-2 text-sm text-foreground-secondary">{tr('remark', { number: order.number })}</Text>
      {bank.instructions ? <Text className="mt-2 text-sm text-foreground-secondary">{bank.instructions}</Text> : null}
    </Card>
  )
}

function ProofForm({ data }: { data: BankTransferInfo }) {
  const tr = useTranslations('mobile.bankTransfer')
  const chat = useTranslations('mobile.chat')
  const qc = useQueryClient()
  const t = useTokens()
  const { order, limits } = data
  const [files, setFiles] = useState<ProofFile[]>([])
  const [utr, setUtr] = useState('')
  const [amount, setAmount] = useState(order.total.toFixed(2))
  const [paidOn, setPaidOn] = useState(today)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const add = (picked: ProofFile[]) => {
    const next = [...files, ...picked]
    if (next.length > limits.files) return setError(tr('errors.files'))
    if (next.reduce((n, f) => n + (f.size ?? 0), 0) > limits.bytes) return setError(tr('errors.fileSize'))
    setError('')
    setFiles(next)
  }

  const pick = async (source: 'library' | 'camera' | 'document') => {
    try {
      if (source === 'document') {
        const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true, type: DOCUMENT_TYPES })
        if (!r.canceled) add(r.assets.map(a => ({ uri: a.uri, name: a.name, type: a.mimeType || 'application/pdf', size: a.size ?? null })))
        return
      }
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync()
        if (!perm.granted) return toast.error(chat('composer.cameraAccess'))
        const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.6 })
        if (!r.canceled) add(r.assets.map(fromAsset))
        return
      }
      const r = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: Math.max(1, limits.files - files.length),
        quality: 0.6,
        // HEIC is not accepted: hand over a JPEG.
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      })
      if (!r.canceled) add(r.assets.map(fromAsset))
    } catch {
      toast.error(chat('composer.openFailed'))
    }
  }

  const submit = async () => {
    if (busy) return
    if (!files.length) return setError(tr('errors.files'))
    if (!/^[A-Za-z0-9]{8,35}$/.test(utr.trim())) return setError(tr('errors.utr'))
    if (!(Number(amount.trim()) > 0)) return setError(tr('errors.amount'))
    if (!paidOn || paidOn > today()) return setError(tr('errors.date'))
    setBusy(true)
    setError('')
    try {
      await sendBankProof(order.id, { files, utr: utr.trim(), amount: amount.trim(), paidOn })
      qc.invalidateQueries({ queryKey: ['order', order.id] })
      await qc.invalidateQueries({ queryKey: ['bank-transfer', order.id] })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="gap-3">
      <View>
        <Text accessibilityRole="header" className="font-display text-lg font-extrabold text-foreground">
          {tr('proofTitle')}
        </Text>
        <Text className="text-xs text-foreground-muted">{tr('filesHint', { max: limits.files, size: Math.round(limits.bytes / (1024 * 1024)) })}</Text>
      </View>
      <View className="flex-row flex-wrap gap-2">
        <Button label={tr('gallery')} icon={Images} variant="outline" size="sm" block={false} onPress={() => pick('library')} />
        <Button label={chat('composer.camera')} icon={Camera} variant="outline" size="sm" block={false} onPress={() => pick('camera')} />
        <Button label={chat('composer.document')} icon={FileText} variant="outline" size="sm" block={false} onPress={() => pick('document')} />
      </View>
      {files.map((file, i) => (
        <View key={`${file.uri}-${i}`} className="flex-row items-center gap-2">
          <FileText size={16} color={t.foregroundMuted} />
          <Text numberOfLines={1} className="flex-1 text-sm text-foreground">
            {file.name}
          </Text>
          <IconButton icon={X} label={tr('removeFile', { name: file.name })} size="sm" onPress={() => setFiles(files.filter((_, x) => x !== i))} />
        </View>
      ))}
      <TextField label={tr('utrLabel')} helper={tr('utrHint')} value={utr} onChangeText={setUtr} autoCapitalize="characters" autoCorrect={false} maxLength={35} />
      <TextField label={tr('amountField')} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      <View>
        <Label>{tr('dateLabel')}</Label>
        <DateField value={paidOn} onChange={setPaidOn} title={tr('dateLabel')} min="2020-01-01" max={today()}>
          {open => (
            <FieldFrame focused={open}>
              <Text className="flex-1 text-base text-foreground">{paidOn ? formatDate(paidOn) : tr('chooseDate')}</Text>
              <Calendar size={18} color={open ? t.accent500 : t.foregroundMuted} />
            </FieldFrame>
          )}
        </DateField>
      </View>
      <FieldError message={error} />
      <Button label={tr('submit')} loadingLabel={tr('submitting')} loading={busy} onPress={submit} haptics />
    </Card>
  )
}
