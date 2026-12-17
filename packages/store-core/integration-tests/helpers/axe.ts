import axe from 'axe-core'

/** Runs axe on a rendered container. color-contrast needs real layout (jsdom has none) and region only suits whole pages. */
export async function runAxe(container: Element) {
  const result = await axe.run(container, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  })
  return result.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')
}

export function describeViolations(violations: Awaited<ReturnType<typeof runAxe>>) {
  return violations.map(v => `${v.id} (${v.impact}): ${v.nodes.map(n => n.html.slice(0, 120)).join(' | ')}`).join('\n')
}

/** expect(...) wrapper: fails with the rule ids and offending HTML. */
export async function expectNoViolations(container: Element) {
  const found = await runAxe(container)
  if (found.length) throw new Error(`axe found ${found.length} serious/critical violation(s):\n${describeViolations(found)}`)
}
