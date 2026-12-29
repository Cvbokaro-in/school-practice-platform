CREATE TABLE IF NOT EXISTS public.login_audit (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    email TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('student', 'teacher', 'admin')),
    ip_address TEXT NOT NULL,
    auth_method TEXT NOT NULL CHECK (auth_method IN ('email_otp', 'admin_key', 'demo_admin')),
    logged_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_login_audit_logged_at
    ON public.login_audit (logged_at DESC);

ALTER TABLE public.login_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can read login audit" ON public.login_audit;
CREATE POLICY "Admins can read login audit"
    ON public.login_audit
    FOR SELECT
    TO authenticated
    USING (public.is_admin());

GRANT SELECT ON public.login_audit TO authenticated;
GRANT ALL ON public.login_audit TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.login_audit_id_seq TO service_role;
