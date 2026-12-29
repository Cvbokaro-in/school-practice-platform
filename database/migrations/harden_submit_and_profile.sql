-- Two ways a signed-in student could go around the app by calling Supabase directly. Safe to run more than once.

-- 1. submit_test() scores a test without the app's limits or session. The app never calls it (it scores on the server).
REVOKE ALL ON FUNCTION public.submit_test(UUID, JSONB) FROM PUBLIC, anon, authenticated;

-- 2. Own-profile updates could change class or section, moving a student out of a teacher's classes.
DROP POLICY IF EXISTS "Users can update own basic profile" ON public.profiles;
CREATE POLICY "Users can update own basic profile"
    ON public.profiles FOR UPDATE
    USING (auth.uid() = id AND COALESCE(is_suspended, false) = false)
    WITH CHECK (
        auth.uid() = id
        AND COALESCE(is_suspended, false) = false
        AND role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid())
        AND email IS NOT DISTINCT FROM (SELECT p.email FROM public.profiles p WHERE p.id = auth.uid())
        AND reg_no IS NOT DISTINCT FROM (SELECT p.reg_no FROM public.profiles p WHERE p.id = auth.uid())
        AND subject IS NOT DISTINCT FROM (SELECT p.subject FROM public.profiles p WHERE p.id = auth.uid())
        AND class_level IS NOT DISTINCT FROM (SELECT p.class_level FROM public.profiles p WHERE p.id = auth.uid())
        AND section IS NOT DISTINCT FROM (SELECT p.section FROM public.profiles p WHERE p.id = auth.uid())
        AND is_suspended IS NOT DISTINCT FROM (SELECT p.is_suspended FROM public.profiles p WHERE p.id = auth.uid())
    );
