-- Indexes performance_indexes.sql does not cover. Safe to run again.

-- Deleting a question cascades through test_questions; the primary key starts with test_id, so it cannot serve that.
CREATE INDEX IF NOT EXISTS idx_test_questions_question_id
    ON public.test_questions(question_id);

-- Practice PYQ list (newest first), and attempts by paper (delete cascade) or by student.
CREATE INDEX IF NOT EXISTS idx_practice_pyqs_created_desc
    ON public.practice_pyqs(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_practice_pyq_attempts_pyq_id
    ON public.practice_pyq_attempts(pyq_id);

CREATE INDEX IF NOT EXISTS idx_practice_pyq_attempts_user_created
    ON public.practice_pyq_attempts(user_id, created_at DESC);
