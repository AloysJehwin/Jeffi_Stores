'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Ban, Eye, Mail, Route, Send, Settings, Store } from 'lucide-react'
import { countryName } from '@jeffi/i18n'
import type { FilterField } from '@jeffi/list-filters/client'
import { api, Badge, btnGhost, DataTable, ListFilters, PageHeader, TabAction, useFilterQuery, type DataCol } from '@/components/admin/kit'
import { fetchJson, useInfiniteList } from '@/components/admin/kit/infinite'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { useActionToast } from '@/components/admin/kit/toast'
import MobilePickCard from '@/components/admin/mobile/MobilePickCard'
import Ltr from '@/components/ui/Ltr'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { dateIN } from '@controller/components/admin/ecom/cells'
import {
  isMailWay, MAIL_SETTINGS_API, MAIL_STATES, MAILS_API, MAILS_PAGE_SIZE, OPEN_STATES,
  type MailList, type MailRow, type MailSettingsView,
} from '@controller/lib/outreach/mail/model'
import { CONTACT_RULES, OPEN_COUNTRIES, SHOP_WAYS } from '@controller/lib/outreach/shops/contact-rules'
import { BASE } from '../shared'
import { MailStatus, refusalOf, useReason } from './mail-text'
import MailSheet from './MailSheet'
import MailSettingsDialog from './MailSettingsDialog'

const COUNTRIES = OPEN_COUNTRIES.filter(c => CONTACT_RULES[c].ways.some(isMailWay))
const TO_WRITE = `${BASE}/shops?way=${SHOP_WAYS.filter(isMailWay).join('%7C')}`
const open = (m: MailRow) => OPEN_STATES.includes(m.state)

