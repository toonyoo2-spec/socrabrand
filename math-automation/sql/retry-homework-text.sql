-- Recover only the homework already selected for this lesson, never the caller's arbitrary IDs.
create or replace function public.math_request_homework_text(p_course text, p_lesson integer)
returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if not exists(select from public.math_courses c where c.id=p_course and c.is_ready and
  (exists(select from public.math_course_members m where m.course_id=c.id and m.user_id=auth.uid() and m.team_role='staff')
   or exists(select from public.profiles p where p.id=auth.uid() and p.role='editor')))
 then raise insufficient_privilege;end if;
 insert into public.math_homework_transcriptions as t(course_id,question_id)
 select distinct q.course_id,q.question_id from public.math_homework_picks h
 join public.math_question_index q using(course_id,question_id)
 where h.course_id=p_course and h.lesson=p_lesson and nullif(trim(q.gothic_content->>'stem'),'') is null
 on conflict(course_id,question_id) do update
 set state='queued',attempts=0,available_at=now(),claim=null,detail=null
 where t.state='attention';
 get diagnostics n=row_count;
 if n>0 then
  perform realtime.send('{}','submitted','math-review-3fa68b7112dcc4aa64fadb197732648a35148d4c',false);
 end if;
 return n;
end $$;
revoke all on function public.math_request_homework_text(text,integer) from public,anon;
grant execute on function public.math_request_homework_text(text,integer) to authenticated;
