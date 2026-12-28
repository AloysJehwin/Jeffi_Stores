'use client'

import { useTranslations } from 'next-intl'
import { count, pct } from '@/components/admin/kit/core'
import { GroupLabel } from '@/components/admin/kit/stats'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { delta } from '@/lib/overview/period'
import type { CallKpis as Kpis } from '@controller/lib/outreach/kpis/formulas'
import type { AnswerSpeed } from '@controller/lib/outreach/kpis/sites'
import { TAB_AREAS, type AreaOf } from './areas'
import { MetricKpi, useMetricName } from './MetricInfo'
import { oneDecimal, rupees, secondsToMs, useDuration } from './format'

/** The call KPIs after the reference's tiles, each against the previous period, then how the agent talks and how fast it answers. */
export default function CallKpis({
  calls: k,
  previous: p,
  speed,
  previousSpeed,
  area = TAB_AREAS,
}: {
  calls: Kpis
  previous: Kpis
  speed?: AnswerSpeed
  previousSpeed?: AnswerSpeed
  area?: AreaOf
}) {
  const t = useTranslations('controller.workflows.kpis')
  const dur = useDuration()
  const name = useMetricName()
  const untimed = !k.measured
  const notYet = untimed ? t('sections.notMeasured') : undefined
  return (
    <section className="space-y-4">
      <div className="space-y-2">
        <GroupLabel title={t('sections.calls')} hint={t('sections.callsHint')} />
        <WidgetArea area={area('calls')}>
          <MetricKpi key="calls" id="calls" label={name('calls')} value={count(k.calls)} delta={delta(k.calls, p.calls)} sub={t('sub.dialled', { count: k.dialled })} />
          <MetricKpi key="answer_rate" id="answerRate" label={name('answerRate')} value={pct(k.answerRate)} delta={delta(k.answerRate, p.answerRate)} sub={t('sub.answered', { count: k.answered })} />
          <MetricKpi key="next_step_rate" id="nextStepRate" label={name('nextStepRate')} value={pct(k.nextStepRate)} delta={delta(k.nextStepRate, p.nextStepRate)} sub={t('sub.calls', { count: k.nextStep })} highlight />
          <MetricKpi key="accept_rate" id="acceptRate" label={name('acceptRate')} value={pct(k.acceptRate)} delta={delta(k.acceptRate, p.acceptRate)} sub={t('sub.calls', { count: k.accepted })} />
          <MetricKpi
            key="ai_put_off_rate"
            id="aiPutOffRate"
            label={name('aiPutOffRate')}
            value={pct(k.aiPutOffRate)}
            delta={delta(k.aiPutOffRate, p.aiPutOffRate)}
            invert
            sub={t('sub.putOff', { ai: k.aiMentions, human: k.wantsHuman, early: k.earlyHangups })}
          />
          <MetricKpi key="avg_duration" id="avgDuration" label={name('avgDuration')} value={dur(secondsToMs(k.avgDurationS))} delta={delta(k.avgDurationS, p.avgDurationS)} />
          <MetricKpi key="questions_per_call" id="questionsPerCall" label={name('questionsPerCall')} value={oneDecimal(k.questionsPerCall)} delta={delta(k.questionsPerCall, p.questionsPerCall)} />
          <MetricKpi key="cut_in_share" id="cutInShare" label={name('cutInShare')} value={pct(k.cutInShare)} delta={delta(k.cutInShare, p.cutInShare)} invert />
          <MetricKpi key="objection_recovery" id="objectionRecovery" label={name('objectionRecovery')} value={pct(k.objectionRecovery)} delta={delta(k.objectionRecovery, p.objectionRecovery)} sub={t('sub.objections', { count: k.objections })} />
          <MetricKpi
            key="cost_per_next_step"
            id="costPerNextStep"
            label={name('costPerNextStep')}
            value={rupees(k.costPerNextStepPaise)}
            delta={delta(k.costPerNextStepPaise, p.costPerNextStepPaise)}
            invert
            sub={t('sub.totalCost', { value: rupees(k.costPaise) })}
          />
        </WidgetArea>
      </div>
      <div className="space-y-2">
        <GroupLabel title={t('sections.talk')} hint={untimed ? t('sections.notMeasuredHint') : t('sections.talkHint', { measured: k.measured, answered: k.answered })} />
        <WidgetArea area={area('talk')}>
          <MetricKpi key="talk_share" id="talkShare" label={name('talkShare')} value={pct(k.talkShare)} delta={delta(k.talkShare, p.talkShare)} invert sub={notYet} />
          <MetricKpi key="monologue" id="monologue" label={name('monologue')} value={dur(secondsToMs(k.medianMonologueS))} delta={delta(k.medianMonologueS, p.medianMonologueS)} invert sub={notYet} />
          <MetricKpi key="greeting_delay" id="greetingDelay" label={name('greetingDelay')} value={dur(k.medianGreetingMs)} delta={delta(k.medianGreetingMs, p.medianGreetingMs)} invert sub={k.medianGreetingMs == null ? t('sections.notMeasured') : undefined} />
          <MetricKpi key="reply_delay" id="replyDelay" label={name('replyDelay')} value={dur(k.medianP90ReplyMs)} delta={delta(k.medianP90ReplyMs, p.medianP90ReplyMs)} invert sub={notYet} />
          <MetricKpi key="over_talk" id="overTalk" label={name('overTalk')} value={pct(k.overTalkShare)} delta={delta(k.overTalkShare, p.overTalkShare)} invert sub={notYet} />
          {speed && (
            <MetricKpi
              key="answer_time"
              id="answerTime"
              label={name('answerTime')}
              value={dur(speed.waitP50Ms)}
              delta={delta(speed.waitP50Ms, previousSpeed?.waitP50Ms)}
              invert
              sub={speed.turns ? t('sub.answers', { count: speed.turns, p90: dur(speed.waitP90Ms) }) : t('sections.notMeasured')}
            />
          )}
          {speed && (
            <MetricKpi
              key="first_sound"
              id="firstSound"
              label={name('firstSound')}
              value={dur(speed.soundP50Ms)}
              delta={delta(speed.soundP50Ms, previousSpeed?.soundP50Ms)}
              invert
              sub={speed.soundP50Ms == null ? t('sections.notMeasured') : undefined}
            />
          )}
        </WidgetArea>
      </div>
    </section>
  )
}
