-- Deleting a question cascades through test_questions; the primary key starts with test_id, so it cannot serve that.
CREATE INDEX IF NOT EXISTS idx_test_questions_question_id
    ON public.test_questions(question_id);
