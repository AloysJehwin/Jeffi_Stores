-- WhatsApp templates keep a ref and approval per provider: provider_ref/approval_* are Twilio's, aws_ref/aws_approval_* AWS's.
-- Anything submitted through AWS before (ref `aws:<name>:<lang>`) moves to the aws columns; Twilio's are left empty.
-- Safe to run twice: a moved row no longer has an `aws:` ref in provider_ref. Columns come from the schema files.

-- A live AWS ref on the variant (approved there): move it and the approval fields with it.
UPDATE template_variant SET
  aws_ref = provider_ref, aws_approval_status = approval_status, aws_approval_raw_status = approval_raw_status,
  aws_approval_reason = approval_reason, aws_approval_submitted_at = approval_submitted_at,
  aws_approval_approved_at = approval_approved_at, aws_approval_checked_at = approval_checked_at,
  provider_ref = NULL, approval_status = 'unsubmitted', approval_raw_status = NULL, approval_reason = NULL,
  approval_submitted_at = NULL, approval_approved_at = NULL, approval_checked_at = NULL
WHERE provider_ref LIKE 'aws:%';

-- No live ref yet (or a live Twilio one) but the latest submitted version went to AWS: the in-flight approval is AWS's.
UPDATE template_variant v SET
  aws_approval_status = v.approval_status, aws_approval_raw_status = v.approval_raw_status,
  aws_approval_reason = v.approval_reason, aws_approval_submitted_at = v.approval_submitted_at,
  aws_approval_approved_at = v.approval_approved_at, aws_approval_checked_at = v.approval_checked_at,
  approval_status = CASE WHEN v.provider_ref IS NOT NULL THEN 'approved' ELSE 'unsubmitted' END,
  approval_raw_status = NULL, approval_reason = NULL, approval_submitted_at = NULL, approval_checked_at = NULL
WHERE v.aws_ref IS NULL AND v.aws_approval_status = 'unsubmitted'
  AND (SELECT ver.provider_ref FROM template_version ver WHERE ver.variant_id = v.id AND ver.provider_ref IS NOT NULL
        ORDER BY ver.version DESC LIMIT 1) LIKE 'aws:%';

-- Versions: their submitted ref moves too.
UPDATE template_version SET aws_ref = provider_ref, provider_ref = NULL WHERE provider_ref LIKE 'aws:%';
