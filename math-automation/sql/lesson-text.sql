-- Share the text requirement with old clients before issuing any slide version.
create or replace function math_private.lesson_text_missing(p_id uuid)
returns boolean language sql stable set search_path='' as $$
 select exists (
  select from public.math_submissions s
  cross join lateral (
   select p from jsonb_array_elements(s.selections) p
   union all
   select p from jsonb_array_elements(s.stage_questions) p
   where s.course_id='rpm-application-han' or p->>'quiz_override' is null
    or p->'quiz_override'->>'book_quiz' is not null
  ) pick
  left join public.math_question_index q on q.course_id=s.course_id and q.question_id=(pick.p->>'question_id')::bigint
  where s.id=p_id and coalesce(q.gothic_content->>'stem','') !~ '[^[:space:]]'
 );
$$;
revoke all on function math_private.lesson_text_missing(uuid) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.math_request_gothic_review(p_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare course text; state text;
begin
 select c.id into course from public.math_submissions s join public.math_courses c on c.id=s.course_id where s.id=p_id and c.is_ready
 and (exists(select from public.math_course_members m where m.course_id=c.id and m.user_id=auth.uid()) or exists(select from public.profiles p where p.id=auth.uid() and p.role='editor'));
 if course is null then raise insufficient_privilege; end if;
 if not math_private.lesson_text_missing(p_id) then return 'passed'; end if;
 insert into public.math_submission_reviews(submission_id,status,detail,requested_at,updated_at,gothic_requested)
 values(p_id,'queued','',now(),now(),true) on conflict(submission_id) do nothing;
 if found then
  perform realtime.send('{}','submitted','math-review-3fa68b7112dcc4aa64fadb197732648a35148d4c',false);
  return 'queued';
 end if;
 update public.math_submission_reviews set status='queued',gothic_requested=true,requested_at=now(),updated_at=now(),detail=''
 where submission_id=p_id and status in ('passed','attention') and math_private.lesson_text_missing(p_id);
 if found then perform realtime.send('{}','submitted','math-review-3fa68b7112dcc4aa64fadb197732648a35148d4c',false);end if;
 select status into state from public.math_submission_reviews where submission_id=p_id;
 return state;
end $function$
;

CREATE OR REPLACE FUNCTION public.math_store_gothic(p_key text, p_id uuid, p_items jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare entry record;
begin
 if not exists(select from math_private.review_worker_config where key_hash=encode(sha256(convert_to(p_key,'UTF8')),'hex')) then raise insufficient_privilege; end if;
 perform 1 from public.math_submission_reviews where submission_id=p_id and status='running' for update;
 if not found then return false; end if;
 if jsonb_typeof(p_items) is distinct from 'object' or octet_length(p_items::text)>500000 then raise invalid_parameter_value; end if;
 for entry in select * from jsonb_each(p_items) loop
  if coalesce(entry.value->>'stem','') !~ '[^[:space:]]' or jsonb_typeof(entry.value->'choices') is distinct from 'array'
    or jsonb_typeof(entry.value->'tables') is distinct from 'array' or jsonb_typeof(entry.value->'figures') is distinct from 'array'
    or not exists(select from public.math_submissions s cross join lateral jsonb_array_elements(s.selections||s.stage_questions) p
     join public.math_question_index q on q.question_id=(p->>'question_id')::bigint where s.id=p_id and q.course_id=s.course_id and p->>'question_id'=entry.key)
    then raise invalid_parameter_value; end if;
  update public.math_question_index set gothic_content=entry.value where question_id=entry.key::bigint and course_id=(select course_id from public.math_submissions where id=p_id) and coalesce(gothic_content->>'stem','') !~ '[^[:space:]]';
 end loop;
 return true;
end $function$
;

CREATE OR REPLACE FUNCTION public.math_slide_package(p_submission uuid, p_manifest jsonb, p_deliver integer DEFAULT NULL::integer, p_floor integer DEFAULT 0, p_pages integer[] DEFAULT NULL::integer[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c text; l integer; last_package math_private.slide_packages; pending math_private.slide_packages;
 baseline jsonb; next_version integer;
begin
 select s.course_id,s.lesson into c,l from public.math_submissions s where s.id=p_submission and
 (exists(select from public.math_course_members m where m.course_id=s.course_id and m.user_id=auth.uid() and m.team_role in ('teacher','staff'))
 or exists(select from public.profiles p where p.id=auth.uid() and p.role='editor'));
 if p_floor not between 0 and 1000000 then raise invalid_parameter_value; end if;
 if c is null then raise insufficient_privilege; end if;
 if jsonb_typeof(p_manifest) is distinct from 'object' or p_manifest='{}' or pg_column_size(p_manifest)>200000 then raise invalid_parameter_value; end if;
 if exists(select from jsonb_each(p_manifest) e where length(e.key)>200 or coalesce(e.value->>'hash','') !~ '^[0-9a-f]{64}$' or coalesce(e.value->>'page','') !~ '^[1-9][0-9]{0,3}$') then raise invalid_parameter_value; end if;
 if p_deliver is null and math_private.lesson_text_missing(p_submission) then
  raise exception '교재 문항의 텍스트 변환이 끝나지 않았습니다. 새로고침 후 다시 반영해 주세요.';
 end if;
 perform pg_advisory_xact_lock(hashtext(c),l);
 if p_deliver is not null then
   update math_private.slide_packages set delivered=true where course_id=c and lesson=l and version=p_deliver and manifest=p_manifest
   and not exists(select from math_private.slide_packages newer where newer.course_id=c and newer.lesson=l and newer.version>p_deliver);
   if not found then raise exception '다른 버전이 생성되었습니다. 새로고침해 주세요.'; end if;
   return jsonb_build_object('version',p_deliver);
 end if;
 select * into last_package from math_private.slide_packages where course_id=c and lesson=l and delivered order by version desc limit 1;
 baseline=coalesce(last_package.observed,last_package.manifest,'{}'::jsonb);
 if baseline=p_manifest and last_package.observed is not null then return jsonb_build_object('previous',last_package.manifest,'no_pages',true); end if;
 if baseline=p_manifest then return jsonb_build_object('version',last_package.version,'previous',last_package.previous,'repeat',true); end if;
 if not exists(select from jsonb_each(p_manifest) e where (baseline->e.key->>'hash') is distinct from (e.value->>'hash'))
 and (select array_agg(key order by (value->>'page')::int) from jsonb_each(baseline) where p_manifest ? key) is not distinct from
 (select array_agg(key order by (value->>'page')::int) from jsonb_each(p_manifest) where baseline ? key) then
   update math_private.slide_packages set observed=p_manifest where course_id=c and lesson=l and version=last_package.version;
   return jsonb_build_object('previous',baseline,'no_pages',true);
 end if;
 select * into pending from math_private.slide_packages where course_id=c and lesson=l order by version desc limit 1;
 if pending.version is not null and not pending.delivered then
   if pending.manifest=p_manifest then return jsonb_build_object('version',pending.version,'previous',pending.previous); end if;
   if pending.started_at>clock_timestamp()-interval '5 minutes' then raise exception '다른 PPT를 생성하고 있습니다. 잠시 후 다시 시도해 주세요.'; end if;
 end if;
 select greatest(p_floor,coalesce(pending.version,0),coalesce(max(version),0),
 case when exists(select from public.math_transfer_state t where t.course_id=c and t.lesson=l and t.channel='slides' and t.result_url is not null) or exists(select from public.math_staff_exports e join public.math_submissions s on s.id=e.submission_id where e.course_id=c and s.lesson=l) then 1 else 0 end)+1 into next_version from math_private.ppt_generations where course_id=c and lesson=l;
 if last_package.version is null and next_version>1 then
   if p_pages is null then return jsonb_build_object('legacy',next_version-1); end if;
   if cardinality(p_pages)=0 or exists(select from unnest(p_pages) n where not exists(select from jsonb_each(p_manifest) e where (e.value->>'page')::int=n)) then raise invalid_parameter_value; end if;
   select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into baseline from jsonb_each(p_manifest) where not ((value->>'page')::int=any(p_pages));
 end if;
 insert into math_private.slide_packages(course_id,lesson,version,manifest,previous,submission) values(c,l,next_version,p_manifest,baseline,p_submission);
 return jsonb_build_object('version',next_version,'previous',baseline);
end $function$
;
