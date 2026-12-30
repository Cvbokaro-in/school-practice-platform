-- Enable full-row Realtime events for the public tables used by BoardPrep.
-- qotd_public is a view; QOTD changes are published from qotd instead.
DO $$
DECLARE
    table_name TEXT;
    realtime_tables TEXT[] := ARRAY[
        'activity_log',
        'ai_flags',
        'announcements',
        'applied_sql_files',
        'attempt_answers',
        'chapters',
        'daily_attempts',
        'daily_questions',
        'doubts',
        'login_audit',
        'mock_test_questions',
        'mock_tests',
        'papers',
        'profiles',
        'qotd',
        'question_answers',
        'questions',
        'revision_sheets',
        'study_activity',
        'study_time',
        'subjects',
        'test_attempts',
        'test_progress',
        'test_questions',
        'tests',
        'tutor_messages'
    ];
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        RAISE EXCEPTION 'Required publication supabase_realtime does not exist';
    END IF;

    FOREACH table_name IN ARRAY realtime_tables LOOP
        IF to_regclass(format('public.%I', table_name)) IS NULL THEN
            RAISE EXCEPTION 'Required Realtime table public.% does not exist', table_name;
        END IF;

        EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', table_name);

        IF NOT EXISTS (
            SELECT 1
            FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = table_name
        ) THEN
            EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', table_name);
        END IF;
    END LOOP;
END
$$;