/** The mails to businesses that never asked: read, release, stop, and how they go out. Filters live in the address. */
export default function MailsClient() {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const toast = useActionToast()
  const confirm = useConfirm()
  const reason = useReason()
  const canWrite = useCanWrite('ecom_outreach:write')
  const [settings, setSettings] = useState<MailSettingsView | null>(null)
  const [setting, setSetting] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [shown, setShown] = useState<MailRow | null>(null)

  const loadSettings = useCallback(async () => {
    const { ok, data } = await api<MailSettingsView>(MAIL_SETTINGS_API).catch(() => ({ ok: false, data: null }))
    if (ok) setSettings(data)
  }, [])
  useEffect(() => void loadSettings(), [loadSettings])

  // i18n-keys: controller.console.outreach.mails.states.*
  const fields = useMemo<FilterField[]>(
    () => [
      { key: 'state', name: 'state', type: 'multi-select', quick: true, label: t('outreach.mails.cols.state'), options: MAIL_STATES.map(v => ({ value: v, label: t(`outreach.mails.states.${v}`) })) },
      { key: 'country', name: 'country', type: 'multi-select', label: t('outreach.shops.country'), options: COUNTRIES.map(v => ({ value: v, label: countryName(v, locale) })) },
      { key: 'test', name: 'test', type: 'boolean', label: t('outreach.mails.testsOnly') },
    ],
    [t, locale]
  )
  const query = useFilterQuery(fields, { search: 'q' })
  const list = useInfiniteList<MailRow>({
    key: query,
    pageSize: MAILS_PAGE_SIZE,
    getKey: m => m.id,
    fetchPage: (page, signal) => fetchJson<MailList>(`${MAILS_API}?${query ? `${query}&` : ''}page=${page}`, signal),
  })
  // What is ticked is always on the list below.
  useEffect(() => setPicked(new Set()), [query])

  // i18n-keys: controller.console.outreach.mails.errors.*
  async function act(action: 'release' | 'stop', rows: MailRow[]) {
    const { ok, data } = await api<{ changed: number; code?: string }>(MAILS_API, { method: 'POST', json: { action, ids: rows.map(m => m.id) } }).catch(() => ({ ok: false, data: { changed: 0, code: undefined } }))
    if (!ok) return toast.error(t(`outreach.mails.errors.${refusalOf(data.code) ?? 'failed'}`))
    toast.success(t(action === 'release' ? 'outreach.mails.released' : 'outreach.mails.stoppedDone', { count: data.changed }))
    setPicked(old => new Set([...old].filter(id => !rows.some(m => m.id === id))))
    list.reload()
    void loadSettings()
  }
  async function goOn() {
    const { ok, data } = await api<MailSettingsView>(MAIL_SETTINGS_API, { method: 'PATCH', json: { goOn: true } }).catch(() => ({ ok: false, data: null }))
    if (!ok || !data) return toast.error(t('outreach.mails.errors.failed'))
    setSettings(data)
  }

  const asked = (action: 'release' | 'stop', count: number) => ({
    title: t(`outreach.mails.${action}`), message: t(`outreach.mails.${action}Body`, { count }), confirmLabel: t(`outreach.mails.${action}`), ...(action === 'stop' && { variant: 'danger' as const }),
  })
  const sent = (m: MailRow) => t('outreach.mails.sentOf', { sent: String(m.sent), all: String(m.steps) })
  const mode = settings && (settings.stopped ? 'stopped' : settings.mode)

  const cols: DataCol<MailRow>[] = [
    {
      key: 'business', label: t('outreach.mails.cols.business'), wrap: true,
      render: m => (
        <span className="flex min-w-0 flex-col">
          <span className="break-words font-medium text-foreground">{m.name}</span>
          <span className="break-all text-xs font-normal text-foreground-muted"><Ltr>{m.address}</Ltr></span>
        </span>
      ),
    },
    { key: 'state', label: t('outreach.mails.cols.state'), wrap: true, render: m => <MailStatus mail={m} /> },
    { key: 'country', label: t('outreach.shops.country'), hideBelow: 'lg', render: m => countryName(m.country, locale) },
    { key: 'sent', label: t('outreach.mails.cols.sent'), render: sent },
    { key: 'last', label: t('outreach.mails.cols.last'), hideBelow: 'lg', render: m => dateIN(m.lastAt, locale) },
  ]

  return (
    <>
      <PageHeader
        title={t('outreach.mails.title')}
        description={t('outreach.mails.description')}
        back={{ href: `${BASE}/shops`, label: t('outreach.shops.title') }}
        badges={mode && (
          <Badge tone={{ draft: 'muted', test: 'blue', live: 'green', stopped: 'red' }[mode] as 'muted'}>
            {mode === 'live' ? t('outreach.mails.modes.liveCount', { sent: String(settings.sentToday), limit: String(settings.dailyLimit) }) : t(`outreach.mails.modes.${mode}`)}
          </Badge>
        )}
        actions={
          <button type="button" onClick={() => setSetting(true)} disabled={!settings} aria-label={t('outreach.mails.settings')} className={`${btnGhost} ${phoneIcon}`}>
            <Settings aria-hidden className="h-4 w-4 md:hidden" />
            {t('outreach.mails.settings')}
          </button>
        }
      />
      {canWrite && <TabAction href={TO_WRITE} icon={<Store className="h-4 w-4" />} label={t('outreach.mails.chooseShops')} />}
      {settings?.stopped && (
        // i18n-keys: controller.console.outreach.mails.stops.*
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-foreground">
          <p className="min-w-0">{t(`outreach.mails.stops.${settings.stopped.reason}`)}</p>
          {canWrite && <button type="button" onClick={goOn} className={btnGhost}>{t('outreach.mails.goOn')}</button>}
        </div>
      )}
      <div className="space-y-5 max-md:space-y-4">
        <ListFilters entity="outreach-mails" fields={fields} search={{ placeholder: t('outreach.mails.search'), param: 'q' }} noun={t('outreach.mails.noun')} views={false} share={false} />
        <DataTable
          rows={list.rows}
          infinite={list}
          cols={cols}
          rowKey={m => m.id}
          noun={t('outreach.mails.noun')}
          onRowClick={setShown}
          selectable={canWrite}
          selection={{ selected: picked, onChange: setPicked }}
          bulkActions={[
            { key: 'release', scope: 'ecom_outreach:write', confirm: asked('release', picked.size).message, onRun: rows => act('release', rows), label: t('outreach.mails.release'), icon: <Send className="h-4 w-4" /> },
            { key: 'stop', scope: 'ecom_outreach:write', danger: true, confirm: asked('stop', picked.size).message, onRun: rows => act('stop', rows), label: t('outreach.mails.stop'), icon: <Ban className="h-4 w-4" /> },
          ]}
          rowActions={m => [
            { key: 'read', onSelect: () => setShown(m), label: t('outreach.mails.read'), icon: Eye },
            { key: 'run', hidden: !m.runId, href: `${BASE}/runs/${m.runId}`, label: t('outreach.mails.run'), icon: Route },
            { key: 'stop', hidden: !canWrite || !open(m), confirm: asked('stop', 1), onSelect: () => act('stop', [m]), label: t('outreach.mails.stop'), icon: Ban, variant: 'danger' },
          ]}
          mobileCard={m => (
            <MobilePickCard
              name={m.name}
              badge={<MailStatus mail={m} short />}
              picked={picked.has(m.id)}
              onPick={canWrite ? () => setPicked(old => new Set(old.has(m.id) ? [...old].filter(id => id !== m.id) : [...old, m.id])) : undefined}
              onOpen={() => setShown(m)}
            >
              <span className="block break-all"><Ltr>{m.address}</Ltr></span>
              <span className="block">{[sent(m), reason(m)].filter(Boolean).join(' · ')}</span>
            </MobilePickCard>
          )}
          empty={query ? t('outreach.mails.noneMatch') : { icon: <Mail className="h-5 w-5" />, title: t('outreach.mails.emptyTitle'), body: t('outreach.mails.emptyBody') }}
        />
      </div>
      {settings && setting && <MailSettingsDialog settings={settings} canWrite={canWrite} onClose={() => setSetting(false)} onSaved={setSettings} />}
      <MailSheet
        key={shown?.id}
        mail={shown}
        canWrite={canWrite}
        onClose={() => setShown(null)}
        onAct={async (action, m) => {
          // One window at a time: the reading window closes before the question opens. Whoever sends has just read it.
          setShown(null)
          if (action === 'release' || (await confirm(asked('stop', 1)))) void act(action, [m])
        }}
        onGone={() => {
          setShown(null)
          list.reload()
        }}
      />
    </>
  )
}
