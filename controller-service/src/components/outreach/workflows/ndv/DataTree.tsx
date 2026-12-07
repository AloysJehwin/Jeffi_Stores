'use client'

import { useTranslations } from 'next-intl'
import { nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { useNodeText } from '../node-text'
import JsonView from './JsonView'
import SchemaView from './SchemaView'
import { schemaRows, specRows, type Sample, type SchemaRow } from './data'

type Pick = (root: string, segments: (string | number)[]) => void

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-1">
      <h4 className="break-all font-mono text-[11px] font-semibold text-foreground">{title}</h4>
      {children}
    </section>
  )
}

/**
 * The scope a node sees: the trigger's data, run values, the contact and every other node's output. A node that has not
 * run offers the fields its manifest declares, so it can be mapped before a first run.
 */
export default function DataTree({ sample, selfId, nodeIds, nodeTypes = {}, view, onPick }: {
  sample: Sample | null
  selfId: string
  nodeIds: string[]
  nodeTypes?: Record<string, string>
  view: 'schema' | 'json'
  onPick: Pick
}) {
  const t = useTranslations('controller.workflows')
  const text = useNodeText()
  const ctx = sample?.context ?? null
  const typeOfNode = (id: string) => nodeTypes[id] ?? sample?.steps.find(s => s.node_id === id)?.node_type
  const others = nodeIds.filter(id => id !== selfId)
  const rowsFor = (id: string): SchemaRow[] => {
    const out = ctx?.nodes?.[id]
    if (out !== undefined) return schemaRows(out)
    const type = typeOfNode(id)
    return specRows((type && nodeSpec(type)) || undefined, o => text.outputHelp(type!, o))
  }
  if (view === 'json') {
    return ctx ? (
      <div className="space-y-2">
        <Section title="trigger"><JsonView value={ctx.trigger.data} root="trigger" prefix={['data']} onPick={onPick} /></Section>
        <Section title="vars"><JsonView value={ctx.vars} root="vars" onPick={onPick} /></Section>
        {others.map(id => (
          <Section key={id} title={`nodes.${id}`}><JsonView value={ctx.nodes?.[id]} root="nodes" prefix={[id]} onPick={onPick} /></Section>
        ))}
      </div>
    ) : (
      <p className="text-[11px] text-foreground-muted">{t('ndv.noRunToRead')}</p>
    )
  }
  return (
    <div className="space-y-2" data-testid="data-tree">
      {ctx && (
        <>
          <Section title="trigger"><SchemaView rows={schemaRows(ctx.trigger.data)} root="trigger" prefix={['data']} onPick={onPick} empty={t('ndv.triggerNoData')} /></Section>
          <Section title="vars"><SchemaView rows={schemaRows(ctx.vars)} root="vars" onPick={onPick} empty={t('ndv.noRunValues')} /></Section>
          {sample?.contact && <Section title="contact"><SchemaView rows={schemaRows(sample.contact)} root="contact" onPick={onPick} /></Section>}
        </>
      )}
      {others.map(id => (
        <Section key={id} title={`nodes.${id}`}>
          <SchemaView rows={rowsFor(id)} root="nodes" prefix={[id]} onPick={onPick} empty={t('ndv.notRunNoFields')} />
        </Section>
      ))}
      {!ctx && !others.length && <p className="text-[11px] text-foreground-muted">{t('ndv.runToSeeData')}</p>}
    </div>
  )
}
