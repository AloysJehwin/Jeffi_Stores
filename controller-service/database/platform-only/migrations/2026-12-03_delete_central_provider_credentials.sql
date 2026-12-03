-- Central Razorpay and Delhivery keys now come only from the platform's secrets (RAZORPAY_*, DELHIVERY_API_KEY),
-- so the copies saved from the controller are deleted. Safe to run twice.
DELETE FROM public.tenant_integration_credentials WHERE provider IN ('central_razorpay', 'central_delhivery');
