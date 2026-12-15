import { NextRequest, NextResponse } from 'next/server'
import { body, failure, marketingGuard } from '@controller/lib/ecom-campaigns/api'
import { aiAudience, aiEmailCopy, aiSequence, aiSubjects, aiTemplateVars } from '@controller/lib/ecom-campaigns/ai'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const s = (v: unknown, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : undefined)

// POST { task: copy | subjects | sequence | template_vars | audience, ...brief } → { result }. Every call goes through the AI gateway.
export async function POST(req: NextRequest) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const b = await body(req)
    const brief = { goal: s(b.goal, 500), audience: s(b.audience, 500), tone: s(b.tone, 100), offer: s(b.offer, 500) }
    const r =
      b.task === 'copy' ? await aiEmailCopy({ ...brief, current: s(b.current, 4000) })
      : b.task === 'subjects' ? await aiSubjects({ goal: brief.goal, body: s(b.body, 3000), count: Number(b.count) || undefined })
      : b.task === 'sequence' ? await aiSequence({ ...brief, kind: s(b.kind, 20), steps: Number(b.steps) || undefined })
      : b.task === 'template_vars' && typeof b.body === 'string' && Array.isArray(b.slots)
        ? await aiTemplateVars({ goal: brief.goal, body: b.body.slice(0, 1500), slots: b.slots.filter((x: unknown) => typeof x === 'string' && /^\d{1,2}$/.test(x)).slice(0, 10) })
      : b.task === 'audience' && typeof b.prompt === 'string' && b.prompt.trim()
        ? await aiAudience({ prompt: b.prompt, datasetIds: Array.isArray(b.dataset_ids) ? b.dataset_ids.filter((x: unknown) => typeof x === 'string') : [] })
      : null
    if (!r) return NextResponse.json({ error: 'Unknown task or missing input' }, { status: 400 })
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 502 })
    return NextResponse.json({ result: r.value })
  } catch (e) {
    return failure(e, 'ai')
  }
}
