import Link from 'next/link'
import { CheckCircle2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { formatList } from '@jeffi/i18n'
import { ITEM_LABEL } from '@controller/lib/kyb/requirements'
import type { ApiService, ServiceState } from '@controller/lib/ecom/service-states'
import type { KybGate } from '../../business/KybChecklist'
import { primaryBtn } from '../../../onboard/ui'
import { Card } from '../Card'
import ProgressRing from '../ProgressRing'
import { fmtIn } from '../finance'
import { Stagger, StaggerItem } from '../../../_ui/motion'

type T = ReturnType<typeof useTranslations>

// Keys chosen by data below.
// i18n-keys: controller.ecom.shared.serviceName.*
// i18n-keys: controller.ecom.overview.serviceSentence.*
// i18n-keys: controller.ecom.overview.kybItem.*
export const API_SERVICES = ['messaging', 'documents'] as const
// Names of lib/kyb/requirements' items.
const KYB_KEY: Record<string, string> = {
  profile: 'profile', pan: 'pan', gst: 'gst', registration: 'registration', website: 'website', messaging_use: 'messagingUse', bank: 'bank', licences: 'licences',
}

const listOf = (t: T, locale: string, xs: string[]) =>
  xs.length > 3 ? t('overview.andMore', { list: xs.slice(0, 3).join(', '), count: xs.length - 3 }) : formatList(xs, locale)

export interface Step {
  title: string
  detail: string
  done: boolean
  href: string
  cta: string
}

/** An API workspace's way to its first send: verified, a service on, money in the wallet, a key. The wallet's amounts
 *  are as the Wallet page shows them, in `currency` (rupees without one). */
export function workspaceSteps(t: T, locale: string, services: Record<ApiService, ServiceState>, kyb: KybGate | null, balance: number, minBalance: number, keys: number, india = true, currency?: string | null): Step[] {
  const added = API_SERVICES.filter(s => services[s].status !== 'off')
  const gates = kyb ? added.map(s => kyb.services[s]) : []
  // Nothing added yet: verified enough for at least one service.
  const verified = !!kyb && (added.length ? gates.every(g => g.ready) : API_SERVICES.some(s => kyb.services[s].ready))
  const todo = [...new Set(gates.flatMap(g => g.todo))].map(i => (KYB_KEY[i] ? t(`overview.kybItem.${KYB_KEY[i]}`) : ITEM_LABEL[i]))
  const requested = added.some(s => services[s].status !== 'rejected')
  const funded = balance > minBalance
  return [
    {
      title: t('overview.steps.verify.title'),
      detail: verified
        ? t('overview.steps.verify.done')
        : todo.length
          ? t('overview.steps.verify.needed', { list: listOf(t, locale, todo) })
          : t('overview.steps.verify.why'),
      done: verified,
      href: added.length === 1 ? `/dashboard/business?for=${added[0]}` : '/dashboard/business',
      cta: t('overview.steps.verify.cta'),
    },
    {
      title: t('overview.steps.service.title'),
      detail: added.length
        ? added.map(s => t(`overview.serviceSentence.${services[s].status}`, { service: t(`shared.serviceName.${s}`) })).join(' ')
        : india
          ? t('overview.steps.service.none')
          : t('overview.steps.service.noneAbroad'),
      done: requested,
      href: '/dashboard/services',
      cta: added.length && !requested ? t('overview.steps.service.requestAgain') : t('overview.steps.service.choose'),
    },
    {
      title: t('overview.steps.topUp.title'),
      detail: funded
        ? t('overview.steps.topUp.available', { amount: fmtIn(balance, currency, locale) })
        : balance > 0
          ? t('overview.steps.topUp.below', { amount: fmtIn(balance, currency, locale), minimum: fmtIn(minBalance, currency, locale) })
          : t('overview.steps.topUp.paidFrom'),
      done: funded,
      href: '/dashboard/wallet',
      cta: t('overview.steps.topUp.cta'),
    },
    {
      title: t('overview.steps.key.title'),
      detail: keys ? t('overview.steps.key.active', { count: keys }) : t('overview.steps.key.sends'),
      done: keys > 0,
      href: '/dashboard/api-keys',
      cta: t('overview.steps.key.cta'),
    },
  ]
}

export default function GetStarted({ steps }: { steps: Step[] }) {
  const t = useTranslations('controller.ecom')
  const next = steps.findIndex(s => !s.done)
  const done = steps.filter(s => s.done).length
  return (
    <Card zari title={t('overview.getStarted')} action={<span className="text-xs font-medium tabular-nums text-foreground-muted">{t('overview.progress', { done, total: steps.length })}</span>}>
      <div className="flex flex-col gap-6 max-md:gap-4 sm:flex-row sm:items-start">
        <div className="shrink-0 self-center sm:self-start">
          <ProgressRing done={done} total={steps.length} label={t('overview.getStarted')} size={88} />
        </div>
        <Stagger as="ol" className="min-w-0 flex-1 divide-y divide-border-default sm:-my-3">
          {steps.map((s, i) => (
            <StaggerItem as="li" key={s.title} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 sm:flex-nowrap">
              {s.done ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 org-sage-text" aria-hidden />
              ) : (
                <span
                  aria-hidden
                  className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${
                    i === next ? 'ecom-accent-bg text-white' : 'border border-border-default text-foreground-muted'
                  }`}
                >
                  {i + 1}
                </span>
              )}
              <div className="min-w-0 flex-1 break-words">
                <p className={`text-sm font-semibold ${s.done ? 'text-foreground-secondary' : 'text-foreground'}`}>
                  {s.done && <span className="sr-only">{t('overview.donePrefix')}{' '}</span>}
                  {s.title}
                </p>
                <p className="text-sm text-foreground-secondary">{s.detail}</p>
              </div>
              {!s.done && (
                // A full row under the text on phones, so the button never squeezes it.
                <div className="w-full ps-9 sm:w-auto sm:max-w-[45%] sm:shrink-0 sm:ps-0">
                  <Link
                    href={s.href}
                    title={s.cta}
                    className={`max-w-full max-md:min-h-control ${i === next ? `${primaryBtn} ecom-sheen` : 'ecom-accent-text inline-flex items-center text-sm font-semibold hover:underline'}`}
                  >
                    <span className="min-w-0 truncate">{s.cta}</span>
                  </Link>
                </div>
              )}
            </StaggerItem>
          ))}
        </Stagger>
      </div>
    </Card>
  )
}
