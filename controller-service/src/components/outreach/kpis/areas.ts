/** Names a part's card area: the KPIs tab's own, or one workflow's, so each workflow keeps the cards chosen on its page. */
export type AreaOf = (part: string) => string

export const kpiAreas = (workflowId?: string | null): AreaOf => {
  const own = workflowId ? `w_${workflowId.toLowerCase().replace(/[^a-z0-9]/g, '_')}` : 'kpis'
  return part => `console.workflows.${own}.${part}`
}

export const TAB_AREAS = kpiAreas()
