import { z } from 'zod'
import { INCIDENT_AREAS, INCIDENT_SEVERITIES, INCIDENT_STATUSES, MAX_DETAIL, MAX_EXCERPT, MAX_NOTE, MAX_TITLE } from './types'

// What the incident routes accept.

const uuid = z.string().uuid()

/** A conversation's report: the words (else what they last wrote) and, unless media is false, the files they sent lately. */
export const ReportRef = z.object({ conversationId: uuid, excerpt: z.string().trim().max(MAX_EXCERPT).optional(), media: z.boolean().optional() })

export const CreateBody = z.object({
  title: z.string().trim().min(1).max(MAX_TITLE),
  area: z.enum(INCIDENT_AREAS).default('other'),
  detail: z.string().trim().max(MAX_DETAIL).optional().transform(v => v || null),
  severity: z.enum(INCIDENT_SEVERITIES).default('minor'),
  ownerId: uuid.nullable().optional(),
  reports: z.array(ReportRef).max(50).default([]),
})

export const PatchBody = z
  .object({
    title: z.string().trim().min(1).max(MAX_TITLE).optional(),
    area: z.enum(INCIDENT_AREAS).optional(),
    detail: z.string().trim().max(MAX_DETAIL).nullable().optional(),
    severity: z.enum(INCIDENT_SEVERITIES).optional(),
    status: z.enum(INCIDENT_STATUSES).optional(),
    ownerId: uuid.nullable().optional(),
  })
  .refine(v => Object.values(v).some(x => x !== undefined), 'nothingToUpdate')

export const NoteBody = z.object({ body: z.string().trim().min(1).max(MAX_NOTE) })

export const NotifyBody = z.object({ body: z.string().trim().min(1).max(1000), again: z.boolean().optional() })

/** An owner adds to their own report from the portal. */
export const OwnerAddBody = z.object({ incidentId: uuid, text: z.string().trim().min(1).max(2000) })

export const isUuid = (v: string | null | undefined): v is string => !!v && uuid.safeParse(v).success
