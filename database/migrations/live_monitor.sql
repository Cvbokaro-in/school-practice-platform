-- ============================================================================
-- Migration: live_monitor.sql
-- student_sessions: one row per visit (login time = started_at, exit time = last_seen_at). The study-time heartbeat extends it.
-- admin_flags: things the admin should look at (off-topic or unsafe AI chat, mock-test full-screen warnings).
-- Written and read only by the server (service role).
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.student_sessions (
    id BIGSERIAL PRIMARY KEY,
    student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS student_sessions_student_idx ON public.student_sessions (student_id, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS student_sessions_seen_idx ON public.student_sessions (last_seen_at DESC);

CREATE TABLE IF NOT EXISTS public.admin_flags (
    id BIGSERIAL PRIMARY KEY,
    student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    detail JSONB NOT NULL DEFAULT '{}'::jsonb,
    resolved BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_flags_open_idx ON public.admin_flags (resolved, created_at DESC);

ALTER TABLE public.student_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_flags ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.student_sessions, public.admin_flags FROM anon, authenticated;
GRANT ALL ON public.student_sessions, public.admin_flags TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.student_sessions_id_seq, public.admin_flags_id_seq TO service_role;
