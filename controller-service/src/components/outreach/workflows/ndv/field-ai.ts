import { controllerEnrichEndpoint } from '@/components/admin/AIEnrichButton'

/** A prose field's AI writing sparkle (fixed text only), through the controller's outreach enrich route. */
export type FieldAi = { fieldLabel: string; context?: string }
export const WORKFLOW_AI_ENDPOINT = controllerEnrichEndpoint('outreach')
