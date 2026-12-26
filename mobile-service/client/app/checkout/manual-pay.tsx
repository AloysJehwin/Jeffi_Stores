import { useState } from 'react'
import { Linking, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Image } from 'expo-image'
import * as Clipboard from 'expo-clipboard'
import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'
import { Calendar, Camera, CircleCheck, CircleX, Clock, Copy, ExternalLink, FileText, Images, X } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { currencyDigits, ibanIn, shownAccount } from '@jeffi/i18n'
import {
  Button, Card, DateField, EmptyState, ErrorState, FieldError, FieldFrame, IconButton, Label, Notice, Screen, ScreenHeader, Text, TextField,
  formatDate, toast,
} from '../../src/ui'
import type { ProofFile } from '../../src/api/bankTransfer'
import {
  CLASSIC_TYPES,
  getManualPay,
  NEWER_FIELDS,
  normalizeReference,
  REFERENCE_MAX,
  referenceOk,
  sendManualProof,
  type ManualMethod,
  type ManualPayInfo,
  type PayeeField,
} from '../../src/api/manualPay'
import { useRequireAuth } from '../../src/components/account/hooks'
import { moneyIn } from '../../src/lib/format'
import { absUrl } from '../../src/lib/links'
import { useStoreIsIndia, useStoreRegion } from '../../src/stores/regionStore'
import { useTokens } from '../../src/theme'

// Mirror of the web's components/payments/ManualPayClient: where to pay with the order's manual method (PayPal, Wise…),
// then the record the store checks. Laid out as the bank transfer screen.

const POLL_MS = 20_000
const DOCUMENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
// The web's METHOD_FIELDS order: a bank abroad names its holder first.
const BANK_FIELDS: PayeeField[] = ['holder', 'account', 'bankName', 'swift', 'routing', 'bankAddress']
const OTHER_FIELDS: PayeeField[] = ['account', 'holder', 'bankName', 'swift', 'routing', 'bankAddress']

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const fromAsset = (a: ImagePicker.ImagePickerAsset): ProofFile => {
  const type = a.mimeType || 'image/jpeg'
  return { uri: a.uri, name: a.fileName || `payment-${Date.now()}.${type === 'image/png' ? 'png' : 'jpg'}`, type, size: a.fileSize ?? null }
}

// An amount as a shopper copies or types it: the currency's digits, none for yen.
const plainAmount = (n: number, currency: string) => n.toFixed(currencyDigits(currency))

export default function ManualPayScreen() {
  const router = useRouter()
  const tr = useTranslations('mobile.manualPay')
  const bt = useTranslations('mobile.bankTransfer')
  const { orderId } = useLocalSearchParams<{ orderId: string }>()
  const user = useRequireAuth()
  const q = useQuery({
    queryKey: ['manual-pay', orderId],
    queryFn: () => getManualPay(orderId),
    enabled: !!user && !!orderId,
    refetchInterval: query => {
      const d = query.state.data
      return d && d.order.paymentStatus !== 'paid' && d.proof?.status === 'pending' ? POLL_MS : false
    },
  })
  const data = q.data
  const header = <ScreenHeader title={data?.method ? tr('title', { method: data.method.name }) : tr('label')} />

  if (!data) {
    return (
      <Screen header={header} mode="none" loading={!q.isError}>
        <ErrorState fill title={bt('loadFailed')} message={q.error instanceof Error ? q.error.message : undefined} onRetry={() => q.refetch()} />
      </Screen>
    )
  }

  const { order, proof, method } = data
  const viewOrder = () => router.dismissTo(`/orders/${order.id}`)
  const state = (icon: typeof Clock, title: string, message: string) => (
    <Screen header={header} mode="none">
      <EmptyState fill icon={icon} title={title} message={message} actionLabel={bt('viewOrder')} onAction={viewOrder} />
    </Screen>
  )

  if (order.paymentStatus === 'paid' || proof?.status === 'approved') return state(CircleCheck, bt('paidTitle'), bt('paidBody', { number: order.number }))
  if (proof?.status === 'pending') {
    const submitted = [proof.reference, moneyIn(proof.amount, order.currency), formatDate(proof.paidOn)].filter(Boolean).join(' · ')
    return state(Clock, bt('pendingTitle'), `${tr('pendingBody', { number: order.number })}\n\n${submitted}`)
  }
  if (!data.canSubmit || !method) return state(CircleX, bt('closedTitle'), method ? tr('closedBody') : tr('unavailable'))

  return (
    <Screen header={header} mode="keyboard">
      <View className="gap-4">
        {proof?.status === 'rejected' && (
          <Notice tone="danger">
            <Text className="text-sm font-semibold text-red-700 dark:text-red-300">{bt('rejectedTitle')}</Text>
            {proof.rejectReason ? <Text className="text-sm text-red-700 dark:text-red-300">{bt('rejectedBody', { reason: proof.rejectReason })}</Text> : null}
            <Text className="text-sm text-red-700 dark:text-red-300">{tr('rejectedNext')}</Text>
          </Notice>
        )}
        <Payee data={data} method={method} />
        <RecordForm data={data} method={method} />
        <Text className="text-center text-xs text-foreground-muted">{bt('later')}</Text>
        <Button label={bt('viewOrder')} variant="ghost" size="md" onPress={viewOrder} />
      </View>
    </Screen>
  )
}

