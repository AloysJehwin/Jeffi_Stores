-- Pexels and Pixabay keys now come only from the platform's secrets (PEXELS_API_KEY, PIXABAY_API_KEY),
-- so the copy saved from the controller is deleted. Safe to run twice.
DELETE FROM public.tenant_integration_credentials WHERE provider = 'stock_images';
