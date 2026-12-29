-- A suspended student may write one appeal at sign-in. The AI reads the suspension reason and the appeal and decides at
-- once: restore the account, or keep it suspended and point the student to the school's official email. These columns
-- just keep a record of the last appeal for staff to see; applySuspension() still does the actual restoring.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS appeal_text TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS appeal_verdict TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS appeal_decided_at TIMESTAMPTZ;