function Payee({ data, method }: { data: ManualPayInfo; method: ManualMethod }) {
  const tr = useTranslations('mobile.manualPay')
  const bt = useTranslations('mobile.bankTransfer')
  const isIndia = useStoreIsIndia()
  const storeCurrency = useStoreRegion().currency
  const { order } = data
  const total = moneyIn(order.total, order.currency)
  const newer = !CLASSIC_TYPES.includes(method.type)
  // i18n-keys: mobile.manualPay.fields.*
  const label = (f: PayeeField) =>
    newer && data.labels?.[f]
      ? data.labels[f]
      : f !== 'account' ? tr(`fields.${f}`) : tr.has(`fields.account.${method.type}`) ? tr(`fields.account.${method.type}`) : tr('fields.account.other')
  const fields = NEWER_FIELDS[method.type] ?? (method.type === 'intl_bank' ? BANK_FIELDS : OTHER_FIELDS)
  // An IBAN in capitals in groups of four, copied without the spaces.
  const rows: [string, string, string?][] = fields.map(f => {
    const iban = f === 'account' ? ibanIn(method.payee[f]) : null
    return iban ? [label(f), shownAccount(iban), iban] : [label(f), method.payee[f] ?? '']
  })
  rows.push([tr('amountLabel'), total, plainAmount(order.total, order.currency ?? storeCurrency)])
  // Outside India the payer may hold several currencies: name the one to send.
  if (!isIndia && order.currency) rows.push([tr('currencyLabel'), order.currency])
  const remark = data.reference ?? order.number
  rows.push([bt('remarkLabel'), remark])
  if (data.qr?.copy) rows.push([data.qr.copy.label, `${data.qr.copy.text.slice(0, 24)}…`, data.qr.copy.text])
  const copy = async (value: string) => {
    await Clipboard.setStringAsync(value)
    toast.success(bt('copied'))
  }
  const link = /^https?:\/\//i.test(method.link) ? method.link : ''
  // The owner's QR wins; the server's carries the amount.
  const qrUri = method.qrUrl ? absUrl(method.qrUrl) ?? undefined : data.qr?.image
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
            <IconButton icon={Copy} label={bt('copy', { label: name })} size="sm" variant="tinted" onPress={() => copy(raw ?? value)} />
          </View>
        ))}
      <Text className="mt-2 text-sm text-foreground-secondary">{tr('orderRef', { number: remark })}</Text>
      {qrUri ? (
        // A QR code needs a white ground to scan, in either theme.
        <View className="mt-3 self-center rounded-xl bg-white p-2">
          <Image source={{ uri: qrUri }} style={{ width: 176, height: 176 }} contentFit="contain" accessibilityLabel={tr('qrAlt', { method: method.name })} />
        </View>
      ) : null}
      {!method.qrUrl && data.qr ? <Text className="mt-2 text-center text-xs text-foreground-muted">{data.qr.hint}</Text> : null}
      {link ? <Button label={tr('openLink')} icon={ExternalLink} variant="outline" size="md" className="mt-3" onPress={() => Linking.openURL(link)} /> : null}
      {method.instructions ? <Text className="mt-2 text-sm text-foreground-secondary">{method.instructions}</Text> : null}
      {data.notes?.map(n => (
        <Text key={n} className="mt-2 text-sm text-foreground-secondary">
          {n}
        </Text>
      ))}
    </Card>
  )
}

