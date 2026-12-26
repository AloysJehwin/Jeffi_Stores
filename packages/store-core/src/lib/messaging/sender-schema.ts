import { z } from 'zod'

// The body of a sender PUT (the controller, for a store or the flagship): provider, the number / DLT header and its
// non-secret ids. Every sender goes out through the platform's Twilio or AWS account, whose keys are only in the
// platform's secrets, so `.strict()` refuses any key sent here. An India DLT sender is provider `aws` with
// `credentials: 'platform'`, ap-south-1.

const opt = z.string().trim().max(400).optional()
const req = z.string().trim().min(1).max(400)

const twilio = z.object({
  provider: z.literal('twilio'),
  sender: z.string().trim().min(1).max(120),
  config: z.object({ messaging_service_sid: opt }).strict(),
})

const awsAccount = z.object({
  provider: z.literal('aws'),
  sender: z.string().trim().min(1).max(120),
  config: z
    .object({
      region: req,
      whatsapp_phone_number_id: opt,
      waba_id: opt,
      sms_origination: opt,
      dlt_entity_id: opt,
      configuration_set: opt,
      // An SMS sender outside India: the countries it is set up for, "DE, AT".
      countries: opt,
    })
    .strict(),
})

const awsIndiaDlt = z.object({
  provider: z.literal('aws'),
  sender: z.string().trim().regex(/^[A-Za-z0-9]{3,11}$/, 'The DLT header is 3 to 11 letters or digits'),
  config: z
    .object({
      credentials: z.literal('platform'),
      region: z.literal('ap-south-1').optional(),
      dlt_entity_id: z.string().trim().regex(/^\d{15,25}$/, 'The DLT entity ID is the 15 to 25 digit number from the Airtel DLT portal').optional(),
      configuration_set: opt,
    })
    .strict(),
})

export const SenderPutSchema = z.union([twilio, awsAccount, awsIndiaDlt])

/** The flagship's own numbers take the same body. */
export const FlagshipSenderPutSchema = SenderPutSchema
