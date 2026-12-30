-- Practice PYQ: papers a teacher or admin uploads (question PDF + answer PDF).
-- The AI reads both PDFs once at upload and stores each question with its answer in `items`.
-- No RLS policies on purpose: students never read these tables directly, only through the API,
-- so the answer key can not leak to the browser.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('PRACTICE_PYQ', 'PRACTICE_PYQ', false, 5242880, ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
ON CONFLICT (id) DO UPDATE SET allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE TABLE IF NOT EXISTS public.practice_pyqs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    class_level INT NOT NULL CHECK (class_level IN (10, 12)),
    subject_id TEXT NOT NULL,
    year INT NOT NULL,
    question_path TEXT NOT NULL,
    answer_path TEXT NOT NULL,
    items JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_by TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.practice_pyq_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pyq_id UUID NOT NULL REFERENCES public.practice_pyqs(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    answers JSONB NOT NULL,
    results JSONB NOT NULL,
    score NUMERIC NOT NULL,
    total NUMERIC NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.practice_pyqs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.practice_pyq_attempts ENABLE ROW LEVEL SECURITY;