function RecordForm({ data, method }: { data: ManualPayInfo; method: ManualMethod }) {
  const tr = useTranslations('mobile.manualPay')
  const bt = useTranslations('mobile.bankTransfer')
  const chat = useTranslations('mobile.chat')
  const qc = useQueryClient()
  const t = useTokens()
  const { order, limits } = data
  // Abroad one rule for a reference, in the server's words; an Indian store takes what it always took.
  const strict = !useStoreIsIndia() && !!data.referenceFormat
  const [files, setFiles] = useState<ProofFile[]>([])
  const [reference, setReference] = useState('')
  const storeCurrency = useStoreRegion().currency
  const [amount, setAmount] = useState(() => plainAmount(order.total, order.currency ?? storeCurrency))
  const [paidOn, setPaidOn] = useState(today)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const add = (picked: ProofFile[]) => {
    const next = [...files, ...picked]
    if (next.length > limits.files) return setError(bt('errors.files'))
    if (next.reduce((n, f) => n + (f.size ?? 0), 0) > limits.bytes) return setError(bt('errors.fileSize'))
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
    const ref = strict ? normalizeReference(reference) : reference.trim()
    if (method.requireReference && !ref) return setError(tr('errors.reference'))
    if (strict && ref && !referenceOk(ref)) return setError(data.referenceFormat ?? '')
    if (!ref && !files.length) return setError(tr('errors.referenceOrFile'))
    if (method.requireScreenshot && !files.length) return setError(bt('errors.files'))
    if (!(Number(amount.trim().replace(/,/g, '')) > 0)) return setError(bt('errors.amount'))
    if (!paidOn || paidOn > today()) return setError(bt('errors.date'))
    setBusy(true)
    setError('')
    try {
      await sendManualProof(order.id, { files, reference: ref, amount: amount.trim(), paidOn })
      qc.invalidateQueries({ queryKey: ['order', order.id] })
      await qc.invalidateQueries({ queryKey: ['manual-pay', order.id] })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const size = Math.round(limits.bytes / (1024 * 1024))
  return (
    <Card className="gap-3">
      <View>
        <Text accessibilityRole="header" className="font-display text-lg font-extrabold text-foreground">
          {tr('recordTitle')}
        </Text>
      </View>
      <TextField
        label={method.requireReference ? tr('referenceLabel') : tr('referenceOptional')}
        helper={tr('referenceHint', { method: method.name })}
        value={reference}
        onChangeText={setReference}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={strict ? REFERENCE_MAX : 100}
      />
      <TextField label={tr('amountField')} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      <View>
        <Label>{tr('dateLabel')}</Label>
        <DateField value={paidOn} onChange={setPaidOn} title={tr('dateLabel')} min="2020-01-01" max={today()}>
          {open => (
            <FieldFrame focused={open}>
              <Text className="flex-1 text-base text-foreground">{paidOn ? formatDate(paidOn) : bt('chooseDate')}</Text>
              <Calendar size={18} color={open ? t.accent500 : t.foregroundMuted} />
            </FieldFrame>
          )}
        </DateField>
      </View>
      <Text className="text-xs text-foreground-muted">{tr(method.requireScreenshot ? 'filesRequired' : 'filesOptional', { max: limits.files, size })}</Text>
      <View className="flex-row flex-wrap gap-2">
        <Button label={bt('gallery')} icon={Images} variant="outline" size="sm" block={false} onPress={() => pick('library')} />
        <Button label={chat('composer.camera')} icon={Camera} variant="outline" size="sm" block={false} onPress={() => pick('camera')} />
        <Button label={chat('composer.document')} icon={FileText} variant="outline" size="sm" block={false} onPress={() => pick('document')} />
      </View>
      {files.map((file, i) => (
        <View key={`${file.uri}-${i}`} className="flex-row items-center gap-2">
          <FileText size={16} color={t.foregroundMuted} />
          <Text numberOfLines={1} className="flex-1 text-sm text-foreground">
            {file.name}
          </Text>
          <IconButton icon={X} label={bt('removeFile', { name: file.name })} size="sm" onPress={() => setFiles(files.filter((_, x) => x !== i))} />
        </View>
      ))}
      <FieldError message={error} />
      <Button label={tr('submit')} loadingLabel={bt('submitting')} loading={busy} onPress={submit} haptics />
    </Card>
  )
}
