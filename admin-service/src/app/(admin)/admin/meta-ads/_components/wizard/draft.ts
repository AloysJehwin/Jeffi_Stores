import { AGE, GOALS, type MadsCampaignInput, type MadsDraftFields, type MadsWizardBootstrap, type Objective } from '@/lib/meta-ads/campaign-spec'

export type Spec = MadsCampaignInput
// The wizard builds image and catalogue ads; post creatives come from Promote on Social posts.
export type Creative = Exclude<Spec['creative'], { kind: 'post' }>
export type PickedProduct = NonNullable<MadsDraftFields['product']>
export const STEPS = ['campaign', 'audience', 'ad', 'review'] as const

export function newSpec(b: MadsWizardBootstrap): Spec {
  const objective: Objective = b.pixelId ? 'OUTCOME_SALES' : 'OUTCOME_TRAFFIC'
  return {
    name: '',
    objective,
    goal: GOALS[objective][0],
    bidStrategy: 'LOWEST_COST_WITHOUT_CAP',
    costCap: null,
    budget: { level: 'campaign', type: 'daily', amount: 500 },
    schedule: { start: null, end: null },
    audience: { locations: [b.defaultLocation], ageMin: AGE.min, ageMax: AGE.max, gender: 'all', advantage: true },
    placements: { automatic: true, platforms: [] },
    creative: { kind: 'image', productId: null, imageUrl: '', link: '', message: '', headline: '', description: '', cta: 'SHOP_NOW' },
    adSetName: '',
    adName: '',
  }
}

/** Switch the creative kind, keeping the text the admin already wrote. */
export function withKind(c: Creative, kind: Creative['kind'], b: MadsWizardBootstrap): Creative {
  if (c.kind === kind) return c
  const text = { message: c.message, headline: c.headline ?? '', description: c.description ?? '', cta: c.cta }
  if (kind === 'catalog') return { kind, productSetId: b.productSets[0]?.id ?? '', link: b.storeUrl, ...text }
  return { kind, productId: null, imageUrl: '', link: '', ...text }
}

const p2 = (n: number) => String(n).padStart(2, '0')
/** ISO instant to the local YYYY-MM-DD the date picker shows. */
export function toYmd(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
}
export const todayYmd = () => toYmd(new Date().toISOString())
/** Start is local midnight, end local 23:59; blank stays null. */
export const fromYmd = (ymd: string, edge: 'start' | 'end'): string | null =>
  ymd ? new Date(`${ymd}T${edge === 'start' ? '00:00:00' : '23:59:00'}`).toISOString() : null
