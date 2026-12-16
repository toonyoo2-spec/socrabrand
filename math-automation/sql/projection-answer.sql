-- Lesson, reserve, textbook quiz and homework use the exact same indexed item.
-- This column inherits course-scoped SELECT and existing row security.
alter table public.math_question_index add column if not exists projection_answer text
  check (projection_answer is null or length(btrim(projection_answer)) between 1 and 300);
notify pgrst, 'reload schema';
