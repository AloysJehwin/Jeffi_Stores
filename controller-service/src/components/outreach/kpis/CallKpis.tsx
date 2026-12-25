'use client'

import { useTranslations } from 'next-intl'
import { count, KpiGrid, pct } from '@/components/admin/kit/core'
import { GroupLabel } from '@/components/admin/kit/stats'
import { delta } from '@/lib/overview/period'
import type { CallKpis as Kpis } from '@controller/lib/outreach/kpis/formulas'
import { MetricKpi } from './MetricInfo'
import { oneDecimal, rupees, secondsToMs, useDuration } from './format'

/** The call KPIs after the reference's tiles, each against the previous period, then how the agent talks. */
export default function CallKpis({ calls: k, previous: p }: { calls: Kpis; previous: Kpis }) {
  const t = useTranslations('controller.workflows.kpis')
  const dur = useDuration()
  const untimed = !k.measured
  const notYet = untimed ? t('sections.notMeasured') : undefined
  return (
    <section className="space-y-4">
      <div className="space-y-2">
        <GroupLabel title={t('sections.calls')} hint={t('sections.callsHint')} />
        <KpiGrid>
          <MetricKpi id="calls" value={count(k.calls)} delta={delta(k.calls, p.calls)} sub={t('sub.dialled', { count: k.dialled })} />
          <MetricKpi id="answerRate" value={pct(k.answerRate)} delta={delta(k.answerRate, p.answerRate)} sub={t('sub.answered', { count: k.answered })} />
          <MetricKpi id="nextStepRate" value={pct(k.nextStepRate)} delta={delta(k.nextStepRate, p.nextStepRate)} sub={t('sub.calls', { count: k.nextStep })} highlight />
          <MetricKpi id="acceptRate" value={pct(k.acceptRate)} delta={delta(k.acceptRate, p.acceptRate)} sub={t('sub.calls', { count: k.accepted })} />
          <MetricKpi
            id="aiPutOffRate"
            value={pct(k.aiPutOffRate)}
            delta={delta(k.aiPutOffRate, p.aiPutOffRate)}
            invert
            sub={t('sub.putOff', { ai: k.aiMentions, human: k.wantsHuman, early: k.earlyHangups })}
          />
          <MetricKpi id="avgDuration" value={dur(secondsToMs(k.avgDurationS))} delta={delta(k.avgDurationS, p.avgDurationS)} />
          <MetricKpi id="questionsPerCall" value={oneDecimal(k.questionsPerCall)} delta={delta(k.questionsPerCall, p.questionsPerCall)} />
          <MetricKpi id="cutInShare" value={pct(k.cutInShare)} delta={delta(k.cutInShare, p.cutInShare)} invert />
          <MetricKpi id="objectionRecovery" value={pct(k.objectionRecovery)} delta={delta(k.objectionRecovery, p.objectionRecovery)} sub={t('sub.objections', { count: k.objections })} />
          <MetricKpi
            id="costPerNextStep"
            value={rupees(k.costPerNextStepPaise)}
            delta={delta(k.costPerNextStepPaise, p.costPerNextStepPaise)}
            invert
            sub={t('sub.totalCost', { value: rupees(k.costPaise) })}
          />
        </KpiGrid>
      </div>
      <div className="space-y-2">
        <GroupLabel title={t('sections.talk')} hint={untimed ? t('sections.notMeasuredHint') : t('sections.talkHint', { measured: k.measured, answered: k.answered })} />
        <KpiGrid>
          <MetricKpi id="talkShare" value={pct(k.talkShare)} delta={delta(k.talkShare, p.talkShare)} invert sub={notYet} />
          <MetricKpi id="monologue" value={dur(secondsToMs(k.medianMonologueS))} delta={delta(k.medianMonologueS, p.medianMonologueS)} invert sub={notYet} />
          <MetricKpi id="greetingDelay" value={dur(k.medianGreetingMs)} delta={delta(k.medianGreetingMs, p.medianGreetingMs)} invert sub={k.medianGreetingMs == null ? t('sections.notMeasured') : undefined} />
          <MetricKpi id="replyDelay" value={dur(k.medianP90ReplyMs)} delta={delta(k.medianP90ReplyMs, p.medianP90ReplyMs)} invert sub={notYet} />
          <MetricKpi id="overTalk" value={pct(k.overTalkShare)} delta={delta(k.overTalkShare, p.overTalkShare)} invert sub={notYet} />
        </KpiGrid>
      </div>
    </section>
  )
}
