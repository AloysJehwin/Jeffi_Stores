'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { motion, useReducedMotion } from 'motion/react'
import { useToast } from '@/contexts/ToastContext'
import { ghostBtn, primaryBtn, secondaryBtn } from '../onboard/ui'
import { Stagger, StaggerItem } from '../_ui/motion'
import { Card } from './_components/Card'
import FadeSwap from './domains/FadeSwap'
import { DANGER } from './domains/tones'
import RouteLine from './delivery/RouteLine'

export default function DeliveryAccount({
  tenantId,
  ownDelhivery,
  tokenConnected,
}: {
  tenantId: string
  ownDelhivery: boolean
  tokenConnected: boolean
}) {
  const t = useTranslations('controller.ecom')
  const { showToast } = useToast()
  const [connected, setConnected] = useState(tokenConnected)
  const [open, setOpen] = useState(false)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const reduce = useReducedMotion()

  const save = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/ecom/delivery-account', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId, token: token.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || t('delivery.saveError'))
      setConnected(true)
      setToken('')
      setOpen(false)
      showToast(t('delivery.saved'), 'success')
    } catch (err: any) {
      showToast(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const status = connected ? t('delivery.tokenConnected') : t('delivery.tokenMissing')
  const badge = ownDelhivery && (
    <FadeSwap id={connected ? 'connected' : 'missing'}>
      <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${connected ? 'org-sage org-sage-text' : DANGER}`}>
        {connected && <span aria-hidden className="ecom-live-dot shrink-0" />}
        <span className="truncate" title={status}>{status}</span>
      </span>
    </FadeSwap>
  )
  const facts = [
    { label: t('delivery.facts.courier'), value: 'Delhivery' },
    { label: t('delivery.facts.account'), value: t(ownDelhivery ? 'delivery.facts.own' : 'delivery.facts.ours') },
    { label: t('delivery.facts.billing'), value: t(ownDelhivery ? 'delivery.facts.direct' : 'delivery.facts.wallet') },
  ]

  return (
    <Card title={t('delivery.account')} action={badge || undefined}>
      <RouteLine open={!ownDelhivery || connected} labels={[t('delivery.route.pickup'), 'Delhivery', t('delivery.route.doorstep')]} />
      <Stagger as="ul" className="my-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {facts.map(f => (
          <StaggerItem as="li" key={f.label} className="min-w-0 rounded-xl border border-border-default/60 bg-surface px-3 py-2.5">
            <div className="text-xs uppercase tracking-widest text-foreground-muted">{f.label}</div>
            <div className="mt-0.5 break-words text-sm font-semibold text-foreground">{f.value}</div>
          </StaggerItem>
        ))}
      </Stagger>
      {!ownDelhivery ? (
        <p className="text-sm text-foreground-secondary">
          {t.rich('delivery.ourAccount', {
            link: chunks => (
              <a href="mailto:support@jeffistores.in" className="font-semibold ecom-accent-text hover:underline">
                {chunks}
              </a>
            ),
          })}
        </p>
      ) : (
        <>
          <p className="text-sm text-foreground-secondary">
            {t('delivery.ownAccount')}
            {!connected && ` ${t('delivery.noToken')}`}
          </p>

          {open ? (
            <motion.div initial={reduce ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: [0.2, 0.7, 0.2, 1] }} className="mt-4 space-y-3">
              <div>
                <label htmlFor="delhivery-token" className="block text-xs font-medium text-foreground-secondary mb-1">
                  {t('delivery.tokenLabel')}
                </label>
                <input
                  id="delhivery-token"
                  type="password"
                  autoComplete="off"
                  value={token}
                  onChange={e => setToken(e.target.value)}
                  placeholder={t('delivery.tokenPlaceholder')}
                  disabled={busy}
                  className="w-full px-3 py-2 rounded-xl border border-border-default bg-surface text-foreground text-sm ecom-field"
                />
                <p className="text-xs text-foreground-secondary mt-1.5">
                  {t('delivery.tokenHint')}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={save}
                  disabled={busy || token.trim().length < 8}
                  className={primaryBtn}
                >
                  {busy ? t('delivery.verifying') : t('delivery.verifySave')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false)
                    setToken('')
                  }}
                  disabled={busy}
                  className={ghostBtn}
                >
                  {t('delivery.cancel')}
                </button>
              </div>
            </motion.div>
          ) : (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className={`${connected ? secondaryBtn : primaryBtn} mt-3`}
            >
              {connected ? t('delivery.replaceToken') : t('delivery.addToken')}
            </button>
          )}
        </>
      )}
    </Card>
  )
}
