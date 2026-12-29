import { withDefaults } from './family'
import { planFamily, type CanGroup } from './plan'
import { resolveRule } from './rules'
import { validateFamily, type ValidateContext } from './validate'
import type { CanonicalFamily, ChannelPlan, ConversionRule, ResolvedRule, StandardChannel, StandardIssue } from './types'

// One family, ready for a channel: its rule, how it converts, and what is missing. Pure (the product
// form runs it in the browser).

export interface Prepared {
  family: CanonicalFamily
  rule: ResolvedRule
  plan: ChannelPlan
  issues: StandardIssue[]
}

export function prepareFamily(
  raw: CanonicalFamily,
  channel: StandardChannel,
  rules: ConversionRule[],
  ctx: ValidateContext & { canGroup?: CanGroup; rule?: ResolvedRule }
): Prepared {
  const rule = ctx.rule ?? resolveRule(channel, rules, { productId: raw.productId, categoryIds: raw.categoryIds })
  const family = withDefaults(raw, rule.defaults)
  const plan = planFamily(family, channel, rule, ctx.canGroup)
  const issues = validateFamily(family, channel, rule, plan, ctx)
  return { family, rule, plan, issues }
}
