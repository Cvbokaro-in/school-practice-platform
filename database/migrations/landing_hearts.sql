-- Hearts pressed on the public landing page: one row per browser, under a random id that browser made up.
-- Written and counted only by the server (service role) through /api/hearts; no direct public access.

CREATE TABLE IF NOT EXISTS public.landing_hearts (
    visitor_id TEXT PRIMARY KEY CHECK (visitor_id ~ '^[A-Za-z0-9-]{8,40}$'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.landing_hearts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.landing_hearts FROM anon, authenticated;
GRANT ALL ON public.landing_hearts TO service_role;

-- Undo: DROP TABLE public.landing_hearts;
